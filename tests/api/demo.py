"""The demo account: what it holds, what it can't do, who can reach it and how it's cleaned up."""
import asyncio
from datetime import datetime, timedelta, timezone
from common import check, finish
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
import tests.server as server  # answers as Yahoo, so the sample trades are priced by the app's normal route
import backend.demo as demo
from backend.auth import COOKIE_NAME
from backend.database import Base, SessionLocal
from backend.models import DEMO_DOMAIN, AuthSession, LoginEvent, User

app = server.app


def db_run(work):
    async def go():
        async with SessionLocal() as db:
            result = await work(db)
            await db.commit()
            return result
    return asyncio.run(go())


def count(table):
    return db_run(lambda db: db.scalar(select(func.count()).select_from(table)))


def leftovers(user_id):
    async def go(db):
        return {t.name: n for t in Base.metadata.sorted_tables if 'user_id' in t.c
                if (n := await db.scalar(select(func.count()).select_from(t).where(t.c.user_id == user_id)))}
    return db_run(go)


c = TestClient(app)
r = c.post('/api/auth/demo', json={})
me = r.json()
check('demo starts signed in', r.status_code == 201 and me['is_demo'] and not me['is_admin'] and c.get('/api/auth/me').json()['id'] == me['id'], r.text)
check('session cookie is private and lasts a day', 'httponly' in r.headers['set-cookie'].lower() and 'max-age=86400' in r.headers['set-cookie'].lower(), r.headers['set-cookie'])
check('starting again keeps the same demo', c.post('/api/auth/demo', json={}).json()['id'] == me['id'])

# What's in it
paper = c.get('/api/paper').json()
trades = c.get('/api/paper/journal').json()['trades']
sells = [t for t in trades if t['side'] == 'sell']
check('has open positions and cash', len(paper['positions']) >= 1 and 0 < paper['account']['cash'] < 100_000, paper['account'])
check('has winning and losing trades', any(t['realized_pnl'] > 0 for t in sells) and any(t['realized_pnl'] < 0 for t in sells), [(t['symbol'], t['realized_pnl']) for t in sells])
check('has reviewed trades and at least one left to review', any(t['grade'] for t in sells) and any(not t['grade'] for t in sells), [(t['symbol'], t['grade']) for t in sells])
cash = 100_000 + sum((1 if t['side'] == 'sell' else -1) * t['qty'] * t['fill_price'] for t in trades)
check('cash matches the trades', abs(cash - paper['account']['cash']) < 0.05, (cash, paper['account']['cash']))
check('realized profit matches the fills', all(abs(t['realized_pnl'] - t['qty'] * (t['fill_price'] - t['avg_cost'])) < 0.02 for t in sells))
now = datetime.now(timezone.utc)
times = [datetime.fromisoformat(t['filled_at']).replace(tzinfo=timezone.utc) for t in trades]
check('no trade is in the future', max(times) <= now, max(times))


def close_on(symbol, when):
    return round(server.price(symbol, when.astimezone(server.ET).replace(hour=16, minute=0, second=0).timestamp()), 2)


check('every fill is that day’s real close', all(abs(close_on(t['symbol'], when) - t['fill_price']) < 0.011 for t, when in zip(trades, times)), [(t['symbol'], t['fill_price']) for t in trades])
check('plans make sense: stop below the entry, target above', all(t['stop_price'] < t['fill_price'] < t['target_price'] for t in trades if t['side'] == 'buy' and t['target_price']))
coach = c.get('/api/coach').json()
check('the coach has something to say', any(t['flags'] for t in coach['trades']) and coach['recommendations'], coach.keys())
perf = c.get('/api/paper/performance').json()
check('the index comparison is ready', perf['ready'] and len(perf['series']) > 20, {k: v for k, v in perf.items() if k != 'series'})
check('watchlist, notes and alerts', len(c.get('/api/watchlist').json()) == 7 and 'MSFT' in c.get('/api/watchlist/notes').json()['notes'] and len(c.get('/api/alerts').json()['alerts']) == 2)
progress = c.get('/api/progress').json()
check('lessons and scores', len(progress['completed']) == 7 and progress['results']['test-investing']['best'] == 27)
check('no tour or setup guide in the way', progress['settings']['tour'] == 'skipped' and progress['settings']['guide'] == 'dismissed', progress['settings'])
check('company research started', c.get('/api/research/MSFT').json()['answers'].get('business'))
check('it can be traded like any account', c.post('/api/paper/orders', json={'symbol': 'AAPL', 'side': 'buy', 'qty': 1}).status_code == 200)

# What it can't do
for what, method, path, body in [
    ('create a class', 'post', '/api/classes', {'name': 'Demo class'}), ('join a class', 'post', '/api/classes/join', {'code': 'ABCDEFGH'}),
    ('share a public report', 'post', '/api/reports', {'kind': 'journal', 'start': '2026-01-01', 'end': '2026-12-31'}),
    ('turn on notifications', 'post', '/api/push/subscribe', {'endpoint': 'https://example.com/push', 'keys': {'p256dh': 'a' * 80, 'auth': 'b' * 20}}),
    ('set a password', 'post', '/api/auth/password', {'current_password': '!', 'new_password': 'a new password'}),
    ('delete by password', 'post', '/api/auth/delete-account', {'password': '!'}),
]:
    r = getattr(c, method)(path, json=body)
    check(f'can’t {what}', r.status_code == 403 and 'demo' in r.json()['detail'], (r.status_code, r.text[:200]))
check('can’t use the admin API', c.get('/api/admin/users').status_code == 403)
out = TestClient(app)
check('can’t be signed in to with a password', all(out.post('/api/auth/login', json={'email': me['email'], 'password': p}).status_code == 401 for p in ('!', '', 'demo')))
check('its email domain can’t be registered', out.post('/api/auth/register', json={'email': f'me@{DEMO_DOMAIN.upper()}', 'password': 'long enough 1'}).status_code == 422)
check('another site’s form can’t start one', out.post('/api/auth/demo', content='{}', headers={'Content-Type': 'text/plain'}).status_code == 422 and out.post('/api/auth/demo', data={'a': 'b'}).status_code == 422)

# Separate from each other and from real accounts
other = TestClient(app)
other.post('/api/auth/demo', json={})
other.delete('/api/watchlist/MSFT')
check('every visitor gets their own', other.get('/api/auth/me').json()['id'] != me['id'] and any(i['symbol'] == 'MSFT' for i in c.get('/api/watchlist').json()))
real = TestClient(app)
real.post('/api/auth/register', json={'email': 'owner@example.com', 'password': 'owner password 1'})
check('a signed-in person isn’t moved into a demo', real.post('/api/auth/demo', json={}).status_code == 409 and real.get('/api/auth/me').json()['email'] == 'owner@example.com')
db_run(lambda db: db.execute(update(User).where(User.email == 'owner@example.com').values(is_admin=True)))
stats, users = real.get('/api/admin/stats').json(), real.get('/api/admin/users').json()
check('admin totals leave demos out', stats['users'] == 1 and stats['signups_7d'] == 1 and stats['active_sessions'] == 1 and [u['email'] for u in users] == ['owner@example.com'], stats)
check('admins can see that demos were started', sum(e['kind'] == 'demo' for e in real.get('/api/admin/events').json()) == 2)

# Cleaning up
check('leaving deletes everything', c.post('/api/auth/logout').status_code == 204 and c.get('/api/auth/me').status_code == 401 and leftovers(me['id']) == {}, leftovers(me['id']))
old = other.get('/api/auth/me').json()['id']
db_run(lambda db: db.execute(update(User).where(User.id == old).values(created_at=now - timedelta(hours=25))))
db_run(lambda db: db.execute(update(User).where(User.email == 'owner@example.com').values(created_at=now - timedelta(days=400))))
third = TestClient(app)
third.post('/api/auth/demo', json={})
check('day-old demos go when the next one starts', other.get('/api/auth/me').status_code == 401 and leftovers(old) == {}, leftovers(old))
check('real accounts are never cleaned up', real.get('/api/auth/me').status_code == 200)
third_id = third.get('/api/auth/me').json()['id']
db_run(lambda db: db.execute(update(AuthSession).where(AuthSession.user_id == third_id).values(expires_at=now - timedelta(minutes=1))))
check('an expired session is signed out', third.get('/api/auth/me').status_code == 401)

# Limits, and no market data
before = count(User)
demo.PER_IP_HOURLY = 3
r = TestClient(app).post('/api/auth/demo', json={})
check('hourly limit per address', r.status_code == 429 and count(User) == before, r.text)
demo.PER_IP_HOURLY, demo.MAX_LIVE = 100, 1
check('limit on demos at once', TestClient(app).post('/api/auth/demo', json={}).status_code == 429)
demo.MAX_LIVE = 100


async def nothing(*_):
    raise RuntimeError('provider down')
demo.load = nothing
plain = TestClient(app)
r = plain.post('/api/auth/demo', json={})
check('still opens when prices are unavailable, without made-up trades', r.status_code == 201 and plain.get('/api/paper/journal').json()['trades'] == []
      and plain.get('/api/paper').json()['account']['equity'] == 100_000 and len(plain.get('/api/watchlist').json()) == 7, r.text)
check('no demo holds a real session token', db_run(lambda db: db.scalar(select(func.count(AuthSession.id)).where(AuthSession.token_hash == plain.cookies[COOKIE_NAME]))) == 0)
check('starts are kept for the limit after a demo is gone', db_run(lambda db: db.scalar(select(func.count(LoginEvent.id)).where(LoginEvent.kind == 'demo'))) == 4)
finish()
