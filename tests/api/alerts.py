"""Price, move, RSI and moving-average alerts."""
from common import check, finish
from fastapi.testclient import TestClient
import backend.alerts as alerts
from backend.main import app

# Fake market data: AAA at 110 (prev close 100, +10%); BBB falling steadily so RSI is low and price is under its 50-day average.
def series(points, prev=None):
    return {'source': 'yahoo', 'points': points, 'prev_close': prev}
prices = {'AAA': 110.0}
async def fake_load(symbols, rng, provider):
    out = {}
    for s in symbols:
        if s == 'AAA':
            out[s] = series([[1, 100.0], [2, prices['AAA']]], 100.0) if rng == '1D' else series([[i, 100.0 + i * 0.1] for i in range(63)])
        elif s == 'BBB':
            out[s] = series([[1, 50.0], [2, 48.0]], 50.0) if rng == '1D' else series([[i, 80.0 - i * 0.5] for i in range(63)])
    return out, {s: 'No data' for s in symbols if s not in out}
alerts.load = fake_load

c = TestClient(app)
assert c.post('/api/auth/register', json={'email': 'alerts@example.com', 'password': 'alert password 1', 'display_name': 'A'}).status_code == 201
check('empty list', c.get('/api/alerts').json()['alerts'] == [])
for body, why in [({'symbol': 'AAA', 'kind': 'price_above'}, 'missing price'), ({'symbol': 'AAA', 'kind': 'rsi_above', 'value': 150}, 'rsi > 99'),
                  ({'symbol': 'bad symbol!', 'kind': 'price_above', 'value': 1}, 'bad symbol'), ({'symbol': 'AAA', 'kind': 'move_up', 'value': 0}, 'zero move'),
                  ({'symbol': 'AAA', 'kind': 'nonsense', 'value': 1}, 'bad kind')]:
    check(f'rejects {why}', c.post('/api/alerts', json=body).status_code == 422)
made = {}
for key, body in {
    'above_hit': {'symbol': 'AAA', 'kind': 'price_above', 'value': 105},
    'above_miss': {'symbol': 'AAA', 'kind': 'price_above', 'value': 120},
    'below_miss': {'symbol': 'AAA', 'kind': 'price_below', 'value': 100},
    'move_hit': {'symbol': 'AAA', 'kind': 'move_up', 'value': 5},
    'move_down_hit': {'symbol': 'BBB', 'kind': 'move_down', 'value': 3},
    'rsi_low_hit': {'symbol': 'BBB', 'kind': 'rsi_below', 'value': 30},
    'rsi_high_miss': {'symbol': 'BBB', 'kind': 'rsi_above', 'value': 70},
    'sma_below_hit': {'symbol': 'bbb', 'kind': 'below_sma50', 'value': 999},
    'sma_above_hit': {'symbol': 'AAA', 'kind': 'above_sma50'},
}.items():
    r = c.post('/api/alerts', json=body); made[key] = r.json(); check(f'create {key}', r.status_code == 201, r.text)
check('sma alert stores no value, symbol uppercased', made['sma_below_hit']['value'] is None and made['sma_below_hit']['symbol'] == 'BBB')
data = c.get('/api/alerts').json()
by = {a['id']: a for a in data['alerts']}
fired = {k for k, a in made.items() if not by[a['id']]['active']}
check('right alerts fire', fired == {'above_hit', 'move_hit', 'move_down_hit', 'rsi_low_hit', 'sma_below_hit', 'sma_above_hit'}, str(fired))
check('unseen count', data['unseen'] == 6, data['unseen'])
check('message and price recorded', by[made['above_hit']['id']]['triggered_price'] == 110.0 and '$105.00' in by[made['above_hit']['id']]['message'])
check('quotes include indicators', data['quotes']['BBB']['rsi'] is not None and data['quotes']['BBB']['rsi'] < 30 and data['quotes']['AAA']['sma50'] is not None)
check('fires only once', c.get('/api/alerts').json()['unseen'] == 6)
check('mark seen', c.post('/api/alerts/seen').status_code == 204 and c.get('/api/alerts').json()['unseen'] == 0)
prices['AAA'] = 121.0
data = c.get('/api/alerts').json(); by = {a['id']: a for a in data['alerts']}
check('fires when price moves later', not by[made['above_miss']['id']]['active'] and data['unseen'] == 1)
r = c.post(f"/api/alerts/{made['above_hit']['id']}/rearm"); check('re-arm', r.status_code == 200 and r.json()['active'] and r.json()['triggered_at'] is None)
check('re-armed fires again', not {a['id']: a for a in c.get('/api/alerts').json()['alerts']}[made['above_hit']['id']]['active'])
other = TestClient(app)
other.post('/api/auth/register', json={'email': 'alerts2@example.com', 'password': 'alert password 2', 'display_name': 'B'})
check('other user sees none', other.get('/api/alerts').json()['alerts'] == [])
check('other user cannot delete', other.delete(f"/api/alerts/{made['above_hit']['id']}").status_code == 404)
check('other user cannot re-arm', other.post(f"/api/alerts/{made['above_hit']['id']}/rearm").status_code == 404)
check('delete', c.delete(f"/api/alerts/{made['above_hit']['id']}").status_code == 204 and len(c.get('/api/alerts').json()['alerts']) == 8)
for i in range(42): c.post('/api/alerts', json={'symbol': 'AAA', 'kind': 'price_above', 'value': 500 + i})
check('limit of 50', c.post('/api/alerts', json={'symbol': 'AAA', 'kind': 'price_above', 'value': 999}).status_code == 422)
check('signed out blocked', TestClient(app).get('/api/alerts').status_code == 401)
# Other new bits: guide settings and provider status
check('guide settings accepted', c.patch('/api/progress/settings', json={'guide': 'dismissed', 'guide_chart': 'done', 'guide_watch': 'done'}).status_code in (200, 204))
check('bad guide value rejected', c.patch('/api/progress/settings', json={'guide': 'nope'}).status_code == 422)
p = c.get('/api/market/providers').json()
check('providers include status field', all('status' in x for x in p['providers']) and 'checked_at' in p)
r = c.post('/api/auth/delete-account', json={'password': 'alert password 1'})
check('account delete with alerts', r.status_code in (200, 204), r.text)
finish()
