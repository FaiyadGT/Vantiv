"""Behavioural coach for paper trading.

Three parts, all built on the user's own simulated trades:

* Post-mortems: every closed trade is checked against the plan written when it was opened
  (setup, stop, target) and against the account, flagging habits such as revenge trading,
  holding a loser past the stop or risking too much on one position. Each flag carries the rule
  it applies and the trade details that triggered it, and the user can mark a flag as wrong;
  corrected flags stay visible but are left out of patterns and recommendations.
* Nudges: before an order is placed, the ticket asks /check. Recent losses, rapid-fire orders,
  chasing a spike or an oversized position return a "cool-down" prompt the user has to wait out
  or confirm, and whether they went ahead is recorded.
* Adaptive curriculum: the patterns found map to lessons, ranked by how often each habit shows
  up and what it cost, so the Learn page can serve the right lesson right after the mistake.
"""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.models import CoachCorrection, CoachEvent, PaperOrder, User
from backend.paper import account_for, holdings, filled_orders, prices

router = APIRouter(prefix='/api/coach', tags=['coach'])

LABELS = {
    'no-plan': 'No written plan',
    'no-stop': 'No stop-loss planned',
    'ignored-stop': 'Held past the planned stop',
    'held-loser': 'Held a loser too long',
    'oversized': 'Risked too much on one position',
    'revenge-trade': 'Possible revenge trade',
    'exited-early': 'Exited well before the target',
    'overtraded': 'Overtrading',
    'big-loss': 'Large loss for the account size',
}
# The rule behind each flag, shown with the evidence so the user can see why it fired.
RULES = {
    'no-plan': 'Flagged when the buy that opened the trade has neither a setup nor a written reason.',
    'no-stop': 'Flagged when the opening buy had no stop price and no stop-loss order was placed while the position was open.',
    'ignored-stop': 'Flagged when a losing trade was sold by hand more than 1% below the planned stop.',
    'held-loser': 'Compared with your other trades: flagged when a loss is more than twice your average win, or the loser was held over three times as long as your typical winner (and over an hour).',
    'oversized': 'Flagged when the planned risk (entry minus stop, times shares) is over 2% of the account, or, without a stop, the position is over 25% of the account.',
    'revenge-trade': 'Flagged when a buy came within 30 minutes of a losing sale and was either more than 20% bigger than the losing position or had no written plan.',
    'exited-early': 'Flagged when a winning trade was sold less than halfway from the entry to the planned target.',
    'overtraded': 'Flagged when there were more than 10 fills on the day the trade was opened.',
    'big-loss': 'Flagged when the loss on the trade is more than 2% of the account value at the time.',
}
CORRECTION_REASONS = {
    'wrong-data': 'The trade details it used are wrong',
    'had-plan': 'I had a plan or stop that isn’t recorded here',
    'intended': 'It was deliberate and part of my plan',
    'not-applicable': 'The rule doesn’t fit this kind of trade',
    'other': 'Something else',
}

# What to study for each habit, in priority order.
LESSONS = {
    'oversized': ['position-sizing'],
    'big-loss': ['position-sizing', 'stop-orders'],
    'no-stop': ['stop-orders'],
    'ignored-stop': ['stop-orders', 'trading-plan'],
    'held-loser': ['stop-orders', 'behavioral-biases'],
    'revenge-trade': ['trading-plan', 'behavioral-biases'],
    'overtraded': ['trading-plan', 'trading-costs'],
    'no-plan': ['trading-plan'],
    'exited-early': ['position-sizing', 'trading-plan'],
    'chased-entry': ['trading-plan', 'chart-reading'],
    'fomo': ['trading-plan', 'behavioral-biases'],
}
LESSON_REASON = {
    'oversized': 'how to size a position from your stop so one trade can’t do serious damage',
    'big-loss': 'sizing positions and placing stops so a single loss stays small',
    'no-stop': 'where to put a stop-loss before you enter',
    'ignored-stop': 'why moving or ignoring a stop turns small losses into big ones',
    'held-loser': 'cutting losers at the planned exit instead of waiting to break even',
    'revenge-trade': 'cool-down rules that stop one loss turning into several',
    'overtraded': 'trading less and the hidden cost of high turnover',
    'no-plan': 'writing a plan before every trade',
    'exited-early': 'letting winners reach a target set from reward-to-risk',
    'chased-entry': 'waiting for a planned entry instead of chasing a move',
    'fomo': 'recognising fear of missing out before it costs you',
}
# What each recommended lesson will teach, so two lessons for the same habit read differently.
LESSON_ABOUT = {
    'position-sizing': 'how to size a position from your stop so one trade can’t do serious damage',
    'stop-orders': 'where to put a stop-loss before you enter, and why it stays put',
    'trading-plan': 'writing a plan, and cool-down rules that stop one loss turning into several',
    'behavioral-biases': 'the biases behind chasing, revenge trading and holding losers',
    'trading-costs': 'how frequent trading quietly multiplies costs',
    'chart-reading': 'planning entries at support and resistance instead of chasing',
}
POSITION_CAP = 0.25   # a single position above 25% of the account is flagged
RISK_CAP = 0.02       # planned or actual loss above 2% of the account is flagged
REVENGE_WINDOW = timedelta(minutes=30)


def aware(value: datetime | None) -> datetime | None:
    return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


def money(value: float) -> str:
    return f'{"-" if value < 0 else ""}${abs(value):,.2f}'


# ---------- Post-mortems ----------

def analyse(orders: list[PaperOrder], starting_cash: float) -> list[dict]:
    """Rebuild each account's trades in fill order and review every sell (a closed trade or part of one)."""
    by_epoch: dict[int, list[PaperOrder]] = defaultdict(list)
    # Protective stop orders placed separately still count as a planned stop.
    stops: dict[tuple[int, str], list[PaperOrder]] = defaultdict(list)
    for o in orders:
        if o.order_type == 'stop' and o.side == 'sell' and o.limit_price:
            stops[(o.account_epoch, o.symbol)].append(o)
    for o in orders:
        if o.status == 'filled' and o.fill_price is not None and o.filled_at is not None:
            by_epoch[o.account_epoch].append(o)
    out: list[dict] = []
    for epoch, fills in by_epoch.items():
        fills.sort(key=lambda o: (aware(o.filled_at), o.id))
        positions: dict[str, dict] = {}
        realized = 0.0
        last_loss: PaperOrder | None = None
        fills_per_day: dict[str, int] = defaultdict(int)
        for o in fills:
            fills_per_day[aware(o.filled_at).date().isoformat()] += 1
        for o in fills:
            when = aware(o.filled_at)
            if o.side == 'buy':
                pos = positions.setdefault(o.symbol, {'qty': 0, 'cost': 0.0, 'buys': [], 'opened_at': when})
                if pos['qty'] == 0:
                    pos.update(cost=0.0, buys=[], opened_at=when)
                pos['qty'] += o.qty
                pos['cost'] += o.qty * o.fill_price
                # Note what led into this buy, for the revenge-trade check.
                o._after_loss = last_loss if last_loss is not None and when - aware(last_loss.filled_at) <= REVENGE_WINDOW else None  # type: ignore[attr-defined]
                o._equity = starting_cash + realized  # type: ignore[attr-defined]
                pos['buys'].append(o)
                continue
            pos = positions.get(o.symbol)
            if not pos or pos['qty'] <= 0:
                continue
            pnl = o.realized_pnl or 0.0
            out.append(review_trade(o, pos, pnl, starting_cash + realized, fills_per_day, epoch, stops[(epoch, o.symbol)]))
            realized += pnl
            avg = pos['cost'] / pos['qty']
            pos['qty'] -= o.qty
            pos['cost'] = max(0.0, pos['cost'] - o.qty * avg) if pos['qty'] > 0 else 0.0
            last_loss = o if pnl < 0 else last_loss
    finish_relative_checks(out)
    out.sort(key=lambda t: t['closed_at'], reverse=True)
    return out


def review_trade(sell: PaperOrder, pos: dict, pnl: float, equity: float, fills_per_day: dict, epoch: int, stop_orders: list[PaperOrder]) -> dict:
    buys: list[PaperOrder] = pos['buys']
    entry = pos['cost'] / pos['qty']
    exit_price = sell.fill_price or 0.0
    planned = next((b for b in reversed(buys) if b.thesis or b.stop_price or b.setup), buys[-1] if buys else None)
    stop = planned.stop_price if planned else None
    target = planned.target_price if planned else None
    opened, closed = pos['opened_at'], aware(sell.filled_at)
    if not stop:
        placed = [s.limit_price for s in stop_orders if opened <= aware(s.created_at) <= closed]
        stop = placed[0] if placed else None
    equity = max(equity, 1.0)
    flags: list[dict] = []
    good: list[str] = []

    def flag(code: str, detail: str, severity: Literal['high', 'medium', 'low'] = 'medium', evidence: list[tuple[str, str]] | None = None):
        flags.append({'code': code, 'label': LABELS[code], 'detail': detail, 'severity': severity, 'rule': RULES[code],
                      'evidence': [{'label': k, 'value': v} for k, v in (evidence or [])]})

    seeded = bool(buys) and all(b.status_note == 'Challenge starting position' for b in buys)  # given by a practice challenge, not chosen
    if seeded:
        pass
    elif planned is None or not (planned.thesis or planned.setup):
        flag('no-plan', 'The entry had no setup or written reason, so there was nothing to judge the trade against.', 'low',
             [('Opening buy', f'#{buys[-1].id}' if buys else 'not found'), ('Setup', (planned.setup if planned else '') or 'none'),
              ('Written reason', 'yes' if planned and planned.thesis else 'none')])
    if not stop and not seeded:
        flag('no-stop', 'No stop was planned, so the exit was left to in-the-moment judgment.', 'medium',
             [('Stop price on the buy', 'none'), ('Stop-loss orders while open', 'none'), ('Held from', f'{opened:%b %d %H:%M} UTC' if opened else 'unknown')])
    elif stop and pnl < 0 and exit_price < stop * 0.99 and sell.order_type != 'stop':
        flag('ignored-stop', f'You planned to exit at {money(stop)} but sold at {money(exit_price)}, '
                             f'{(1 - exit_price / stop) * 100:.1f}% below the stop.', 'high',
             [('Planned stop', money(stop)), ('Sold at', money(exit_price)), ('Below the stop by', f'{(1 - exit_price / stop) * 100:.1f}%'),
              ('Exit order', sell.order_type), ('Allowed slippage', '1%')])
    elif stop and pnl < 0:
        good.append(f'Respected the stop: exited near the planned {money(stop)}.' if sell.order_type != 'stop'
                    else f'The stop-loss order closed the trade as planned at {money(exit_price)}.')

    position_value = entry * sell.qty if not buys else sum(b.qty * b.fill_price for b in buys)
    position_share = position_value / equity
    planned_risk = (entry - stop) * pos['qty'] if stop and stop < entry else None
    if planned_risk is not None and planned_risk / equity > RISK_CAP:
        flag('oversized', f'The plan risked {money(planned_risk)}, {planned_risk / equity * 100:.1f}% of the account. '
                          f'A common limit is 1–2%.', 'high',
             [('Average entry', money(entry)), ('Planned stop', money(stop)), ('Shares', f'{pos["qty"]:,}'),
              ('Planned risk', money(planned_risk)), ('Account value then', money(equity)), ('Limit', f'{RISK_CAP * 100:.0f}% = {money(equity * RISK_CAP)}')])
    elif position_share > POSITION_CAP:
        flag('oversized', f'This position was {position_share * 100:.0f}% of the account '
                          f'({money(position_value)} of about {money(equity)}).', 'high' if position_share > 0.5 else 'medium',
             [('Position cost', money(position_value)), ('Account value then', money(equity)), ('Share of account', f'{position_share * 100:.0f}%'),
              ('Limit', f'{POSITION_CAP * 100:.0f}%'), ('Stop', money(stop) if stop else 'none, so risk is judged by size')])
    if pnl < 0 and -pnl / equity > RISK_CAP:
        flag('big-loss', f'This trade lost {money(-pnl)}, {-pnl / equity * 100:.1f}% of the account.', 'high',
             [('Loss', money(-pnl)), ('Account value then', money(equity)), ('Share of account', f'{-pnl / equity * 100:.1f}%'),
              ('Limit', f'{RISK_CAP * 100:.0f}% = {money(equity * RISK_CAP)}')])
    elif pnl < 0:
        good.append(f'Kept the loss small: {-pnl / equity * 100:.2f}% of the account.')

    revenge = next((b for b in buys if getattr(b, '_after_loss', None) is not None), None)
    if revenge is not None:
        prior: PaperOrder = revenge._after_loss  # type: ignore[attr-defined]
        minutes = max(1, round((aware(revenge.filled_at) - aware(prior.filled_at)).total_seconds() / 60))
        bigger = revenge.qty * revenge.fill_price > prior.qty * (prior.fill_price or 0) * 1.2
        unplanned = not (revenge.thesis or revenge.stop_price)
        if bigger or unplanned:
            flag('revenge-trade', f'Bought {minutes} min after a {money(prior.realized_pnl or 0)} loss on {prior.symbol}'
                                  f'{", with a bigger position" if bigger else ""}{", without a written plan" if unplanned else ""}.', 'high',
                 [('Losing sale', f'{prior.symbol} {money(prior.realized_pnl or 0)} at {aware(prior.filled_at):%H:%M} UTC'),
                  ('This buy', f'{revenge.qty:,} {revenge.symbol} at {aware(revenge.filled_at):%H:%M} UTC'), ('Gap', f'{minutes} min (window 30 min)'),
                  ('Size vs the loser', f'{money(revenge.qty * revenge.fill_price)} vs {money(prior.qty * (prior.fill_price or 0))}'),
                  ('Written plan', 'yes' if not unplanned else 'none')])

    if pnl > 0 and target and target > entry and exit_price < entry + (target - entry) * 0.5:
        flag('exited-early', f'You sold at {money(exit_price)}, less than halfway to your {money(target)} target.', 'low',
             [('Average entry', money(entry)), ('Target', money(target)), ('Halfway point', money(entry + (target - entry) * 0.5)), ('Sold at', money(exit_price))])
    if target and exit_price >= target:
        good.append(f'Reached the planned target of {money(target)}.')
    day = opened.date().isoformat() if opened else ''
    if fills_per_day.get(day, 0) > 10:
        flag('overtraded', f'{fills_per_day[day]} fills on the day this trade opened.', 'low',
             [('Day', day), ('Fills that day', str(fills_per_day[day])), ('Limit', '10')])

    r_multiple = (exit_price - entry) / (entry - stop) if stop and stop < entry else None
    if r_multiple is not None and r_multiple >= 2:
        good.append(f'Made {r_multiple:.1f}R: more than twice the planned risk.')
    if planned and planned.thesis and stop and target:
        good.append('Wrote a full plan: reason, stop and target.')

    mistakes = sorted({m for o in [sell, *buys] for m in (o.mistakes or [])})
    return {
        'order_id': sell.id, 'symbol': sell.symbol, 'qty': sell.qty, 'entry': round(entry, 4), 'exit': exit_price,
        'pnl': round(pnl, 2), 'pnl_pct_account': round(pnl / equity * 100, 3), 'r_multiple': None if r_multiple is None else round(r_multiple, 2),
        'opened_at': opened, 'closed_at': closed, 'held_seconds': int((closed - opened).total_seconds()) if opened and closed else None,
        'position_pct': round(position_share * 100, 1), 'equity': round(equity, 2), 'epoch': epoch,
        'plan': {'setup': planned.setup if planned else '', 'thesis': planned.thesis if planned else '', 'stop': stop, 'target': target,
                 'confidence': planned.confidence if planned else None, 'exit_reason': sell.thesis, 'exit_type': sell.order_type},
        'self_review': {'review': sell.review, 'mistakes': mistakes, 'grade': sell.grade},
        'flags': flags, 'positives': good,
    }


def hours(seconds: float) -> str:
    if seconds < 3600:
        return f'{max(1, round(seconds / 60))} min'
    if seconds < 86400 * 2:
        return f'{seconds / 3600:.1f} h'
    return f'{seconds / 86400:.1f} days'


def finish_relative_checks(trades: list[dict]) -> None:
    """Checks that compare a trade with the user's other trades."""
    wins = [t for t in trades if t['pnl'] > 0]
    if len(wins) < 2:
        return
    avg_win = sum(t['pnl'] for t in wins) / len(wins)
    win_hold = sorted(t['held_seconds'] or 0 for t in wins)[len(wins) // 2]
    for t in trades:
        if t['pnl'] >= 0 or any(f['code'] in ('ignored-stop', 'big-loss') for f in t['flags']):
            continue
        held = t['held_seconds'] or 0
        if -t['pnl'] > 2 * avg_win or (win_hold > 0 and held > 3 * win_hold and held > 3600):
            reason = (f'This loss ({money(-t["pnl"])}) is more than twice your average win ({money(avg_win)}).'
                      if -t['pnl'] > 2 * avg_win else 'You held this loser more than three times as long as your typical winner.')
            evidence = [('This loss', money(-t['pnl'])), ('Average win', f'{money(avg_win)} over {len(wins)} winners'),
                        ('Held', hours(held)), ('Typical winner held', hours(win_hold))]
            t['flags'].append({'code': 'held-loser', 'label': LABELS['held-loser'], 'detail': reason, 'severity': 'medium', 'rule': RULES['held-loser'],
                               'evidence': [{'label': k, 'value': v} for k, v in evidence]})


def lessons_for(trades: list[dict]) -> tuple[list[dict], list[dict]]:
    """Patterns across trades and the lessons that address them, most costly first."""
    stats: dict[str, dict] = {}
    for t in trades:
        codes = {f['code'] for f in t['flags']} | set(t['self_review']['mistakes'])
        for code in codes:
            s = stats.setdefault(code, {'code': code, 'label': LABELS.get(code, code.replace('-', ' ').capitalize()), 'count': 0, 'cost': 0.0})
            s['count'] += 1
            if t['pnl'] < 0:
                s['cost'] += t['pnl']
    patterns = sorted(stats.values(), key=lambda s: (s['cost'], -s['count']))
    for p in patterns:
        p['cost'] = round(p['cost'], 2)
        p['share'] = round(p['count'] / len(trades) * 100) if trades else 0
    recs: dict[str, dict] = {}

    def add(lesson: str, reason: str, code: str, priority: float):
        r = recs.setdefault(lesson, {'lesson_id': lesson, 'reason': reason, 'codes': [], 'priority': 0.0})
        if code not in r['codes']:
            r['codes'].append(code)
        r['priority'] = max(r['priority'], priority)

    # Right after a damaging trade, the fix for it comes first.
    latest = trades[0] if trades else None
    if latest:
        for f in latest['flags']:
            if f['severity'] == 'high':
                for lesson in LESSONS.get(f['code'], []):
                    add(lesson, f'Your last trade ({latest["symbol"]}, {money(latest["pnl"])}) was flagged: {f["label"].lower()}. '
                                f'This lesson covers {LESSON_ABOUT.get(lesson, LESSON_REASON[f["code"]])}.', f['code'], 1000)
    for p in patterns:
        for i, lesson in enumerate(LESSONS.get(p['code'], [])):
            if p['code'] in LESSON_REASON:
                cost = f', costing {money(-p["cost"])}' if p['cost'] < 0 else ''
                add(lesson, f'{p["label"]} showed up in {p["count"]} trade{"s" if p["count"] != 1 else ""}{cost}. '
                            f'This lesson covers {LESSON_ABOUT.get(lesson, LESSON_REASON[p["code"]])}.', p['code'], p['count'] * 10 - p['cost'] / 10 - i * 5)
    return patterns, sorted(recs.values(), key=lambda r: -r['priority'])[:5]


async def user_orders(user: User, db: AsyncSession) -> list[PaperOrder]:
    return list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status != 'rejected')
                                 .order_by(PaperOrder.filled_at, PaperOrder.id).limit(5000)))


@router.get('')
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    account = await account_for(user, db)
    trades = analyse(await user_orders(user, db), account.starting_cash)
    apply_corrections(trades, list(await db.scalars(select(CoachCorrection).where(CoachCorrection.user_id == user.id))))
    patterns, recommendations = lessons_for(trades)
    events = list(await db.scalars(select(CoachEvent).where(CoachEvent.user_id == user.id)))
    await db.commit()
    return {
        'trades': trades[:200], 'patterns': patterns, 'recommendations': recommendations,
        'nudges': {'shown': len(events), 'reconsidered': sum(1 for e in events if e.action == 'cancelled')},
        'correction_reasons': CORRECTION_REASONS,
    }


def apply_corrections(trades: list[dict], corrections: list[CoachCorrection]) -> None:
    """Move flags the user has marked wrong into `corrected`, so patterns and lessons ignore them."""
    by_key = {(c.order_id, c.code): c for c in corrections}
    for t in trades:
        kept, corrected = [], []
        for f in t['flags']:
            c = by_key.get((t['order_id'], f['code']))
            if c is None:
                kept.append(f)
            else:
                corrected.append({**f, 'correction': {'reason': c.reason, 'reason_label': CORRECTION_REASONS.get(c.reason, c.reason),
                                                      'note': c.note, 'created_at': c.created_at}})
        t['flags'], t['corrected'] = kept, corrected


class CorrectionIn(BaseModel):
    order_id: int
    code: str = Field(max_length=30)
    reason: Literal['wrong-data', 'had-plan', 'intended', 'not-applicable', 'other'] = 'other'
    note: str = Field('', max_length=500)


@router.post('/corrections', status_code=201)
async def correct(payload: CorrectionIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Mark one observation on one trade as wrong. It stays visible, labelled, and stops counting toward patterns."""
    if payload.code not in LABELS:
        raise HTTPException(422, 'Unknown observation.')
    order = await db.get(PaperOrder, payload.order_id)
    if order is None or order.user_id != user.id:
        raise HTTPException(404, 'Trade not found.')
    existing = await db.scalar(select(CoachCorrection).where(CoachCorrection.user_id == user.id, CoachCorrection.order_id == payload.order_id,
                                                             CoachCorrection.code == payload.code))
    if existing is None:
        existing = CoachCorrection(user_id=user.id, order_id=payload.order_id, code=payload.code)
        db.add(existing)
    existing.reason, existing.note = payload.reason, payload.note.strip()
    await db.commit()
    return {'order_id': payload.order_id, 'code': payload.code, 'reason': existing.reason, 'note': existing.note}


@router.delete('/corrections/{order_id}/{code}', status_code=204)
async def undo_correction(order_id: int, code: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    result = await db.execute(delete(CoachCorrection).where(CoachCorrection.user_id == user.id, CoachCorrection.order_id == order_id,
                                                            CoachCorrection.code == code))
    if not result.rowcount:
        raise HTTPException(404, 'Correction not found.')
    await db.commit()
    return Response(status_code=204)


# ---------- Nudges before an order ----------

class CheckIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=12)
    side: Literal['buy', 'sell']
    qty: int = Field(ge=1, le=1_000_000)
    order_type: Literal['market', 'limit', 'stop'] = 'market'
    limit_price: float | None = Field(None, gt=0)
    stop_price: float | None = Field(None, gt=0)


@router.post('/check')
async def check(payload: CheckIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Cool-down prompts for an order the user is about to place. Nothing here blocks the order."""
    symbol = payload.symbol.strip().upper()
    account = await account_for(user, db)
    now = datetime.now(timezone.utc)
    recent = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.account_epoch == account.resets,
                                                            PaperOrder.created_at >= now - timedelta(hours=24))
                                   .order_by(PaperOrder.created_at.desc())))
    nudges: list[dict] = []

    def nudge(code: str, title: str, message: str, cooldown: int = 0, lesson: str | None = None):
        nudges.append({'code': code, 'title': title, 'message': message, 'cooldown': cooldown, 'lesson': lesson})

    losses = sorted((o for o in recent if o.status == 'filled' and o.side == 'sell' and (o.realized_pnl or 0) < 0 and o.filled_at),
                    key=lambda o: aware(o.filled_at), reverse=True)
    last_loss = losses[0] if losses else None
    if payload.side == 'buy' and last_loss and now - aware(last_loss.filled_at) <= timedelta(minutes=15):
        mins = max(1, round((now - aware(last_loss.filled_at)).total_seconds() / 60))
        nudge('revenge-trade', 'You just took a loss',
              f'You closed {last_loss.symbol} for {money(last_loss.realized_pnl or 0)} {mins} minute{"s" if mins != 1 else ""} ago. '
              'Trades placed right after a loss are often attempts to win it back. Is this one in your plan?', 30, 'trading-plan')
    placed_10m = [o for o in recent if aware(o.created_at) >= now - timedelta(minutes=10)]
    if len(placed_10m) >= 3:
        nudge('rapid-fire', 'That’s a lot of orders in a few minutes',
              f'You’ve placed {len(placed_10m)} orders in the last 10 minutes. Rapid-fire trading usually means reacting, not following a plan.', 20, 'trading-plan')

    quotes, _ = await prices([symbol])
    quote = quotes.get(symbol)
    price = payload.limit_price if payload.order_type != 'market' and payload.limit_price else (quote['last'] if quote else None)
    if payload.side == 'buy' and quote:
        day_move = (quote['last'] / quote['prev_close'] - 1) * 100 if quote['prev_close'] else 0
        pts = [p for p in quote.get('points') or [] if p[0] >= now.timestamp() - 1800]
        burst = (quote['last'] / pts[0][1] - 1) * 100 if len(pts) >= 2 and pts[0][1] else 0
        if day_move >= 5 or burst >= 2:
            what = f'up {day_move:.1f}% today' if day_move >= 5 else f'up {burst:.1f}% in the last 30 minutes'
            nudge('chased-entry', f'{symbol} is {what}',
                  'Buying right after a sharp jump is how traders chase. Would you take this trade at this price if you hadn’t just watched it run?', 15, 'trading-plan')

    book = holdings(await filled_orders(user, account, db))
    realized = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.account_epoch == account.resets,
                                                              PaperOrder.status == 'filled', PaperOrder.side == 'sell')))
    equity = account.starting_cash + sum(o.realized_pnl or 0 for o in realized)
    if payload.side == 'buy' and price:
        value = payload.qty * price
        risk = (price - payload.stop_price) * payload.qty if payload.stop_price and payload.stop_price < price else None
        if risk is not None and risk / equity > RISK_CAP:
            nudge('oversized', 'This risks more than 2% of your account',
                  f'If the stop is hit you lose about {money(risk)}, {risk / equity * 100:.1f}% of the account. '
                  f'At 1% risk you’d buy about {int(equity * 0.01 / (price - payload.stop_price))} shares.', 0, 'position-sizing')
        elif value / equity > POSITION_CAP:
            nudge('oversized', f'This is {value / equity * 100:.0f}% of your account in one position',
                  'A single position this large means one bad move does real damage. Consider a smaller size, sized from your stop.', 0, 'position-sizing')
        if not payload.stop_price:
            nudge('no-stop', 'No stop in your plan', 'Decide now where you’d admit the trade is wrong. Add a stop in the trade plan below.', 0, 'stop-orders')
        if last_loss and recent:
            buys = [o for o in recent if o.side == 'buy' and o.status == 'filled' and o.fill_price]
            avg = sum(o.qty * o.fill_price for o in buys) / len(buys) if buys else 0
            if avg and value > avg * 1.5 and last_loss is (losses[0] if losses else None) and not any(n['code'] == 'oversized' for n in nudges):
                nudge('size-up', 'Bigger than your usual size, after a loss',
                      f'This order is about {value / avg:.1f}× your typical position. Increasing size after a loss is a classic revenge pattern.', 15, 'position-sizing')
    today = now.date()
    day_pnl = sum(o.realized_pnl or 0 for o in realized if o.filled_at and aware(o.filled_at).date() == today)
    if day_pnl < 0 and -day_pnl / equity >= RISK_CAP and payload.side == 'buy':
        nudge('daily-limit', 'You’re past a typical daily loss limit',
              f'Realized today: {money(day_pnl)} ({day_pnl / equity * 100:.1f}%). Many plans stop trading for the day at −2%.', 30, 'trading-plan')
    await db.commit()
    return {'nudges': nudges, 'cooldown': max((n['cooldown'] for n in nudges), default=0)}


class EventIn(BaseModel):
    codes: list[str] = Field(default_factory=list, max_length=10)
    symbol: str = Field('', max_length=12)
    action: Literal['proceeded', 'cancelled']


@router.post('/events', status_code=204)
async def record_event(payload: EventIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    db.add(CoachEvent(user_id=user.id, codes=[c[:30] for c in payload.codes], symbol=payload.symbol.upper(), action=payload.action))
    await db.commit()

