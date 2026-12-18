"""Twelve Data and Tiingo: their formats, unknown symbols, and the order providers are tried in."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from common import check, finish
import httpx
from backend import market
from backend.config import settings

settings.twelve_data_api_key = settings.tiingo_api_key = 'k'
now = datetime(2026, 12, 11, 20, 55, tzinfo=timezone.utc)  # a Friday, 3:55 PM in New York


def intraday(days: int) -> list[datetime]:
    opens = [(now - timedelta(days=d)).replace(hour=14, minute=30) for d in range(days, -1, -1)]
    return [o + timedelta(minutes=m) for o in opens if o.weekday() < 5 for m in range(0, 390, 5)]


def handler(request: httpx.Request) -> httpx.Response:
    url, q = str(request.url), dict(request.url.params)
    if 'twelvedata' in url:
        symbols = q['symbol'].split(',')
        # Twelve Data gives New York times, newest first.
        times = [t.astimezone(market.ET).strftime('%Y-%m-%d %H:%M:%S') for t in intraday(3)] if q['interval'] == '5min' else [(now - timedelta(days=i)).strftime('%Y-%m-%d') for i in range(int(q['outputsize']))][::-1]
        one = lambda s: {'code': 404, 'message': 'symbol not found', 'status': 'error'} if s == 'BAD' else {  # noqa: E731
            'meta': {'symbol': s, 'currency': 'USD'}, 'values': [{'datetime': t, 'close': str(100 + i)} for i, t in enumerate(times)][::-1], 'status': 'ok'}
        return httpx.Response(200, json=one(symbols[0]) if len(symbols) == 1 else {s: one(s) for s in symbols})
    if request.headers.get('authorization') != 'Token k':
        return httpx.Response(401)
    if 'zzzz' in url.lower():
        return httpx.Response(404, json={'detail': 'not found'})
    if '/iex/' in url:
        return httpx.Response(200, json=[{'date': t.isoformat().replace('+00:00', 'Z'), 'close': 50 + i * .1} for i, t in enumerate(intraday(3))])
    return httpx.Response(200, json=[{'date': (now - timedelta(days=i)).strftime('%Y-%m-%dT00:00:00.000Z'), 'close': 10.0, 'adjClose': 9.5 + i} for i in range(30, -1, -1)])


def fetch(provider, symbols, rng):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await provider(client, symbols, rng)
    return asyncio.run(go())


def last_day(series) -> date:
    return market.et_date(series['points'][-1][0])


friday = date(2026, 12, 11)
r = fetch(market.twelvedata, ['SPX', 'AAPL'], '1D')
check('Twelve Data today: one session only', all(not isinstance(d, Exception) and {market.et_date(t) for t, _ in d['points']} == {friday} for d in r.values()), r)
check('Twelve Data uses an ETF for an index and says so', r['SPX']['proxy'] == 'SPY' and not r['AAPL']['proxy'], (r['SPX']['proxy'], r['AAPL']['proxy']))
check('Twelve Data gives the previous close', r['AAPL']['prev_close'] is not None and r['AAPL']['prev_close'] < r['AAPL']['points'][0][1], r['AAPL']['prev_close'])
r = fetch(market.twelvedata, ['AAPL', 'BAD'], '1M')
check('Twelve Data: one bad symbol doesn’t spoil the rest', isinstance(r['BAD'], Exception) and isinstance(r['AAPL'], dict), r)
check('Twelve Data daily bars are oldest first', r['AAPL']['points'] == sorted(r['AAPL']['points']) and last_day(r['AAPL']) == friday)
r = fetch(market.tiingo, ['DJI', 'MSFT'], '1D')
check('Tiingo today: one session, with the index as an ETF', r['DJI']['proxy'] == 'DIA' and {market.et_date(t) for t, _ in r['MSFT']['points']} == {friday}, r['DJI'])
r = fetch(market.tiingo, ['MSFT', 'ZZZZ'], '1M')
check('Tiingo daily uses adjusted closes on the right dates', r['MSFT']['points'][-1][1] == 9.5 and last_day(r['MSFT']) == friday, r['MSFT']['points'][-1])
check('Tiingo: unknown symbol is an error', isinstance(r['ZZZZ'], Exception))

check('Yahoo first by default', market.chain('auto') == ['yahoo', 'twelvedata', 'tiingo'], market.chain('auto'))
settings.market_provider = 'tiingo'
check('MARKET_PROVIDER goes first', market.chain('auto') == ['tiingo', 'yahoo', 'twelvedata'], market.chain('auto'))
settings.yahoo_enabled, settings.tiingo_api_key = False, ''
check('providers that are off or have no key are skipped', market.chain('auto') == ['twelvedata'], market.chain('auto'))
check('an explicit choice isn’t swapped', market.chain('yahoo') == ['yahoo'])
finish()
