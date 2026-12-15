"""Practice challenges: a starting portfolio, a goal, and a review of the choices made.

Starting one backs up the paper account, then resets it for the challenge (seeding positions at live prices
where the scenario needs them). Progress is checked from the orders placed since, and finishing returns a
review: each goal with whether it was met and why, and every trade with the details that matter for it.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.models import ChallengeRun, PaperOrder, User
from backend.paper import account_for, cents, prices, snapshot

router = APIRouter(prefix='/api/challenges', tags=['practice challenges'])

SEED_NOTE = 'Challenge starting position'
BROAD_FUNDS = {'SPY', 'VOO', 'IVV', 'VTI', 'ITOT', 'SCHB', 'SCHX', 'VT', 'VXUS', 'VEA', 'IEFA', 'VWO', 'IEMG', 'BND', 'AGG', 'SCHD', 'VIG', 'RSP'}

CHALLENGES = {
    'diversify': {
        'title': 'Fix a concentrated portfolio',
        'level': 'Beginner',
        'summary': 'You inherit $100,000 with most of it in two tech stocks. Spread the risk without selling everything.',
        'brief': 'About 60% of the account is in NVDA and 25% in AAPL, so one bad week for chips could take a big bite. '
                 'Trim the big positions and build a spread of holdings. Write a reason for each trade.',
        'starting_cash': 100_000.0,
        'seed': [('NVDA', 0.60), ('AAPL', 0.25)],
        'lessons': ['diversification', 'position-sizing'],
    },
    'one-percent': {
        'title': 'Risk 1% per trade',
        'level': 'Intermediate',
        'summary': 'With $25,000, open three positions where hitting the stop would lose no more than 1% of the account.',
        'brief': 'Before each buy, decide where you’d be wrong and set a stop there. Then size the position so that '
                 '(entry − stop) × shares is $250 or less. The order ticket shows the risk as you type.',
        'starting_cash': 25_000.0,
        'seed': [],
        'lessons': ['position-sizing', 'stop-orders'],
    },
    'etf-core': {
        'title': 'Build a long-term core',
        'level': 'Beginner',
        'summary': 'Put $100,000 to work for the long run, with most of it in broad, low-cost index funds.',
        'brief': 'Aim for at least 70% in broad index funds (for example VTI, VOO, VXUS or BND), no more than 15% in single '
                 'stocks, and less than 10% left in cash. Use at least three funds so you’re spread across markets.',
        'starting_cash': 100_000.0,
        'seed': [],
        'lessons': ['etf-basics', 'diversification'],
    },
    'plan-first': {
        'title': 'Plan every trade',
        'level': 'Intermediate',
        'summary': 'Make three trades, each with a setup, a written reason, a stop and a target at least 2× the risk.',
        'brief': 'Fill in the plan on the order ticket before you buy: pick a setup, write why, and set a stop and a target '
                 'where the possible gain is at least twice the possible loss (2R).',
        'starting_cash': 25_000.0,
        'seed': [],
        'lessons': ['trading-plan', 'position-sizing'],
    },
}


def utc(dt: datetime | None) -> datetime | None:
    return None if dt is None else dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def money(v: float) -> str:
    return f'${v:,.0f}' if abs(v) >= 1000 else f'${v:,.2f}'


async def active_run(user: User, db: AsyncSession) -> ChallengeRun | None:
    return await db.scalar(select(ChallengeRun).where(ChallengeRun.user_id == user.id, ChallengeRun.status == 'active')
                           .order_by(ChallengeRun.id.desc()).limit(1))


def trade_notes(o: PaperOrder, equity: float) -> dict:
    """What matters about one order for the review."""
    risk = (o.fill_price - o.stop_price) * o.qty if o.side == 'buy' and o.stop_price and o.fill_price and o.stop_price < o.fill_price else None
    rr = ((o.target_price - o.fill_price) / (o.fill_price - o.stop_price)
          if risk and o.target_price and o.target_price > o.fill_price else None)
    return {'id': o.id, 'symbol': o.symbol, 'side': o.side, 'qty': o.qty, 'price': o.fill_price, 'value': cents(o.qty * (o.fill_price or 0)),
            'setup': o.setup, 'thesis': o.thesis, 'stop': o.stop_price, 'target': o.target_price,
            'risk': None if risk is None else cents(risk), 'risk_pct': None if risk is None else round(risk / equity * 100, 2),
            'rr': None if rr is None else round(rr, 2), 'filled_at': o.filled_at}


async def evaluate(run: ChallengeRun, user: User, db: AsyncSession) -> dict:
    spec = CHALLENGES[run.challenge_id]
    state = await snapshot(user, db)
    acct = state['account']
    equity = max(acct['equity'], 1.0)
    orders = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.account_epoch == run.epoch,
                                                           PaperOrder.status == 'filled').order_by(PaperOrder.filled_at, PaperOrder.id)))
    mine = [o for o in orders if o.status_note != SEED_NOTE]
    buys = [o for o in mine if o.side == 'buy']
    weights = {p['symbol']: p['market_value'] / equity for p in state['positions']}
    cash_pct = acct['cash'] / equity
    checks: list[dict] = []

    def check(label: str, done: bool, detail: str):
        checks.append({'label': label, 'done': bool(done), 'detail': detail})

    if run.challenge_id == 'diversify':
        top = max(weights.items(), key=lambda kv: kv[1], default=('', 0.0))
        check('No position over 20% of the account', top[1] <= 0.20 + 1e-9,
              f'Largest is {top[0]} at {top[1] * 100:.0f}%.' if top[0] else 'No positions.')
        held = [s for s, w in weights.items() if w >= 0.03]
        check('At least 6 holdings of 3% or more', len(held) >= 6, f'{len(held)} so far: {", ".join(sorted(held)) or "none"}.')
        check('Kept most of the money invested (cash under 25%)', cash_pct < 0.25, f'Cash is {cash_pct * 100:.0f}% of the account.')
        unexplained = [o for o in mine if not o.thesis.strip()]
        check('Wrote a reason for every trade', bool(mine) and not unexplained,
              'No trades yet.' if not mine else f'{len(unexplained)} of {len(mine)} trades have no written reason.' if unexplained else f'All {len(mine)} trades explained.')
    elif run.challenge_id == 'one-percent':
        limit = run_cash(run) * 0.01
        within = [o for o in buys if o.stop_price and o.fill_price and o.stop_price < o.fill_price and (o.fill_price - o.stop_price) * o.qty <= limit + 0.01]
        check('Three buys placed', len(buys) >= 3, f'{len(buys)} of 3.')
        no_stop = [o.symbol for o in buys if not o.stop_price]
        check('Every buy had a stop', bool(buys) and not no_stop, f'Missing a stop: {", ".join(no_stop)}.' if no_stop else 'All stops set.' if buys else 'No buys yet.')
        check(f'Every buy risked {money(limit)} (1%) or less', len(buys) >= 1 and len(within) == len(buys),
              f'{len(within)} of {len(buys)} buys within 1%.' if buys else 'No buys yet.')
    elif run.challenge_id == 'etf-core':
        funds = {s: w for s, w in weights.items() if s in BROAD_FUNDS}
        stocks = sum(w for s, w in weights.items() if s not in BROAD_FUNDS)
        check('At least 70% in broad index funds', sum(funds.values()) >= 0.70, f'{sum(funds.values()) * 100:.0f}% in {", ".join(sorted(funds)) or "none"}.')
        check('At least three different funds', len(funds) >= 3, f'{len(funds)} funds.')
        check('No more than 15% in single stocks or narrow funds', stocks <= 0.15 + 1e-9, f'{stocks * 100:.0f}% outside the broad funds.')
        check('Less than 10% left in cash', cash_pct < 0.10, f'Cash is {cash_pct * 100:.0f}%.')
    elif run.challenge_id == 'plan-first':
        planned = [o for o in buys if o.setup and o.thesis.strip() and o.stop_price and o.target_price]
        good = [o for o in planned if (n := trade_notes(o, equity))['rr'] is not None and n['rr'] >= 2 - 1e-9]
        check('Three buys placed', len(buys) >= 3, f'{len(buys)} of 3.')
        check('Each buy had a setup, reason, stop and target', bool(buys) and len(planned) == len(buys),
              f'{len(planned)} of {len(buys)} fully planned.' if buys else 'No buys yet.')
        check('Each target at least 2× the risk', bool(buys) and len(good) == len(buys),
              f'{len(good)} of {len(buys)} at 2R or better.' if buys else 'No buys yet.')
    done = sum(c['done'] for c in checks)
    return {'checks': checks, 'done': done, 'total': len(checks), 'complete': done == len(checks),
            'trades': [trade_notes(o, equity) for o in mine], 'equity': acct['equity'], 'cash_pct': round(cash_pct * 100, 1),
            'weights': {s: round(w * 100, 1) for s, w in sorted(weights.items(), key=lambda kv: -kv[1])}}


def run_cash(run: ChallengeRun) -> float:
    return CHALLENGES[run.challenge_id]['starting_cash']


def run_out(run: ChallengeRun) -> dict:
    spec = CHALLENGES[run.challenge_id]
    return {'id': run.id, 'challenge_id': run.challenge_id, 'title': spec['title'], 'status': run.status, 'started_at': run.started_at,
            'ended_at': run.ended_at, 'backup_id': run.backup_id}


@router.get('')
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    run = await active_run(user, db)
    account = await account_for(user, db)
    if run is not None and run.epoch != account.resets:
        # The account was reset or restored since, so this run can't continue.
        run.status, run.ended_at = 'abandoned', datetime.now(timezone.utc)
        await db.commit()
        run = None
    past = list(await db.scalars(select(ChallengeRun).where(ChallengeRun.user_id == user.id, ChallengeRun.status == 'finished')
                                 .order_by(ChallengeRun.id.desc()).limit(20)))
    return {
        'challenges': [{'id': k, **{f: v[f] for f in ('title', 'level', 'summary', 'brief', 'starting_cash', 'lessons')},
                        'best': max((r.result or {}).get('done', 0) for r in past if r.challenge_id == k) if any(r.challenge_id == k for r in past) else None,
                        'completed': any((r.result or {}).get('complete') for r in past if r.challenge_id == k)} for k, v in CHALLENGES.items()],
        'active': None if run is None else {**run_out(run), **CHALLENGES[run.challenge_id], 'seed': None, 'progress': await evaluate(run, user, db)},
        'history': [{**run_out(r), 'done': (r.result or {}).get('done'), 'total': (r.result or {}).get('total')} for r in past],
    }


class StartIn(BaseModel):
    challenge_id: str


@router.post('/start')
async def start(payload: StartIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    from backend.data import save_backup
    spec = CHALLENGES.get(payload.challenge_id)
    if spec is None:
        raise HTTPException(404, 'Unknown challenge.')
    if await active_run(user, db) is not None and (await active_run(user, db)).epoch == (await account_for(user, db)).resets:
        raise HTTPException(409, 'Finish or leave the challenge you’re in first.')
    quotes = {}
    if spec['seed']:
        quotes, errors = await prices([s for s, _ in spec['seed']])
        missing = [s for s, _ in spec['seed'] if s not in quotes]
        if missing:
            raise HTTPException(422, f'Can’t get live prices for {", ".join(missing)} right now, so the challenge can’t be set up. Try again shortly.')
    account = await account_for(user, db)
    backup = await save_backup(user, db, 'before-challenge', f'Before the “{spec["title"]}” challenge')
    pending = await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'pending'))
    for order in pending:
        order.status, order.status_note = 'cancelled', 'Cancelled when a practice challenge started.'
    now = datetime.now(timezone.utc)
    account.resets += 1
    account.cash = account.starting_cash = spec['starting_cash']
    account.reset_at = now
    for symbol, share in spec['seed']:
        price = cents(quotes[symbol]['last'])
        qty = int(spec['starting_cash'] * share // price)
        if qty < 1:
            continue
        account.cash = cents(account.cash - qty * price)
        db.add(PaperOrder(user_id=user.id, symbol=symbol, side='buy', qty=qty, order_type='market', status='filled', status_note=SEED_NOTE,
                          fill_price=price, price_source=quotes[symbol]['source'], filled_at=now, account_epoch=account.resets,
                          thesis='Given to you at the start of the challenge.'))
    run = ChallengeRun(user_id=user.id, challenge_id=payload.challenge_id, epoch=account.resets, backup_id=backup.id if backup else None)
    db.add(run)
    await db.commit()
    return await overview(user, db)


@router.post('/finish')
async def finish(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """End the active challenge and return its review. The account stays as it is."""
    run = await active_run(user, db)
    if run is None:
        raise HTTPException(404, 'No challenge in progress.')
    result = await evaluate(run, user, db)
    run.status, run.result, run.ended_at = 'finished', jsonable(result), datetime.now(timezone.utc)
    await db.commit()
    return {'run': run_out(run), **CHALLENGES[run.challenge_id], 'seed': None, 'review': result}


@router.post('/abandon')
async def abandon(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    run = await active_run(user, db)
    if run is None:
        raise HTTPException(404, 'No challenge in progress.')
    run.status, run.ended_at = 'abandoned', datetime.now(timezone.utc)
    await db.commit()
    return {'run': run_out(run)}


@router.get('/runs/{run_id}')
async def past_review(run_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    run = await db.get(ChallengeRun, run_id)
    if run is None or run.user_id != user.id or run.result is None:
        raise HTTPException(404, 'Review not found.')
    return {'run': run_out(run), **CHALLENGES[run.challenge_id], 'seed': None, 'review': run.result}


def jsonable(value):
    if isinstance(value, dict):
        return {k: jsonable(v) for k, v in value.items()}
    if isinstance(value, list):
        return [jsonable(v) for v in value]
    if isinstance(value, datetime):
        return value.isoformat()
    return value
