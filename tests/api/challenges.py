"""Practice challenges."""
from common import check, finish
from fastapi.testclient import TestClient
import backend.paper as paper, backend.challenges as ch
from backend.main import app

px = {'NVDA': 100.0, 'AAPL': 200.0, 'MSFT': 400.0, 'VTI': 250.0, 'VXUS': 60.0, 'BND': 72.0, 'KO': 60.0, 'JNJ': 150.0, 'XOM': 110.0, 'JPM': 200.0, 'AMZN': 180.0}
async def fake_load(symbols, rng, provider):
    return {s: {'source': 'yahoo', 'points': [[1, px[s]], [2, px[s]]], 'prev_close': px[s]} for s in symbols if s in px}, {s: 'none' for s in symbols if s not in px}
paper.load = fake_load

c = TestClient(app)
assert c.post('/api/auth/register', json={'email': 'ch@example.com', 'password': 'chal password 1', 'display_name': 'C'}).status_code == 201
o = c.get('/api/challenges').json()
check('four challenges', len(o['challenges']) == 4 and o['active'] is None, o)
c.post('/api/paper/orders', json={'symbol': 'MSFT', 'side': 'buy', 'qty': 5, 'order_type': 'market'})

r = c.post('/api/challenges/start', json={'challenge_id': 'diversify'})
check('start diversify', r.status_code == 200 and r.json()['active']['challenge_id'] == 'diversify', r.text[:300])
a = r.json()['active']
check('backup taken first', a['backup_id'] is not None and c.get('/api/data/backups').json()['backups'][0]['reason'] == 'before-challenge')
st = c.get('/api/paper').json()
check('seeded NVDA and AAPL', {p['symbol']: p['qty'] for p in st['positions']} == {'NVDA': 600, 'AAPL': 125}, st['positions'])
check('cash left 15k', abs(st['account']['cash'] - 15000) < 1, st['account']['cash'])
check('old MSFT gone from account', all(p['symbol'] != 'MSFT' for p in st['positions']))
check('nothing done yet', a['progress']['done'] == 0 or not a['progress']['complete'], a['progress'])
check('second start refused', c.post('/api/challenges/start', json={'challenge_id': 'etf-core'}).status_code == 409)

def order(sym, side, qty, **kw):
    r = c.post('/api/paper/orders', json={'symbol': sym, 'side': side, 'qty': qty, 'order_type': 'market', 'thesis': 'spread risk', **kw})
    assert r.status_code in (200, 201), r.text
order('NVDA', 'sell', 420); order('AAPL', 'sell', 40)  # NVDA 18k, AAPL 17k
for sym, q in [('KO', 250), ('JNJ', 100), ('XOM', 130), ('JPM', 75), ('VTI', 20)]:
    order(sym, 'buy', q)
p = c.get('/api/challenges').json()['active']['progress']
check('diversify complete', p['complete'], p['checks'])

coach = c.get('/api/coach').json()
nv = next((t for t in coach['trades'] if t['symbol'] == 'NVDA'), None)
check('seeded sale not flagged no-stop / no-plan', nv and not {'no-stop', 'no-plan'} & {f['code'] for f in nv['flags']}, nv and nv['flags'])

r = c.post('/api/challenges/finish')
check('finish returns review', r.status_code == 200 and r.json()['review']['complete'] and len(r.json()['review']['trades']) == 7, r.text[:300])
o = c.get('/api/challenges').json()
check('completed flag', next(x for x in o['challenges'] if x['id'] == 'diversify')['completed'] and o['active'] is None)
run_id = o['history'][0]['id']
check('past review', c.get(f'/api/challenges/runs/{run_id}').json()['review']['done'] == 4)

# one-percent: one good and one too-risky buy
c.post('/api/challenges/start', json={'challenge_id': 'one-percent'})
order('AAPL', 'buy', 20, stop_price=190)            # risk 200 <= 250
order('MSFT', 'buy', 10, stop_price=370)            # risk 300 > 250
p = c.get('/api/challenges').json()['active']['progress']
check('one-percent tracks risk', [x['done'] for x in p['checks']] == [False, True, False], p['checks'])
risky = next(t for t in p['trades'] if t['symbol'] == 'MSFT')
check('trade notes risk pct', risky['risk'] == 300 and risky['risk_pct'] == 1.2, risky)

# reset during a challenge ends it
c.post('/api/paper/reset', json={'starting_cash': 25000})
check('reset abandons challenge', c.get('/api/challenges').json()['active'] is None)
check('finish with none', c.post('/api/challenges/finish').status_code == 404)

c.post('/api/challenges/start', json={'challenge_id': 'plan-first'})
order('AAPL', 'buy', 10, setup='breakout', stop_price=190, target_price=220)
p = c.get('/api/challenges').json()['active']['progress']
check('plan-first: 2R counted', p['checks'][1]['done'] and p['checks'][2]['done'] and not p['checks'][0]['done'], p['checks'])
check('abandon', c.post('/api/challenges/abandon').status_code == 200 and c.get('/api/challenges').json()['active'] is None)
check('unknown challenge', c.post('/api/challenges/start', json={'challenge_id': 'x'}).status_code == 404)
finish()
