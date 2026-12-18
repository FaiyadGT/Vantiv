"""The coach: post-mortems, cool-down prompts, corrections and recommendations, against a running server."""
import sqlite3, time
from datetime import datetime, timedelta, timezone
import httpx
from common import BASE, DB, check, finish

c = httpx.Client(base_url=BASE, timeout=60)
email = f'coach-{int(time.time())}@example.com'
r = c.post('/api/auth/register', json={'email': email, 'password': 'coach password 1', 'display_name': 'Coach Test'})
check('register', r.status_code == 201, r.status_code)
c.get('/api/paper')  # creates the $100k account
uid = c.get('/api/auth/me').json()['id']

db = sqlite3.connect(DB)
now = datetime.now(timezone.utc).replace(tzinfo=None)
def t(minutes_ago): return (now - timedelta(minutes=minutes_ago)).strftime('%Y-%m-%d %H:%M:%S')
def add(side, sym, qty, price, mins, pnl=None, avg=None, **plan):
    cols = dict(user_id=uid, symbol=sym, side=side, qty=qty, order_type=plan.pop('order_type', 'market'), limit_price=plan.pop('limit_price', None),
                status='filled', status_note='', fill_price=price, price_source='yahoo', realized_pnl=pnl, avg_cost=avg,
                created_at=t(mins), filled_at=t(mins), account_epoch=0, setup=plan.get('setup', ''), thesis=plan.get('thesis', ''),
                stop_price=plan.get('stop'), target_price=plan.get('target'), confidence=None, review='', mistakes='[]', grade=None)
    db.execute(f'insert into paper_orders ({",".join(cols)}) values ({",".join("?" * len(cols))})', list(cols.values()))
# 1) Planned trade that hit its target: good habits.
add('buy', 'MSFT', 20, 400, 600, setup='breakout', thesis='Range breakout on volume', stop=390, target=420)
add('sell', 'MSFT', 20, 421, 500, pnl=420, avg=400)
# 2) Second winner so relative checks run.
add('buy', 'AAPL', 10, 300, 480, setup='pullback', thesis='Pullback to 20-day', stop=294, target=312)
add('sell', 'AAPL', 10, 312, 470, pnl=120, avg=300)
# 3) Oversized, ignored stop, big loss: 300 x $200 = $60k (60% of account), stop 190, sold at 180.
add('buy', 'TSLA', 300, 200, 300, setup='news', thesis='Headline', stop=190)
add('sell', 'TSLA', 300, 180, 120, pnl=-6000, avg=200)
# 4) Revenge trade 5 min later, no plan, bigger, then a loss.
add('buy', 'NVDA', 400, 150, 115)
add('sell', 'NVDA', 400, 148, 10, pnl=-800, avg=150)
db.commit()

coach = c.get('/api/coach').json()
trades = {x['symbol']: x for x in coach['trades']}
codes = lambda s: {f['code'] for f in trades[s]['flags']}
check('four closed trades reviewed', len(coach['trades']) == 4, len(coach['trades']))
check('newest first', coach['trades'][0]['symbol'] == 'NVDA', coach['trades'][0]['symbol'])
check('MSFT clean, hit target, 2.1R', not codes('MSFT') and trades['MSFT']['r_multiple'] == 2.1 and any('target' in p for p in trades['MSFT']['positives']), (codes('MSFT'), trades['MSFT']['r_multiple'], trades['MSFT']['positives']))
check('TSLA oversized + ignored stop + big loss', {'oversized', 'ignored-stop', 'big-loss'} <= codes('TSLA'), codes('TSLA'))
check('TSLA position share ~60%', abs(trades['TSLA']['position_pct'] - 59.3) < 2, trades['TSLA']['position_pct'])
check('NVDA revenge trade, no plan, no stop', {'revenge-trade', 'no-plan', 'no-stop'} <= codes('NVDA'), codes('NVDA'))
rev = next(f for f in trades['NVDA']['flags'] if f['code'] == 'revenge-trade')
check('revenge detail mentions TSLA loss', 'TSLA' in rev['detail'] and '5 min' in rev['detail'], rev['detail'])
check('NVDA flagged as held loser (loss > 2x avg win)', 'held-loser' in codes('NVDA'), codes('NVDA'))
recs = [r['lesson_id'] for r in coach['recommendations']]
check('last trade drives first recommendations', set(recs[:2]) == {'position-sizing', 'trading-plan'}, recs)
check('position sizing recommended', 'position-sizing' in recs and 'stop-orders' in recs, recs)
pats = {p['code']: p for p in coach['patterns']}
check('patterns carry cost', pats['oversized']['cost'] == -6800 and pats['revenge-trade']['cost'] == -800, {k: v['cost'] for k, v in pats.items()})
check('no AI fields', 'ai_available' not in coach and all('ai_review' not in t for t in coach['trades']))
# Explainable flags: every flag carries its rule and the details that triggered it.
check('every flag has rule and evidence', all(f.get('rule') and f.get('evidence') for t_ in coach['trades'] for f in t_['flags']),
      [(t_['symbol'], f['code']) for t_ in coach['trades'] for f in t_['flags'] if not (f.get('rule') and f.get('evidence'))])
ov = next(f for f in trades['TSLA']['flags'] if f['code'] == 'oversized')
ev = {e['label']: e['value'] for e in ov['evidence']}
check('oversized evidence shows stop, risk and limit', ev.get('Planned stop') == '$190.00' and ev.get('Planned risk') == '$3,000.00' and 'Limit' in ev, ev)
ig = {e['label']: e['value'] for e in next(f for f in trades['TSLA']['flags'] if f['code'] == 'ignored-stop')['evidence']}
check('ignored-stop evidence', ig.get('Sold at') == '$180.00' and ig.get('Below the stop by') == '5.3%', ig)
check('correction reasons listed', 'had-plan' in coach['correction_reasons'])
# Corrections: mark the NVDA no-plan flag as wrong.
nv = trades['NVDA']['order_id']
r = c.post('/api/coach/corrections', json={'order_id': nv, 'code': 'no-plan', 'reason': 'had-plan', 'note': 'Planned it on paper'})
check('correction saved', r.status_code == 201, r.text)
check('unknown code rejected', c.post('/api/coach/corrections', json={'order_id': nv, 'code': 'nope'}).status_code == 422)
check('other order rejected', c.post('/api/coach/corrections', json={'order_id': 999999, 'code': 'no-plan'}).status_code == 404)
after = c.get('/api/coach').json()
nvt = next(x for x in after['trades'] if x['order_id'] == nv)
check('corrected flag moved out', 'no-plan' not in {f['code'] for f in nvt['flags']} and nvt['corrected'][0]['code'] == 'no-plan'
      and nvt['corrected'][0]['correction']['note'] == 'Planned it on paper', nvt.get('corrected'))
before_pats = {p['code']: p['count'] for p in coach['patterns']}
after_pats = {p['code']: p['count'] for p in after['patterns']}
check('pattern count drops', after_pats.get('no-plan', 0) == before_pats.get('no-plan', 0) - 1, (before_pats.get('no-plan'), after_pats.get('no-plan')))
check('undo correction', c.delete(f'/api/coach/corrections/{nv}/no-plan').status_code == 204)
check('undo twice 404', c.delete(f'/api/coach/corrections/{nv}/no-plan').status_code == 404)
check('flag back after undo', 'no-plan' in {f['code'] for f in next(x for x in c.get('/api/coach').json()['trades'] if x['order_id'] == nv)['flags']})
r = c.post(f'/api/coach/reviews/{trades["TSLA"]["order_id"]}')
check('written review endpoint removed', r.status_code in (404, 405), r.text)

# Nudges: a fresh loss 2 min ago, several recent orders, oversized buy without stop.
add('buy', 'AMD', 10, 100, 9); add('sell', 'AMD', 10, 95, 2, pnl=-50, avg=100)
db.execute("update paper_orders set created_at=? where user_id=? and symbol in ('AMD','NVDA')", (t(3), uid)); db.commit()
r = c.post('/api/coach/check', json={'symbol': 'AAPL', 'side': 'buy', 'qty': 200, 'order_type': 'market'})
n = {x['code'] for x in r.json()['nudges']}
check('check returns nudges', r.status_code == 200, r.text[:200])
check('revenge nudge after fresh loss', 'revenge-trade' in n, n)
check('names the most recent loss (AMD)', 'AMD' in next(x['message'] for x in r.json()['nudges'] if x['code'] == 'revenge-trade'))
check('rapid-fire nudge', 'rapid-fire' in n, n)
check('oversized nudge (200 AAPL ≈ $66k)', 'oversized' in n, n)
check('no-stop nudge', 'no-stop' in n, n)
check('cooldown is the longest', r.json()['cooldown'] == 30, r.json()['cooldown'])
r = c.post('/api/coach/check', json={'symbol': 'AAPL', 'side': 'buy', 'qty': 10, 'order_type': 'market', 'stop_price': 300})
oversized = [x for x in r.json()['nudges'] if x['code'] == 'oversized']
check('small sized order with stop not oversized', not oversized, oversized)
r = c.post('/api/coach/check', json={'symbol': 'AAPL', 'side': 'sell', 'qty': 1})
check('sells get no revenge nudge', 'revenge-trade' not in {x['code'] for x in r.json()['nudges']}, r.json())
check('event recorded', c.post('/api/coach/events', json={'codes': ['revenge-trade'], 'symbol': 'AAPL', 'action': 'cancelled'}).status_code == 204)
check('nudge stats', c.get('/api/coach').json()['nudges'] == {'shown': 1, 'reconsidered': 1})

# Stop order placed separately counts as a stop.
other = httpx.Client(base_url=BASE, timeout=60)
other.post('/api/auth/register', json={'email': 'x' + email, 'password': 'coach password 1', 'display_name': 'X'})
check('other user sees nothing', other.get('/api/coach').json()['trades'] == [])
check('other user sees no trades of mine', all(t['order_id'] != trades['TSLA']['order_id'] for t in other.get('/api/coach').json()['trades']))
check('delete account', c.post('/api/auth/delete-account', json={'password': 'coach password 1'}).status_code == 204)
finish()
