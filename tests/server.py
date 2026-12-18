"""The real API with a pretend Yahoo Finance behind it, so tests don't depend on the internet or on market hours.

Only the outside world is replaced: every request VANTIV would send to Yahoo is answered here, in Yahoo's own
format, and then goes through the app's normal parsing, caching and error handling. Prices come from a formula,
so the same symbol always has the same price on the same day, whichever range asks for it.

    python -m uvicorn tests.server:app --port 8099
"""
import math
import time
import zlib
from datetime import datetime, time as clock, timedelta
from zoneinfo import ZoneInfo

import httpx

ET = ZoneInfo('America/New_York')
BASE = {'^GSPC': 6000, '^IXIC': 20000, '^DJI': 44000, '^VIX': 16, 'SPY': 600, 'QQQ': 520, 'VTI': 300, 'DIA': 440, 'AAPL': 250, 'MSFT': 430, 'NVDA': 140,
        'TSLA': 350, 'AMZN': 220, 'GOOGL': 190, 'META': 600, 'JPM': 240, 'KO': 62, 'JNJ': 150, 'AMD': 130}


def price(ticker: str, ts: float) -> float:
    seed = zlib.crc32(ticker.encode())
    base = BASE.get(ticker, 20 + seed % 300)
    day = ts / 86400
    phase = (seed % 628) / 100
    years_ago = (time.time() - ts) / (365 * 86400)
    return round(base * (1 - 0.1 * years_ago) * (1 + 0.07 * math.sin(day / 9 + phase) + 0.012 * math.sin(day / 1.7 + phase)), 2)


def sessions(count: int) -> list[datetime]:
    """The last `count` weekdays' opening times, including today once a few bars exist."""
    now = datetime.now(ET)
    out, day = [], now.date()
    while len(out) < count:
        opened = datetime.combine(day, clock(9, 30), ET)
        if day.weekday() < 5 and now >= opened + timedelta(minutes=20):
            out.append(opened)
        day -= timedelta(days=1)
    return out[::-1]


def chart(ticker: str, rng: str, interval: str) -> dict:
    now = time.time()
    if interval.endswith('m'):
        step = int(interval[:-1]) * 60
        stamps = [t for opened in sessions(5) for t in range(int(opened.timestamp()), int(opened.timestamp()) + 23400, step) if t <= now]
    else:
        days = {'1mo': 22, '3mo': 64, '1y': 252, '5y': 1260}[rng]
        stamps = [int(d.timestamp()) for d in sessions(days)][:: 5 if interval == '1wk' else 1]
    # A day's bar carries its closing price, so daily and intraday prices agree.
    at = (lambda t: t) if interval.endswith('m') else (lambda t: min(t + 23400, now))
    return {'meta': {'longName': f'{ticker} Test Company', 'currency': 'USD'}, 'timestamp': stamps,
            'indicators': {'quote': [{'close': [price(ticker, at(t)) for t in stamps]}]},
            'events': {'dividends': {'1': {'date': int(now - 40 * 86400), 'amount': 0.26}}}}


def company(ticker: str) -> dict:
    now, raw = time.time(), lambda v: {'raw': v}
    last = price(ticker, now)
    return {
        'price': {'longName': f'{ticker} Test Company', 'regularMarketPrice': raw(last), 'marketCap': raw(2.5e12), 'quoteType': 'EQUITY'}, 'quoteType': {'quoteType': 'EQUITY'},
        'summaryDetail': {'trailingPE': raw(28.4), 'forwardPE': raw(25.1), 'dividendRate': raw(1.04), 'dividendYield': raw(0.006), 'fiftyTwoWeekHigh': raw(last * 1.2), 'fiftyTwoWeekLow': raw(last * 0.8),
                          'exDividendDate': raw(int(now - 40 * 86400))},
        'financialData': {'revenueGrowth': raw(0.08), 'profitMargins': raw(0.25), 'returnOnEquity': raw(0.3), 'debtToEquity': raw(80.0), 'freeCashflow': raw(9e10)},
        'defaultKeyStatistics': {'beta': raw(1.1), 'priceToBook': raw(9.0)},
        'assetProfile': {'sector': 'Technology', 'industry': 'Software', 'longBusinessSummary': 'A made-up company used in tests.'},
        'calendarEvents': {'earnings': {'earningsDate': [raw(int(now + 20 * 86400))], 'isEarningsDateEstimate': True}, 'exDividendDate': raw(int(now - 40 * 86400))},
    }


def yahoo(request: httpx.Request) -> httpx.Response:
    url, query = request.url, dict(request.url.params)
    ticker = url.path.rsplit('/', 1)[-1]
    if url.host == 'fc.yahoo.com':
        return httpx.Response(404, headers={'set-cookie': 'A3=test; Path=/; Domain=yahoo.com'})
    if url.path.endswith('/getcrumb'):
        return httpx.Response(200, text='test-crumb')
    if ticker.startswith('ZZ'):  # symbols that don't exist
        return httpx.Response(404, json={'chart': {'result': None, 'error': {'description': 'No data found'}}})
    if '/finance/chart/' in url.path:
        return httpx.Response(200, json={'chart': {'result': [chart(ticker, query['range'], query['interval'])], 'error': None}})
    if '/quoteSummary/' in url.path:
        return httpx.Response(200, json={'quoteSummary': {'result': [company(ticker)], 'error': None}})
    if url.path.endswith('/finance/search'):
        return httpx.Response(200, json={'news': [{'title': f'{query["q"]} test headline {i}', 'publisher': 'Test Wire', 'link': f'https://example.com/news/{i}',
                                                   'providerPublishTime': int(time.time() - i * 3600), 'relatedTickers': [query['q']]} for i in range(1, 6)]})
    raise httpx.ConnectError(f'Tests tried to reach {url}', request=request)


class OfflineClient(httpx.AsyncClient):
    def __init__(self, **kwargs):
        super().__init__(**{**kwargs, 'transport': httpx.MockTransport(yahoo)})


httpx.AsyncClient = OfflineClient  # before the app is imported, so nothing in it can reach the network

from backend.main import app  # noqa: E402,F401
