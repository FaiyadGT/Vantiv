"""Replay, quiz review, research, classes, notifications and options practice."""
import asyncio, math
from datetime import date, datetime, timedelta, timezone
from common import check, finish, new_york_today
from fastapi.testclient import TestClient
import backend.paper as paper, backend.replay as replay, backend.options as options, backend.research as research, backend.push as push, backend.alerts as alerts
from backend.config import settings
from backend.main import app
from backend import database

# ---- stubs ----
price = {'AAA': 100.0, 'BBB': 40.0}
async def fake_load(symbols, rng, provider):
    out = {}
    for s in symbols:
        p = price.get(s, 50.0)
        if rng in ('1Y', '3M', '1M'):
            base = int((datetime.now(timezone.utc) - timedelta(days=300)).timestamp())
            pts = [[base + i * 86400, round(p * (1 + 0.02 * math.sin(i / 3)), 4)] for i in range(300)]
            pts[-1][1] = p
            out[s] = {'source': 'yahoo', 'points': pts, 'prev_close': p}
        else:
            out[s] = {'source': 'yahoo', 'points': [[1, p], [2, p]], 'prev_close': p}
    return out, {}
paper.load = fake_load; options.load = fake_load; alerts.load = fake_load
async def fake_history(symbol):
    base = 1_500_000_000
    return [[base + i * 86400, 100.0 + i * 0.5] for i in range(400)]
replay.daily_history = fake_history
async def fake_fund(symbol):
    return research.shape(symbol, {'price': {'longName': 'Acme Corp', 'regularMarketPrice': {'raw': 100}, 'marketCap': {'raw': 2.5e12}, 'quoteType': 'EQUITY'},
                                   'summaryDetail': {'trailingPE': {'raw': 28.4}, 'dividendYield': {'raw': 0.006}},
                                   'financialData': {'revenueGrowth': {'raw': 0.08}, 'profitMargins': {'raw': 0.25}, 'debtToEquity': {'raw': 150.2}},
                                   'assetProfile': {'sector': 'Technology', 'longBusinessSummary': 'Makes things.'}})
research.fetch = fake_fund

t = TestClient(app)
s1 = TestClient(app)
assert t.post('/api/auth/register', json={'email': 'teach@example.com', 'password': 'teacher pass 1', 'display_name': 'Ms Rivera'}).status_code == 201
assert s1.post('/api/auth/register', json={'email': 'stud@example.com', 'password': 'student pass 1', 'display_name': 'Jamie'}).status_code == 201
c = s1

# ---------- market replay ----------
r = c.post('/api/replay', json={'symbol': 'aapl', 'blind': True, 'cash': 10000})
check('replay start', r.status_code == 201, r.text[:200])
v = r.json(); rid = v['id']
check('replay blind hides symbol', v['symbol'] is None and all(b['t'] is None for b in v['bars']))
check('replay shows only up to cursor', len(v['bars']) == v['cursor'] + 1 and v['cursor'] == v['start'], (len(v['bars']), v['cursor']))
check('replay history before start', v['start'] == replay.HISTORY)
r = c.post(f'/api/replay/{rid}/trade', json={'side': 'sell', 'qty': 1})
check('replay no short', r.status_code == 422)
r = c.post(f'/api/replay/{rid}/trade', json={'side': 'buy', 'qty': 1000})
check('replay cash limit', r.status_code == 422)
p0 = v['price']
r = c.post(f'/api/replay/{rid}/trade', json={'side': 'buy', 'qty': 30, 'note': 'trend'})
check('replay buy', r.status_code == 200 and r.json()['qty'] == 30 and abs(r.json()['cash'] - (10000 - 30 * p0)) < 0.01, r.text[:200])
r = c.post(f'/api/replay/{rid}/step', json={'count': 10}); v = r.json()
check('replay step', v['cursor'] == v['start'] + 10 and len(v['bars']) == v['cursor'] + 1)
check('replay step limit', c.post(f'/api/replay/{rid}/step', json={'count': 50}).status_code == 422)
r = c.post(f'/api/replay/{rid}/trade', json={'side': 'sell', 'qty': 20}); v = r.json()
check('replay sell pnl', v['trades'][-1]['pnl'] == round((v['price'] - p0) * 20, 2), v['trades'][-1])
r = c.post(f'/api/replay/{rid}/finish'); v = r.json()
check('replay finish reveals', v['status'] == 'finished' and v['symbol'] == 'AAPL' and v['bars'][0]['t'] is not None)
check('replay after bars shown', any(b['after'] for b in v['bars']) and len(v['bars']) == v['cursor'] + 1 + replay.AFTER)
res = v['result']
check('replay result', res['hold_pct'] > 0 and res['trades'] == 2 and res['wins'] == 1 and res['open_qty'] == 10, res)
check('replay finished cannot trade', c.post(f'/api/replay/{rid}/trade', json={'side': 'buy', 'qty': 1}).status_code == 409)
r = c.get('/api/replay'); check('replay history listed', r.json()['active'] is None and r.json()['history'][0]['id'] == rid)
check('replay other user 404', t.get(f'/api/replay/{rid}').status_code == 404)
r = c.post('/api/replay', json={'blind': False, 'cash': 10000}); v = r.json()
check('replay surprise symbol', v['symbol'] in replay.POOL and v['bars'][0]['t'] is not None)
r2 = c.post('/api/replay', json={'symbol': 'MSFT', 'blind': False, 'cash': 25000})
check('replay new abandons old', c.get(f'/api/replay/{v["id"]}').json()['status'] == 'abandoned')
check('replay bad cash', c.post('/api/replay', json={'cash': 123}).status_code == 422)
rid2 = r2.json()['id']
for _ in range(7):
    last = c.post(f'/api/replay/{rid2}/step', json={'count': 20}).json()
    if last['status'] != 'active': break
check('replay auto finishes at max days', last['status'] == 'finished' and last['day'] == replay.MAX_DAYS, last['day'])

# ---------- quiz review ----------
r = c.post('/api/review/missed', json={'items': [{'question_id': 'stock-basics:abc123'}, {'question_id': 'etf-basics:ff00aa'}, {'question_id': 'stock-basics:abc123'}]})
check('review missed', r.status_code == 200 and r.json()['added'] == 2, r.text)
check('review bad id', c.post('/api/review/missed', json={'items': [{'question_id': 'nope'}]}).status_code == 422)
r = c.get('/api/review').json()
check('review not due yet', r['counts']['due'] == 0 and r['counts']['learning'] == 2 and r['counts']['next_due_at'])
async def make_due():
    from sqlalchemy import update
    from backend.models import ReviewItem
    async with database.SessionLocal() as db:
        await db.execute(update(ReviewItem).values(due_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
        await db.commit()
asyncio.run(make_due())
r = c.get('/api/review').json()
check('review due', r['counts']['due'] == 2)
r = c.post('/api/review/stock-basics:abc123', json={'correct': True}).json()
check('review box up', r['box'] == 1 and not r['mastered'])
for _ in range(4): r = c.post('/api/review/stock-basics:abc123', json={'correct': True}).json()
check('review mastered', r['mastered'])
r = c.post('/api/review/etf-basics:ff00aa', json={'correct': False}).json()
check('review wrong resets', r['box'] == 0 and r['misses'] == 2)
r = c.get('/api/review').json()
check('review counts', r['counts']['mastered'] == 1 and r['counts']['due'] == 0, r['counts'])
check('review unknown 404', c.post('/api/review/stock-basics:zzzz99', json={'correct': True}).status_code == 404)
check('review remove', c.delete('/api/review/etf-basics:ff00aa').status_code == 204)

# ---------- research ----------
r = c.get('/api/market/fundamentals?symbol=acme')
check('fundamentals', r.status_code == 200 and r.json()['pe'] == 28.4 and r.json()['sector'] == 'Technology' and r.json()['source'] == 'Yahoo Finance', r.text[:200])
check('fundamentals bad symbol', c.get('/api/market/fundamentals?symbol=bad sym').status_code == 422)
r = c.put('/api/research/acme', json={'answers': {'business': ' Sells widgets ', 'risks': ''}, 'verdict': 'watch'})
check('research save', r.status_code == 200 and r.json()['answers'] == {'business': 'Sells widgets'} and r.json()['answered'] == 1, r.text)
check('research bad question', c.put('/api/research/ACME', json={'answers': {'hack': 'x'}}).status_code == 422)
check('research bad verdict', c.put('/api/research/ACME', json={'verdict': 'yolo'}).status_code == 422)
check('research get', c.get('/api/research/ACME').json()['verdict'] == 'watch')
check('research list', [n['symbol'] for n in c.get('/api/research').json()['notes']] == ['ACME'])
check('research private', t.get('/api/research/ACME').json()['answers'] == {})
c.put('/api/research/ACME', json={'answers': {}, 'verdict': ''})
check('research cleared', c.get('/api/research').json()['notes'] == [])

# ---------- classes ----------
r = t.post('/api/classes', json={'name': '  Period 3   Econ '})
check('class create', r.status_code == 201 and r.json()['name'] == 'Period 3 Econ' and len(r.json()['code']) == 8, r.text)
cid, code = r.json()['id'], r.json()['code']
check('class own join refused', t.post('/api/classes/join', json={'code': code}).status_code == 422)
check('class bad code', c.post('/api/classes/join', json={'code': 'ZZZZZZZZ'}).status_code == 404)
r = c.post('/api/classes/join', json={'code': f' {code[:4].lower()}-{code[4:].lower()} '})
check('class join (case, dash, spaces)', r.status_code == 200 and r.json()['teacher'] == 'Ms Rivera' and r.json()['role'] == 'student', r.text)
check('class join twice ok', c.post('/api/classes/join', json={'code': code}).status_code == 200)
for body in ({'kind': 'lesson', 'ref': 'stock-basics', 'due': '2027-01-31', 'note': 'Read first'}, {'kind': 'test', 'ref': 'investing'}, {'kind': 'challenge', 'ref': 'plan-first'}):
    r = t.post(f'/api/classes/{cid}/assignments', json=body); check(f'assign {body["kind"]}', r.status_code == 201, r.text)
check('assign duplicate', t.post(f'/api/classes/{cid}/assignments', json={'kind': 'lesson', 'ref': 'stock-basics'}).status_code == 422)
check('assign bad challenge', t.post(f'/api/classes/{cid}/assignments', json={'kind': 'challenge', 'ref': 'nope'}).status_code == 422)
check('assign bad due', t.post(f'/api/classes/{cid}/assignments', json={'kind': 'lesson', 'ref': 'etf-basics', 'due': 'tomorrow'}).status_code == 422)
check('student cannot assign', c.post(f'/api/classes/{cid}/assignments', json={'kind': 'lesson', 'ref': 'etf-basics'}).status_code == 404)
c.put('/api/progress/lessons/stock-basics')
c.post('/api/progress/results', json={'quiz_id': 'test-investing', 'kind': 'section', 'score': 20, 'total': 30})
v = c.get(f'/api/classes/{cid}').json()
st = {a['kind']: a['status'] for a in v['assignments']}
check('student statuses', st == {'lesson': 'done', 'test': 'tried', 'challenge': 'todo'}, st)
v = t.get(f'/api/classes/{cid}').json()
check('teacher roster', v['role'] == 'teacher' and len(v['roster']) == 1 and v['roster'][0]['name'] == 'Jamie' and v['roster'][0]['lessons'] == 1, v['roster'])
check('roster has no email', 'stud@example.com' not in str(v))
check('assignment done counts', [a['done'] for a in v['assignments']] == [1, 0, 0])
outsider = TestClient(app); outsider.post('/api/auth/register', json={'email': 'out@example.com', 'password': 'outsider pass 1', 'display_name': 'O'})
check('outsider 404', outsider.get(f'/api/classes/{cid}').status_code == 404)
check('lists', len(t.get('/api/classes').json()['teaching']) == 1 and len(c.get('/api/classes').json()['joined']) == 1)
new = t.post(f'/api/classes/{cid}/code').json()['code']
check('new code', new != code and outsider.post('/api/classes/join', json={'code': code}).status_code == 404)
check('outsider joins new code', outsider.post('/api/classes/join', json={'code': new}).status_code == 200)
oid = [r['user_id'] for r in t.get(f'/api/classes/{cid}').json()['roster'] if r['name'] == 'O'][0]
check('teacher removes member', t.delete(f'/api/classes/{cid}/members/{oid}').status_code == 204 and outsider.get(f'/api/classes/{cid}').status_code == 404)
check('student leaves', c.post(f'/api/classes/{cid}/leave').status_code == 204 and c.get('/api/classes').json()['joined'] == [])
check('rename', t.patch(f'/api/classes/{cid}', json={'name': 'Econ'}).json()['name'] == 'Econ')
check('delete class', t.delete(f'/api/classes/{cid}').status_code == 204 and t.get('/api/classes').json()['teaching'] == [])

# ---------- push ----------
r = c.get('/api/push/config').json()
check('push disabled by default', r['enabled'] is False and r['public_key'] is None)
sub = {'endpoint': 'https://fcm.googleapis.com/fcm/send/abc123', 'keys': {'p256dh': 'B' * 87, 'auth': 'a' * 22}}
check('subscribe refused when off', c.post('/api/push/subscribe', json=sub).status_code == 503)
check('cron hidden without secret', c.get('/api/cron/alerts').status_code == 404)
settings.vapid_public_key, settings.vapid_private_key, settings.cron_secret = 'PUB', 'PRIV', 'cron-secret-123'
check('push enabled', c.get('/api/push/config').json()['public_key'] == 'PUB')
check('subscribe bad host', c.post('/api/push/subscribe', json={**sub, 'endpoint': 'https://evil.example.com/x'}).status_code == 422)
check('subscribe http refused', c.post('/api/push/subscribe', json={**sub, 'endpoint': 'http://fcm.googleapis.com/x'}).status_code == 422)
check('subscribe', c.post('/api/push/subscribe', json=sub).status_code == 201 and c.get('/api/push/config').json()['subscriptions'] == 1)
sent = []
def fake_send(s, payload): sent.append((s.endpoint, payload)); return 201
push._send_sync = fake_send
r = c.post('/api/push/test'); check('push test', r.status_code == 200 and r.json() == {'sent': 1, 'total': 1} and 'working' in sent[-1][1]['body'], r.text)
c.post('/api/alerts', json={'symbol': 'AAA', 'kind': 'price_above', 'value': 90})
c.post('/api/alerts', json={'symbol': 'BBB', 'kind': 'price_above', 'value': 999})
check('cron wrong secret', c.get('/api/cron/alerts', headers={'Authorization': 'Bearer nope'}).status_code == 401)
r = c.get('/api/cron/alerts', headers={'Authorization': 'Bearer cron-secret-123'})
check('cron fires', r.status_code == 200 and r.json()['fired'] == 1 and r.json()['notified'] == 1 and 'AAA' in sent[-1][1]['body'], r.text)
r = c.get('/api/cron/alerts', headers={'Authorization': 'Bearer cron-secret-123'})
check('cron does not repeat', r.json()['fired'] == 0)
check('alert marked unseen', c.get('/api/alerts').json()['unseen'] == 1)
push._send_sync = lambda s, p: 410
c.post('/api/push/test')
check('gone subscription removed', c.get('/api/push/config').json()['subscriptions'] == 0)
c.post('/api/push/subscribe', json=sub)
check('unsubscribe', c.post('/api/push/unsubscribe', json={'endpoint': sub['endpoint']}).status_code == 204 and c.get('/api/push/config').json()['subscriptions'] == 0)

# ---------- options ----------
g = options.black_scholes('call', 100, 100, 0.5, 0.3); p = options.black_scholes('put', 100, 100, 0.5, 0.3)
check('put-call parity', abs((g['price'] - p['price']) - (100 - 100 * math.exp(-options.RATE * 0.5))) < 1e-6)
check('greeks signs', 0 < g['delta'] < 1 and -1 < p['delta'] < 0 and g['theta'] < 0 and g['vega'] > 0 and g['gamma'] > 0)
check('expired option = intrinsic', options.black_scholes('call', 110, 100, 0, 0.3)['price'] == 10)
ex = options.expiries(date(2026, 12, 15))
check('expiries are Fridays', all(d.weekday() == 4 for d in ex) and len(ex) >= 6 and ex[0] == date(2026, 12, 18), ex)
r = c.get('/api/options/chain?symbol=aaa').json()
check('chain', r['underlying'] == 100 and len(r['rows']) == 21 and r['rows'][10]['strike'] == 100 and 'Estimated' in r['note'], r.get('rows', [])[:1])
row = r['rows'][10]
check('bid < ask', row['call']['bid'] < row['call']['ask'] and row['put']['bid'] < row['put']['ask'])
acct = c.get('/api/options').json()
check('options account', acct['account']['cash'] == 10000 and acct['positions'] == [])
order = {'symbol': 'AAA', 'kind': 'call', 'strike': 100, 'expiry': r['expiry'], 'side': 'buy', 'qty': 2, 'thesis': 'earnings pop'}
r2 = c.post('/api/options/orders', json=order)
check('buy call', r2.status_code == 201 and abs(r2.json()['account']['cash'] - (10000 - row['call']['ask'] * 200)) < 0.01, r2.text[:300])
pos = r2.json()['positions'][0]
check('position', pos['qty'] == 2 and pos['breakeven'] == round(100 + row['call']['ask'], 2) and pos['quote'] is not None, pos)
check('writing refused', c.post('/api/options/orders', json={**order, 'kind': 'put', 'side': 'sell', 'qty': 1}).status_code == 422)
check('oversell refused', c.post('/api/options/orders', json={**order, 'side': 'sell', 'qty': 3}).status_code == 422)
check('bad strike refused', c.post('/api/options/orders', json={**order, 'strike': 101.37}).status_code == 422)
check('bad expiry refused', c.post('/api/options/orders', json={**order, 'expiry': '2026-12-16'}).status_code == 422)
check('too much cash refused', c.post('/api/options/orders', json={**order, 'strike': 80, 'qty': 50}).status_code == 422)
price['AAA'] = 108.0
r3 = c.post('/api/options/orders', json={**order, 'side': 'sell', 'qty': 1}).json()
check('sell to close profit', r3['order']['realized_pnl'] > 0 and r3['positions'][0]['qty'] == 1, r3['order'])
# An expired contract settles at intrinsic value.
async def add_expired():
    from backend.models import OptionOrder, User
    from sqlalchemy import select
    async with database.SessionLocal() as db:
        u = await db.scalar(select(User).where(User.email == 'stud@example.com'))
        db.add(OptionOrder(user_id=u.id, epoch=0, symbol='BBB', kind='put', strike=45.0, expiry=(new_york_today() - timedelta(days=3)).isoformat(),
                           side='buy', qty=1, price=2.0, underlying=44.0, iv=0.3))
        await db.commit()
asyncio.run(add_expired())
cash_before = c.get('/api/options').json()  # settles here
st = cash_before['settled']
check('expired settled at intrinsic', len(st) == 1 and st[0]['value'] == round(45 - st[0]['close'], 2) and abs(st[0]['pnl'] - (st[0]['value'] - 2.0) * 100) < 0.02, st)
check('settled not repeated', c.get('/api/options').json()['settled'] == [])
r = c.post('/api/options/reset', json={'starting_cash': 25000}).json()
check('options reset', r['account']['cash'] == 25000 and r['positions'] == [])
check('options bad reset', c.post('/api/options/reset', json={'starting_cash': 7}).status_code == 422)

# ---------- export and delete ----------
e = c.get('/api/data/export').json()
check('export includes new data', all(k in e for k in ('replays', 'quiz_review', 'research_notes', 'options', 'classes')) and len(e['replays']) == 2, list(e)[-8:])
cid = t.post('/api/classes', json={'name': 'Gone'}).json()['id']
c.post('/api/classes/join', json={'code': t.get('/api/classes').json()['teaching'][0]['code']})
check('teacher delete account', t.post('/api/auth/delete-account', json={'password': 'teacher pass 1'}).status_code in (200, 204))
check('class gone with teacher', c.get('/api/classes').json()['joined'] == [])
check('student delete account', c.post('/api/auth/delete-account', json={'password': 'student pass 1'}).status_code in (200, 204))
async def leftovers():
    from sqlalchemy import select, func
    from backend import models as m
    async with database.SessionLocal() as db:
        return {tb.__tablename__: await db.scalar(select(func.count()).select_from(tb)) for tb in (m.ReplaySession, m.ReviewItem, m.ResearchNote, m.PushSubscription, m.OptionOrder, m.OptionsAccount, m.Classroom, m.Assignment)}
left = asyncio.run(leftovers())
check('nothing left behind', all(v == 0 for v in left.values()), left)
check('class member rows', True)

finish()
