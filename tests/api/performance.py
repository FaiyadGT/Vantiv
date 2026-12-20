"""Account value against an index."""
from datetime import datetime, timedelta
from common import check, finish
from fastapi.testclient import TestClient
import backend.paper as paper, backend.performance as perf
from backend.main import app
from backend.database import SessionLocal
from backend.models import PaperAccount, PaperOrder
import asyncio

now = datetime.now(perf.ET).replace(hour=16, minute=0, second=0, microsecond=0)  # New York's date, so late evenings don't look like tomorrow
days = [now - timedelta(days=d) for d in range(9, -1, -1)]
# SPY rises 1/day from 100; AAA rises 2/day from 50.
async def fake_load(symbols, rng, provider):
    out = {}
    for s in symbols:
        if s == 'SPY': out[s] = {'source': 'yahoo', 'points': [[d.timestamp(), 100 + i] for i, d in enumerate(days)]}
        elif s == 'AAA': out[s] = {'source': 'yahoo', 'points': [[d.timestamp(), 50 + 2 * i] for i, d in enumerate(days)]}
    return out, {s: 'No data' for s in symbols if s not in out}
perf.load = fake_load
paper.load = fake_load

c = TestClient(app)
assert c.post('/api/auth/register', json={'email': 'perf@example.com', 'password': 'perf password 1', 'display_name': 'P'}).status_code == 201
r = c.get('/api/paper/performance').json()
check('new account not ready', r['ready'] is False, r)

async def seed():
    async with SessionLocal() as db:
        from sqlalchemy import select
        from backend.models import User
        uid = (await db.scalars(select(User.id).where(User.email == 'perf@example.com'))).one()
        acct = await db.get(PaperAccount, uid)
        acct.reset_at = days[0] - timedelta(hours=2)
        # buy 1000 AAA at day 2's close (54), sell 500 at day 6 (62)
        acct.cash = 100000 - 1000 * 54 + 500 * 62
        db.add(PaperOrder(user_id=uid, symbol='AAA', side='buy', qty=1000, order_type='market', status='filled', fill_price=54, filled_at=days[2], account_epoch=0))
        db.add(PaperOrder(user_id=uid, symbol='AAA', side='sell', qty=500, order_type='market', status='filled', fill_price=62, filled_at=days[6], account_epoch=0, realized_pnl=4000))
        await db.commit()
c.get('/api/paper')
asyncio.run(seed())
r = c.get('/api/paper/performance').json()
check('ready', r['ready'], r)
check('10 points', len(r['series']) == 10, len(r.get('series', [])))
check('starts at starting cash', r['series'][0]['account'] == 100000 and r['series'][0]['benchmark'] == 100000, r['series'][0])
# end: cash 77000 + 500*68 = 111000
check('final account', r['series'][-1]['account'] == 111000, r['series'][-1])
check('account return', r['account_return_pct'] == 11.0, r['account_return_pct'])
check('benchmark return', r['benchmark_return_pct'] == 9.0, r['benchmark_return_pct'])  # 100 -> 109
check('difference', r['difference_pct'] == 2.0, r['difference_pct'])
check('no drawdown', r['account_drawdown_pct'] == 0 and r['benchmark_drawdown_pct'] == 0)
check('other benchmark', c.get('/api/paper/performance?benchmark=QQQ').json()['ready'] is False)
check('bad benchmark falls back', c.get('/api/paper/performance?benchmark=XYZ').json()['benchmark'] == 'SPY')
check('signed out', TestClient(app).get('/api/paper/performance').status_code == 401)

# "Today" on the paper account: only what happened while the shares were held
from types import SimpleNamespace as Row
quote = {'last': 110.0, 'prev_close': 100.0, 'points': [[now.timestamp(), 101.0], [now.timestamp() + 60, 110.0]]}
buy = lambda qty, price, hours: Row(symbol='AAA', side='buy', qty=qty, fill_price=price, filled_at=now + timedelta(hours=hours))
check('held since before today: the whole day counts', paper.gain_today('AAA', 10, quote, [buy(10, 90, -48)]) == 100)
check('bought today: counts from the price paid', paper.gain_today('AAA', 10, quote, [buy(10, 108, 1)]) == 20)
check('just bought at the latest price: nothing yet', paper.gain_today('AAA', 10, quote, [buy(10, 110, 1)]) == 0)
check('some of each', paper.gain_today('AAA', 15, quote, [buy(10, 90, -48), buy(5, 108, 1)]) == 110)
check('older shares sold first', paper.gain_today('AAA', 5, quote, [buy(10, 90, -48), buy(5, 108, 1)]) == 10)
check('other symbols ignored', paper.gain_today('AAA', 1, quote, [Row(symbol='BBB', side='buy', qty=1, fill_price=1, filled_at=now + timedelta(hours=1))]) == 10)
finish()
