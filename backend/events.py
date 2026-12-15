"""Upcoming earnings and dividend dates from Yahoo Finance, so a paper trade can be planned around them.

Yahoo's quote summary needs a session cookie and a "crumb" token, fetched once and reused for an hour.
Results are cached per symbol for six hours, and every answer says where it came from and when.
"""
import asyncio
import time
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from backend.auth import current_user
from backend.config import settings
from backend.market import BROWSER_UA, ET, SYMBOL, TIMEOUT, YAHOO_INDEX, describe
from backend.models import User

router = APIRouter(prefix='/api/market', tags=['market'])

EVENTS_TTL = 6 * 3600
CRUMB_TTL = 3600
_cache: dict[str, tuple[float, dict]] = {}
_session: dict = {'crumb': None, 'cookies': None, 'expires': 0.0}
_lock = asyncio.Lock()


async def crumb(client: httpx.AsyncClient) -> str:
    async with _lock:
        if _session['crumb'] and _session['expires'] > time.monotonic():
            client.cookies.update(_session['cookies'])
            return _session['crumb']
        await client.get('https://fc.yahoo.com')  # sets the session cookie (the page itself is a 404)
        response = await client.get('https://query2.finance.yahoo.com/v1/test/getcrumb')
        response.raise_for_status()
        token = response.text.strip()
        if not token or '<' in token:
            raise RuntimeError('Yahoo didn’t return a session token')
        _session.update(crumb=token, cookies=dict(client.cookies), expires=time.monotonic() + CRUMB_TTL)
        return token


def day(raw) -> str | None:
    """A Yahoo timestamp as a New York calendar date."""
    if not isinstance(raw, (int, float)) or raw <= 0:
        return None
    return datetime.fromtimestamp(raw, ET).date().isoformat()


def raw(node):
    return node.get('raw') if isinstance(node, dict) else node


def shape(symbol: str, summary: dict, dividends: list[dict]) -> dict:
    today = datetime.now(ET).date().isoformat()
    cal = summary.get('calendarEvents') or {}
    detail = summary.get('summaryDetail') or {}
    earn = cal.get('earnings') or {}
    dates = sorted(d for d in (day(raw(x)) for x in earn.get('earningsDate') or []) if d)
    upcoming = [d for d in dates if d >= today]
    ex_div = day(raw(cal.get('exDividendDate'))) or day(raw(detail.get('exDividendDate')))
    pay = day(raw(cal.get('dividendDate')))
    last = dividends[-1] if dividends else None
    return {
        'symbol': symbol,
        'earnings': {'date': upcoming[0], 'end': upcoming[-1] if len(upcoming) > 1 else None, 'estimated': bool(earn.get('isEarningsDateEstimate'))} if upcoming else None,
        'last_earnings': dates[-1] if dates and not upcoming else None,
        'ex_dividend': ex_div, 'ex_dividend_upcoming': bool(ex_div and ex_div >= today),
        'dividend_date': pay, 'dividend_rate': raw(detail.get('dividendRate')), 'dividend_yield': raw(detail.get('dividendYield')),
        'last_dividend': last,
        'source': 'Yahoo Finance', 'fetched_at': round(time.time()),
    }


async def fetch(client: httpx.AsyncClient, symbol: str) -> dict:
    ticker = YAHOO_INDEX.get(symbol, symbol.replace('.', '-'))
    token = await crumb(client)
    summary_r, chart_r = await asyncio.gather(
        client.get(f'https://query2.finance.yahoo.com/v10/finance/quoteSummary/{ticker}', params={'modules': 'calendarEvents,summaryDetail', 'crumb': token}),
        client.get(f'https://query1.finance.yahoo.com/v8/finance/chart/{ticker}', params={'range': '1y', 'interval': '1d', 'events': 'div'}),
    )
    if summary_r.status_code == 401:
        _session.update(crumb=None, expires=0)  # stale token: fetch a fresh one next time
    summary_r.raise_for_status()
    result = (summary_r.json().get('quoteSummary') or {}).get('result') or [{}]
    dividends: list[dict] = []
    if chart_r.status_code == 200:
        events = ((chart_r.json().get('chart') or {}).get('result') or [{}])[0].get('events') or {}
        dividends = sorted(({'date': day(d.get('date')), 'amount': d.get('amount')} for d in (events.get('dividends') or {}).values() if d.get('date')),
                           key=lambda d: d['date'] or '')
    return shape(symbol, result[0] or {}, dividends)


@router.get('/events')
async def events(response: Response, symbols: str = Query(..., max_length=300), _: User = Depends(current_user)):
    """Next earnings date (and whether it's an estimate), ex-dividend and payment dates, and the last dividend, per symbol."""
    wanted = list(dict.fromkeys(s.strip().upper() for s in symbols.split(',') if s.strip()))[:20]
    if not wanted or any(not SYMBOL.match(s) for s in wanted):
        raise HTTPException(422, 'Give up to 20 valid symbols, separated by commas.')
    out: dict[str, dict] = {}
    errors: dict[str, str] = {}
    need = []
    for s in wanted:
        hit = _cache.get(s)
        if hit and hit[0] > time.monotonic():
            out[s] = hit[1]
        else:
            need.append(s)
    if need:
        if not settings.yahoo_enabled:
            errors.update({s: 'Earnings and dividend dates come from Yahoo Finance, which is turned off on this server.' for s in need})
        else:
            async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True, headers={'User-Agent': BROWSER_UA}) as client:  # an Accept: json header makes getcrumb answer 406
                results = await asyncio.gather(*(fetch(client, s) for s in need), return_exceptions=True)
            for s, r in zip(need, results):
                if isinstance(r, Exception):
                    errors[s] = f'Dates unavailable right now ({describe(r)}).'
                else:
                    out[s] = r
                    _cache[s] = (time.monotonic() + EVENTS_TTL, r)
    response.headers['Cache-Control'] = 'private, max-age=600'
    return {'events': out, 'errors': errors, 'checked_at': datetime.now(timezone.utc).isoformat()}
