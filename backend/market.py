"""Market data from Yahoo Finance, Twelve Data or Tiingo, behind one endpoint.

Every provider is normalised to the same shape: a list of (unix seconds, price) points plus,
for the 1D range, the previous session's close so "today" changes are measured the usual way.
Responses are cached in memory per process so the app doesn't burn through provider limits.
"""
import asyncio
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from backend.auth import current_user
from backend.config import settings
from backend.models import User

router = APIRouter(prefix='/api/market', tags=['market'])

ET = ZoneInfo('America/New_York')
Range = Literal['1D', '1W', '1M', '3M', '1Y', '5Y']
ProviderId = Literal['yahoo', 'twelvedata', 'tiingo']
SYMBOL = re.compile(r'^[A-Z0-9.\-]{1,12}$')
TIMEOUT = httpx.Timeout(8.0, connect=4.0)

# The app's own index symbols, mapped to each provider. Providers without index data get an ETF that tracks it.
YAHOO_INDEX = {'SPX': '^GSPC', 'COMP': '^IXIC', 'DJI': '^DJI', 'VIX': '^VIX'}
ETF_PROXY = {'SPX': 'SPY', 'COMP': 'QQQ', 'DJI': 'DIA', 'VIX': 'VIXY'}

# How long a result stays fresh, by range.
TTL = {'1D': 60, '1W': 300, '1M': 1800, '3M': 3600, '1Y': 3600, '5Y': 6 * 3600}
ERROR_TTL = 30

PROVIDERS: dict[str, dict[str, str]] = {
    'yahoo': {'name': 'Yahoo Finance', 'note': 'No key needed. Unofficial, so it can be rate-limited.'},
    'twelvedata': {'name': 'Twelve Data', 'note': 'Needs TWELVE_DATA_API_KEY. Indexes shown via ETFs.'},
    'tiingo': {'name': 'Tiingo', 'note': 'Needs TIINGO_API_KEY. Indexes shown via ETFs.'},
}


class ProviderError(Exception):
    pass


def available(provider: str) -> bool:
    if provider == 'yahoo':
        return settings.yahoo_enabled
    if provider == 'twelvedata':
        return bool(settings.twelve_data_api_key)
    if provider == 'tiingo':
        return bool(settings.tiingo_api_key)
    return False


def chain(requested: str) -> list[str]:
    """Providers to try, in order. 'auto' tries Yahoo first, then any keyed provider."""
    if requested != 'auto':
        return [requested]
    preferred = settings.market_provider if settings.market_provider in PROVIDERS else None
    order = ([preferred] if preferred else []) + [p for p in ('yahoo', 'twelvedata', 'tiingo') if p != preferred]
    return [p for p in order if available(p)]


# ---------- helpers ----------

def et_date(ts: float) -> date:
    return datetime.fromtimestamp(ts, ET).date()


def close_of(d: date) -> float:
    """A daily bar's timestamp: 4 PM New York time on that date, so it never shows as the day before."""
    return datetime(d.year, d.month, d.day, 16, 0, tzinfo=ET).timestamp()


def last_sessions(points: list[tuple[float, float]], count: int) -> tuple[list[tuple[float, float]], float | None]:
    """Keep the last `count` trading days of intraday points; also return the close of the session before them."""
    days = sorted({et_date(t) for t, _ in points})
    if not days:
        return [], None
    keep = set(days[-count:])
    kept = [(t, v) for t, v in points if et_date(t) in keep]
    earlier = [v for t, v in points if et_date(t) < min(keep)]
    return kept, (earlier[-1] if earlier else None)


def shape(symbol: str, source: str, points: list[tuple[float, float]], *, prev_close: float | None = None,
          proxy: str | None = None, name: str | None = None, currency: str | None = None) -> dict[str, Any]:
    points = [(t, v) for t, v in points if v is not None and v == v]
    if len(points) < 2:
        raise ProviderError(f'Not enough data for {symbol}')
    return {
        'symbol': symbol, 'source': source, 'proxy': proxy, 'name': name, 'currency': currency,
        'prev_close': prev_close, 'points': [[round(t), round(v, 4)] for t, v in points],
        'fetched_at': round(time.time()),
    }


# ---------- Yahoo Finance ----------

YAHOO_PARAMS = {'1D': ('5d', '5m'), '1W': ('5d', '30m'), '1M': ('1mo', '1d'), '3M': ('3mo', '1d'), '1Y': ('1y', '1d'), '5Y': ('5y', '1wk')}
BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'


async def yahoo(client: httpx.AsyncClient, symbols: list[str], rng: str) -> dict[str, dict | Exception]:
    span, interval = YAHOO_PARAMS[rng]

    async def one(symbol: str) -> dict:
        ticker = YAHOO_INDEX.get(symbol, symbol.replace('.', '-'))
        response = await client.get(f'https://query1.finance.yahoo.com/v8/finance/chart/{ticker}',
                                    params={'range': span, 'interval': interval, 'includePrePost': 'false'},
                                    headers={'User-Agent': BROWSER_UA, 'Accept': 'application/json'})
        if response.status_code == 404:
            raise ProviderError(f'Unknown symbol {symbol}')
        if response.status_code == 429:
            raise ProviderError('Yahoo Finance rate limit reached')
        response.raise_for_status()
        body = response.json().get('chart') or {}
        if body.get('error') or not body.get('result'):
            raise ProviderError((body.get('error') or {}).get('description') or f'No data for {symbol}')
        result = body['result'][0]
        meta = result.get('meta') or {}
        closes = ((result.get('indicators') or {}).get('quote') or [{}])[0].get('close') or []
        stamps = result.get('timestamp') or []
        points = [(float(t), float(v)) for t, v in zip(stamps, closes) if v is not None]
        prev = None
        if rng in ('1D', '1W'):
            points, prev = last_sessions(points, 1 if rng == '1D' else 5)
        if rng == '1D':
            prev = prev or meta.get('chartPreviousClose') or meta.get('previousClose')
        elif rng not in ('1W',):
            points = [(close_of(et_date(t)), v) for t, v in points]
        return shape(symbol, 'yahoo', points, prev_close=prev, name=meta.get('longName') or meta.get('shortName'), currency=meta.get('currency'))

    semaphore = asyncio.Semaphore(6)

    async def guarded(symbol: str) -> dict | Exception:
        async with semaphore:
            try:
                return await one(symbol)
            except Exception as error:  # noqa: BLE001 - every failure is reported per symbol
                return error

    results = await asyncio.gather(*(guarded(s) for s in symbols))
    return dict(zip(symbols, results))


# ---------- Twelve Data ----------

TD_PARAMS = {'1D': ('5min', 160), '1W': ('30min', 80), '1M': ('1day', 22), '3M': ('1day', 63), '1Y': ('1day', 252), '5Y': ('1week', 261)}


def parse_td(raw: str) -> float:
    if len(raw) == 10:
        return close_of(date.fromisoformat(raw))
    return datetime.fromisoformat(raw).replace(tzinfo=timezone.utc).timestamp()


async def twelvedata(client: httpx.AsyncClient, symbols: list[str], rng: str) -> dict[str, dict | Exception]:
    interval, size = TD_PARAMS[rng]
    tickers = {s: ETF_PROXY.get(s, s) for s in symbols}
    response = await client.get('https://api.twelvedata.com/time_series', params={
        'symbol': ','.join(dict.fromkeys(tickers.values())), 'interval': interval, 'outputsize': size,
        'timezone': 'UTC', 'apikey': settings.twelve_data_api_key,
    })
    response.raise_for_status()
    body = response.json()
    if body.get('status') == 'error':
        raise ProviderError(body.get('message') or 'Twelve Data error')
    # One symbol comes back flat; several come back keyed by symbol.
    by_ticker = body if 'values' not in body else {next(iter(tickers.values())): body}
    out: dict[str, dict | Exception] = {}
    for symbol, ticker in tickers.items():
        data = by_ticker.get(ticker) or {}
        if data.get('status') == 'error' or 'values' not in data:
            out[symbol] = ProviderError(data.get('message') or f'No data for {symbol}')
            continue
        points = sorted((parse_td(row['datetime']), float(row['close'])) for row in data['values'])
        prev = None
        if rng in ('1D', '1W'):
            points, prev = last_sessions(points, 1 if rng == '1D' else 5)
        meta = data.get('meta') or {}
        try:
            out[symbol] = shape(symbol, 'twelvedata', points, prev_close=prev if rng == '1D' else None,
                                proxy=ticker if ticker != symbol else None, currency=meta.get('currency'))
        except ProviderError as error:
            out[symbol] = error
    return out


# ---------- Tiingo ----------

def tiingo_start(rng: str) -> str:
    days = {'1D': 7, '1W': 12, '1M': 35, '3M': 95, '1Y': 370, '5Y': 5 * 366}[rng]
    return (datetime.now(timezone.utc) - timedelta(days=days)).date().isoformat()


async def tiingo(client: httpx.AsyncClient, symbols: list[str], rng: str) -> dict[str, dict | Exception]:
    headers = {'Authorization': f'Token {settings.tiingo_api_key}', 'Content-Type': 'application/json'}

    async def one(symbol: str) -> dict:
        ticker = ETF_PROXY.get(symbol, symbol).lower().replace('.', '-')
        if rng in ('1D', '1W'):
            url = f'https://api.tiingo.com/iex/{ticker}/prices'
            params = {'startDate': tiingo_start(rng), 'resampleFreq': '5min' if rng == '1D' else '30min', 'afterHours': 'false'}
        else:
            url = f'https://api.tiingo.com/tiingo/daily/{ticker}/prices'
            params = {'startDate': tiingo_start(rng), 'resampleFreq': 'weekly' if rng == '5Y' else 'daily'}
        response = await client.get(url, params=params, headers=headers)
        if response.status_code == 404:
            raise ProviderError(f'Unknown symbol {symbol}')
        if response.status_code == 429:
            raise ProviderError('Tiingo rate limit reached')
        response.raise_for_status()
        rows = response.json()
        if not isinstance(rows, list):
            raise ProviderError(str(rows.get('detail') if isinstance(rows, dict) else rows))
        stamp = lambda raw: datetime.fromisoformat(raw.replace('Z', '+00:00'))  # noqa: E731
        prev = None
        if rng in ('1D', '1W'):
            points = [(stamp(r['date']).timestamp(), float(r['close'])) for r in rows if r.get('close') is not None]
            points, prev = last_sessions(points, 1 if rng == '1D' else 5)
        else:
            points = [(close_of(stamp(r['date']).date()), float(r.get('adjClose') or r['close'])) for r in rows]
        return shape(symbol, 'tiingo', points, prev_close=prev if rng == '1D' else None,
                     proxy=ticker.upper() if ticker.upper() != symbol else None, currency='USD')

    async def guarded(symbol: str) -> dict | Exception:
        try:
            return await one(symbol)
        except Exception as error:  # noqa: BLE001
            return error

    results = await asyncio.gather(*(guarded(s) for s in symbols))
    return dict(zip(symbols, results))


FETCHERS = {'yahoo': yahoo, 'twelvedata': twelvedata, 'tiingo': tiingo}

# ---------- cache ----------

_cache: dict[tuple[str, str, str], tuple[float, dict | str]] = {}
# What each provider last did on this server instance, for the status panel in Settings.
_status: dict[str, dict[str, Any]] = {}


def note_status(provider: str, ok: bool, message: str = '') -> None:
    entry = _status.setdefault(provider, {'last_ok': None, 'last_error': None, 'error': '', 'ok_count': 0, 'error_count': 0})
    if ok:
        entry['last_ok'] = round(time.time())
        entry['ok_count'] += 1
    else:
        entry['last_error'] = round(time.time())
        entry['error'] = message
        entry['error_count'] += 1


def cached(provider: str, symbol: str, rng: str) -> dict | str | None:
    hit = _cache.get((provider, symbol, rng))
    if hit and hit[0] > time.monotonic():
        return hit[1]
    return None


def store(provider: str, symbol: str, rng: str, value: dict | str) -> None:
    if len(_cache) > 5000:
        now = time.monotonic()
        for key in [k for k, (expires, _) in _cache.items() if expires <= now]:
            del _cache[key]
    _cache[(provider, symbol, rng)] = (time.monotonic() + (TTL[rng] if isinstance(value, dict) else ERROR_TTL), value)


def describe(error: Exception) -> str:
    if isinstance(error, ProviderError):
        return str(error)
    if isinstance(error, httpx.HTTPStatusError):
        return f'Provider returned {error.response.status_code}'
    if isinstance(error, httpx.TimeoutException):
        return 'Provider timed out'
    return 'Provider unavailable'


async def load(symbols: list[str], rng: str, requested: str) -> tuple[dict[str, dict], dict[str, str]]:
    found: dict[str, dict] = {}
    errors: dict[str, str] = {}
    providers = chain(requested)
    if not providers:
        return {}, {s: 'No market data provider is configured' for s in symbols}
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
        for provider in providers:
            missing = []
            for symbol in symbols:
                if symbol in found:
                    continue
                hit = cached(provider, symbol, rng)
                if isinstance(hit, dict):
                    found[symbol] = hit
                elif isinstance(hit, str):
                    errors[symbol] = hit
                else:
                    missing.append(symbol)
            if missing:
                try:
                    results = await FETCHERS[provider](client, missing, rng)
                except Exception as error:  # noqa: BLE001 - whole-batch failure
                    results = {s: error for s in missing}
                for symbol, result in results.items():
                    if isinstance(result, dict):
                        found[symbol] = result
                        errors.pop(symbol, None)
                        store(provider, symbol, rng, result)
                        note_status(provider, True)
                    else:
                        message = f'{PROVIDERS[provider]["name"]}: {describe(result)}'
                        errors[symbol] = message
                        store(provider, symbol, rng, message)
                        note_status(provider, False, describe(result))
            if all(s in found for s in symbols):
                break
    return found, {s: m for s, m in errors.items() if s not in found}


# ---------- routes ----------

@router.get('/providers')
async def providers(_: User = Depends(current_user)):
    return {
        'default': settings.market_provider,
        'providers': [{'id': pid, **info, 'available': available(pid), 'status': _status.get(pid)} for pid, info in PROVIDERS.items()],
        'checked_at': round(time.time()),
    }


@router.get('/series')
async def series(response: Response, symbols: str = Query(..., max_length=400), range: Range = '1D',  # noqa: A002
                 provider: str = 'auto', _: User = Depends(current_user)):
    wanted = list(dict.fromkeys(s.strip().upper() for s in symbols.split(',') if s.strip()))
    if not wanted or len(wanted) > 30 or not all(SYMBOL.match(s) for s in wanted):
        raise HTTPException(status_code=422, detail='Give 1 to 30 valid symbols, separated by commas.')
    if provider != 'auto' and provider not in PROVIDERS:
        raise HTTPException(status_code=422, detail='Unknown provider.')
    if provider != 'auto' and not available(provider):
        return {'range': range, 'series': {}, 'errors': {s: f'{PROVIDERS[provider]["name"]} is not set up on the server' for s in wanted}}
    found, errors = await load(wanted, range, provider)
    response.headers['Cache-Control'] = f'private, max-age={min(TTL[range], 300)}'
    return {'range': range, 'series': found, 'errors': errors}


# ---------- news ----------

_news_cache: dict[str, tuple[float, list[dict]]] = {}
NEWS_TTL = 600


async def yahoo_news(client: httpx.AsyncClient, symbol: str, count: int) -> list[dict]:
    query = YAHOO_INDEX.get(symbol, symbol.replace('.', '-'))
    response = await client.get('https://query1.finance.yahoo.com/v1/finance/search',
                                params={'q': query, 'quotesCount': 0, 'newsCount': count, 'enableFuzzyQuery': 'false'},
                                headers={'User-Agent': BROWSER_UA, 'Accept': 'application/json'})
    response.raise_for_status()
    items = []
    for item in response.json().get('news') or []:
        link = item.get('link') or ''
        if not item.get('title') or not link.startswith(('https://', 'http://')):
            continue
        items.append({'title': item['title'], 'publisher': item.get('publisher') or '', 'url': link,
                      'published_at': item.get('providerPublishTime'), 'tickers': (item.get('relatedTickers') or [])[:6]})
    return items


@router.get('/news')
async def news(response: Response, symbol: str = Query(..., max_length=12), count: int = Query(8, ge=1, le=20), _: User = Depends(current_user)):
    symbol = symbol.strip().upper()
    if not SYMBOL.match(symbol):
        raise HTTPException(status_code=422, detail='Invalid symbol.')
    hit = _news_cache.get(symbol)
    if hit and hit[0] > time.monotonic():
        items = hit[1]
    else:
        if not settings.yahoo_enabled:
            return {'symbol': symbol, 'items': [], 'error': 'News comes from Yahoo Finance, which is turned off on this server.'}
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
                items = await yahoo_news(client, symbol, 20)
        except Exception as error:  # noqa: BLE001
            return {'symbol': symbol, 'items': [], 'error': f'News is unavailable right now ({describe(error)}).'}
        _news_cache[symbol] = (time.monotonic() + NEWS_TTL, items)
    response.headers['Cache-Control'] = 'private, max-age=300'
    return {'symbol': symbol, 'items': items[:count], 'source': 'Yahoo Finance'}
