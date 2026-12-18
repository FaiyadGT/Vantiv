"""Watchlist and lesson notes, chart layouts, company events and shared reports."""
import asyncio
from datetime import datetime, timedelta, timezone
from common import check, finish, new_york_today
from fastapi.testclient import TestClient
import backend.paper as paper, backend.events as events
from backend.main import app

price = {'AAA': 100.0}
async def fake_load(symbols, rng, provider):
    return {s: {'source': 'yahoo', 'points': [[1, price.get(s, 50.0)], [2, price.get(s, 50.0)]], 'prev_close': price.get(s, 50.0)} for s in symbols}, {}
paper.load = fake_load
future = int((datetime.now(timezone.utc) + timedelta(days=20)).timestamp())
past = int((datetime.now(timezone.utc) - timedelta(days=60)).timestamp())
calls = []
async def fake_fetch(client, symbol):
    calls.append(symbol)
    if symbol == 'BAD': raise RuntimeError('boom')
    return events.shape(symbol, {'calendarEvents': {'earnings': {'earningsDate': [{'raw': future}], 'isEarningsDateEstimate': True}, 'exDividendDate': {'raw': past}},
                                 'summaryDetail': {'dividendRate': {'raw': 1.04}, 'dividendYield': {'raw': 0.005}}}, [{'date': '2026-11-12', 'amount': 0.26}])
events.fetch = fake_fetch

c = TestClient(app)
assert c.post('/api/auth/register', json={'email': 'b3@example.com', 'password': 'batch three 1', 'display_name': 'Riley Chen'}).status_code == 201

# Watchlist notes and tags
r = c.put('/api/watchlist/notes/aapl', json={'note': 'Services growth thesis', 'tags': ['Long term', 'tech', 'TECH', ' ']})
check('save watch note', r.status_code == 200 and r.json()['tags'] == ['Long term', 'tech'], r.text)
check('bad tag rejected', c.put('/api/watchlist/notes/MSFT', json={'tags': ['<script>']}).status_code == 422)
check('too many tags rejected', c.put('/api/watchlist/notes/MSFT', json={'tags': [f't{i}' for i in range(9)]}).status_code == 422)
c.put('/api/watchlist/notes/MSFT', json={'note': '', 'tags': ['Tech', 'dividends']})
r = c.get('/api/watchlist/notes').json()
check('list notes and all tags', set(r['notes']) == {'AAPL', 'MSFT'} and r['tags'] == ['dividends', 'Long term', 'tech'] and r['notes']['MSFT']['tags'] == ['tech', 'dividends'], r)
c.put('/api/watchlist/notes/MSFT', json={'note': '', 'tags': []})
check('empty note deletes', 'MSFT' not in c.get('/api/watchlist/notes').json()['notes'])

# Lesson notes
r = c.post('/api/notes', json={'lesson_id': 'position-sizing', 'kind': 'bookmark'})
b = r.json()['id']
check('bookmark', r.status_code == 201)
check('bookmark is idempotent', c.post('/api/notes', json={'lesson_id': 'position-sizing', 'kind': 'bookmark'}).json()['id'] == b)
check('snippet needs text', c.post('/api/notes', json={'lesson_id': 'stop-orders', 'kind': 'snippet', 'quote': '  '}).status_code == 422)
r = c.post('/api/notes', json={'lesson_id': 'stop-orders', 'kind': 'snippet', 'quote': 'A stop  becomes a\n market order', 'note': 'gaps!'})
sn = r.json()
check('snippet saved, whitespace tidied', r.status_code == 201 and sn['quote'] == 'A stop becomes a market order', sn)
check('edit note', c.patch(f'/api/notes/{sn["id"]}', json={'note': 'Gaps skip stops'}).json()['note'] == 'Gaps skip stops')
check('bad lesson id', c.post('/api/notes', json={'lesson_id': '../x', 'kind': 'bookmark'}).status_code == 422)
check('list', len(c.get('/api/notes').json()['notes']) == 2)
check('delete', c.delete(f'/api/notes/{b}').status_code == 204 and len(c.get('/api/notes').json()['notes']) == 1)

# Chart layouts
lay = {'default': {'range': '3M', 'sma20': True, 'sma50': True, 'rsi': False, 'size': 'tall'}, 'saved': [{'name': 'Swing', 'range': '1M', 'sma20': True, 'sma50': False, 'rsi': True, 'size': 'standard'}]}
check('save layouts', c.put('/api/progress/chart-layouts', json=lay).status_code == 200)
p = c.get('/api/progress').json()
check('layouts returned, not mixed into settings', p['chart_layouts']['default']['range'] == '3M' and 'chart_layouts' not in p['settings'], p)
check('duplicate names rejected', c.put('/api/progress/chart-layouts', json={'saved': [{'name': 'A'}, {'name': 'a'}]}).status_code == 422)
check('bad range rejected', c.put('/api/progress/chart-layouts', json={'default': {'range': '10Y'}}).status_code == 422)
check('settings PATCH cannot touch layouts', c.patch('/api/progress/settings', json={'chart_layouts': 'x'}).status_code == 422)

# Events
r = c.get('/api/market/events?symbols=AAPL,bad,AAPL').json()
check('events shape', r['events']['AAPL']['earnings']['estimated'] is True and r['events']['AAPL']['earnings']['date'] > new_york_today().isoformat(), r)
check('past ex-div flagged', r['events']['AAPL']['ex_dividend_upcoming'] is False and r['events']['AAPL']['last_dividend']['amount'] == 0.26)
check('source and time', r['events']['AAPL']['source'] == 'Yahoo Finance' and r['events']['AAPL']['fetched_at'] > 0)
check('error per symbol', 'BAD' in r['errors'])
n = len(calls); c.get('/api/market/events?symbols=AAPL')
check('cached', len(calls) == n)
check('invalid symbols', c.get('/api/market/events?symbols=%3Cx%3E').status_code == 422)

# Reports
c.post('/api/paper/orders', json={'symbol': 'AAA', 'side': 'buy', 'qty': 10, 'order_type': 'market', 'setup': 'breakout', 'thesis': 'Private reasoning', 'stop_price': 95})
price['AAA'] = 110.0
c.post('/api/paper/orders', json={'symbol': 'AAA', 'side': 'sell', 'qty': 10, 'order_type': 'market'})
today = new_york_today()
r = c.post('/api/reports', json={'kind': 'journal', 'start': (today - timedelta(days=7)).isoformat(), 'end': (today + timedelta(days=1)).isoformat(), 'include_notes': False})
check('create journal report', r.status_code == 201 and len(r.json()['token']) >= 30, r.text)
token, rid = r.json()['token'], r.json()['id']
anon = TestClient(app)
s = anon.get(f'/api/reports/shared/{token}')
d = s.json()
check('shared report readable signed out', s.status_code == 200 and d['stats']['closed'] == 1 and d['stats']['wins'] == 1 and d['stats']['realized'] == 100, d.get('stats'))
check('no email anywhere', 'b3@example.com' not in s.text)
check('notes left out when asked', 'Private reasoning' not in s.text and d['trades'][0]['thesis'] is None)
check('name not included by default', d['author'] is None)
check('privacy headers', s.headers.get('cache-control') == 'no-store' and 'noindex' in s.headers.get('x-robots-tag', ''))
check('coach section', len(d['coach']) == 1)
check('views counted', c.get('/api/reports').json()['reports'][0]['views'] == 1)
check('token not listed', 'token' not in c.get('/api/reports').json()['reports'][0])
check('wrong token 404', anon.get('/api/reports/shared/' + 'x' * 32).status_code == 404)
r = c.post('/api/reports', json={'kind': 'journal', 'start': today.isoformat(), 'end': today.isoformat(), 'include_notes': True, 'include_name': True})
d = anon.get(f'/api/reports/shared/{r.json()["token"]}').json()
check('notes and name when asked', d['author'] == 'Riley Chen' and any(t['thesis'] == 'Private reasoning' for t in d['trades']), d)
check('end before start rejected', c.post('/api/reports', json={'kind': 'journal', 'start': today.isoformat(), 'end': (today - timedelta(days=1)).isoformat()}).status_code == 422)
check('challenge must be finished', c.post('/api/reports', json={'kind': 'challenge', 'run_id': 999}).status_code == 404)
check('delete revokes', c.delete(f'/api/reports/{rid}').status_code == 204 and anon.get(f'/api/reports/shared/{token}').status_code == 404)
c2 = TestClient(app); c2.post('/api/auth/register', json={'email': 'b3b@example.com', 'password': 'batch three 2', 'display_name': 'X'})
check('other user cannot delete', c2.delete(f'/api/reports/{r.json()["id"]}').status_code == 404)
check('other user cannot edit notes', c2.patch(f'/api/notes/{sn["id"]}', json={'note': 'x'}).status_code == 404)

# Export includes notes
e = c.get('/api/data/export').json()
check('export has notes', e['watchlist_notes'][0]['symbol'] == 'AAPL' and e['lesson_notes'][0]['lesson_id'] == 'stop-orders' and e['settings']['chart_layouts']['default']['size'] == 'tall')
finish()
