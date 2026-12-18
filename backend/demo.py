"""The "Try the demo" account: a private, throwaway account filled with sample activity.

Every visitor gets their own, so nobody sees or undoes someone else's changes. A demo is an ordinary
user whose email sits on a reserved domain (see `User.is_demo`); it has no password, so the only way in
is the session cookie handed out here. It lasts a day, or until the visitor signs out, and is then deleted.

Trades are placed at real past closing prices, so charts, the index comparison and the coach all agree with
them. If no price history is available the rest of the account is still filled in and the trades are left out;
prices are never made up.
"""
import asyncio
import secrets
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import _session_for, _start_session, client_ip, now_utc, purge_users, record
from backend.database import get_session
from backend.market import load
from backend.models import (
    DEMO_DOMAIN, LessonCompletion, LessonNote, LoginEvent, PaperAccount, PaperOrder, PriceAlert, QuizResult, ResearchNote, User,
    UserSettings, WatchlistItem, WatchNote,
)
from backend.paper import DEFAULT_CASH, cents
from backend.schemas import UserRead

router = APIRouter(prefix='/api/auth', tags=['auth'])

LIFETIME = timedelta(hours=24)
PER_IP_HOURLY = 20      # generous, so a classroom behind one address can all try it
MAX_LIVE = 500          # across the site, so the button can't be used to fill the database
EVENT_KEEP = timedelta(days=90)
PRICE_WAIT = 12.0       # seconds to wait for price history before starting without trades

WATCHLIST = [  # shown newest first, so the last one added is at the top
    ('JPM', 'JPMorgan Chase & Co.'), ('KO', 'Coca-Cola Company'), ('AMZN', 'Amazon.com, Inc.'), ('VTI', 'Vanguard Total Stock Market ETF'),
    ('NVDA', 'NVIDIA Corporation'), ('AAPL', 'Apple Inc.'), ('MSFT', 'Microsoft Corporation'),
]
WATCH_NOTES = [
    ('MSFT', 'Research checklist started. Finish it before buying.', ['core', 'software']),
    ('NVDA', 'Moves a lot in a day. Wait for a planned entry instead of chasing.', ['volatile', 'chips']),
    ('KO', 'Steady dividend payer to compare with the faster growers.', ['dividend']),
    ('VTI', 'The whole US market in one fund. This is what my stock picks have to beat.', ['core', 'fund']),
]
LESSONS = ['stock-basics', 'etf-basics', 'fees', 'diversification', 'orders', 'stop-orders', 'position-sizing']
QUIZZES = {'stock-basics': 5, 'etf-basics': 4, 'fees': 5, 'diversification': 4, 'orders': 5, 'stop-orders': 4, 'position-sizing': 4}
SECTION_TESTS = {'test-investing': 27, 'test-trading': 22}
RESEARCH = {
    'business': 'Software and cloud services: Azure, Office and Windows, plus LinkedIn and Xbox.',
    'customers': 'Mostly businesses on subscriptions, so a lot of the revenue comes back every year.',
    'competition': 'Amazon and Google in cloud, Google in office software.',
    'advantage': 'Companies build their work around these tools, which makes switching slow and expensive.',
    'risks': 'Heavy spending on data centres has to pay off, and a lot of growth is already expected.',
    'sell_if': 'Cloud growth slows for several quarters in a row, or the price falls through my stop.',
}


# ---------- sample trades ----------

Closes = list[tuple[float, float]]
REWARD = 1.8  # each plan aims to make this many times what it risks
# For each kind of trade, the first company whose real chart had one is used. Several are listed because no single stock offers every kind.
SWING = ('NVDA', 'GOOGL', 'CAT', 'XOM', 'WMT', 'META', 'COST', 'JPM', 'AMZN', 'UNH')


def average(v: list[float], i: int, n: int) -> float:
    return sum(v[i - n + 1:i + 1]) / n


def setup_at(v: list[float], i: int) -> tuple[str, str] | None:
    """The setup the chart really showed on day `i`, so the written reason is true of the price history."""
    if i < 50:
        return None
    sma20, sma50 = average(v, i, 20), average(v, i, 50)
    high = max(v[i - 20:i])
    if v[i] > high:
        return 'breakout', 'Closed above every close of the past 20 trading days. Buying the breakout; if it falls back to the stop, the idea was wrong.'
    if v[i] > sma50 and v[i] < high * 0.97:
        return 'pullback', f'Still above its 50-day average after slipping {(1 - v[i] / high) * 100:.0f}% from its recent high. Looking for the uptrend to carry on.'
    if v[i] > sma20 > sma50:
        return 'trend', 'Above its 20-day and 50-day averages, with the 20-day on top. Following the trend for as long as it lasts.'
    return None


def outcome(v: list[float], i: int, stop: float, target: float) -> tuple[int, str]:
    """The first close that reaches the stop or the target after buying on day `i`."""
    for j in range(i + 1, len(v)):
        if v[j] <= stop:
            return j, 'stop'
        if v[j] >= target:
            return j, 'target'
    return len(v) - 1, 'open'


def find(v: list[float], oldest: int, newest: int, risk: float, accept) -> dict | None:
    """The earliest day in a window (counted back from the latest close) with a real setup that `accept` agrees to."""
    n = len(v) - 1
    for i in range(max(50, n - oldest), n - newest + 1):
        setup = setup_at(v, i)
        if not setup:
            continue
        entry = cents(v[i])
        plan = {'i': i, 'setup': setup[0], 'thesis': setup[1], 'entry': entry, 'stop': cents(entry * (1 - risk)), 'target': cents(entry * (1 + REWARD * risk))}
        exit_day = accept(v, plan, *outcome(v, i, plan['stop'], plan['target']))
        if exit_day:
            return {**plan, 'j': exit_day}
    return None


def hit_target(v, plan, j, how):
    return j if how == 'target' else None


def stopped_out(v, plan, j, how):
    return j if how == 'stop' and v[j] >= plan['stop'] * 0.98 else None


def finished(v, plan, j, how):
    return j if how != 'open' and (how == 'target' or v[j] >= plan['stop'] * 0.98) else None


def sold_early(v, plan, j, how):
    """A small profit taken well before the target."""
    return next((d for d in range(plan['i'] + 4, min(j, plan['i'] + 15)) if plan['entry'] * 1.01 < v[d] < plan['entry'] + (plan['target'] - plan['entry']) * 0.45), None)


def rode_past_stop(v, plan, j, how):
    """Below the stop, kept, and sold lower still."""
    if how != 'stop':
        return None
    return next((d for d in range(j + 1, min(j + 12, len(v) - 6)) if v[d] < plan['stop'] * 0.97), None)


def still_open(v, plan, j, how):
    return len(v) if how == 'open' else None


def build_trades(history: dict[str, Closes]) -> list[dict]:
    """Fills in time order: {'when', 'side', 'symbol', 'qty', 'price', ...journal fields}."""
    fills: list[dict] = []
    price = {s: [p for _, p in points] for s, points in history.items()}
    used: set[str] = set()  # one trade per company keeps the journal easy to follow

    def when(symbol: str, day: int, minutes_before_close: int) -> datetime:
        return datetime.fromtimestamp(history[symbol][day][0], timezone.utc) - timedelta(minutes=minutes_before_close)

    def buy(symbol: str, day: int, qty: int, **journal) -> None:
        fills.append({'when': when(symbol, day, 10), 'side': 'buy', 'symbol': symbol, 'qty': qty, 'price': cents(price[symbol][day]), **journal})

    def sell(symbol: str, day: int, qty: int, minutes: int = 45, **journal) -> None:
        fills.append({'when': when(symbol, day, minutes), 'side': 'sell', 'symbol': symbol, 'qty': qty, 'price': cents(price[symbol][day]), **journal})

    def planned(symbols: tuple[str, ...], oldest: int, newest: int, risk: float, accept, confidence: int, review: dict | None = None, minutes: int = 45) -> dict | None:
        """One planned trade risking about $600, in the first company whose history has a day that fits."""
        for symbol in symbols:
            t = find(price[symbol], oldest, newest, risk, accept) if symbol in price and symbol not in used else None
            if t:
                break
        else:
            return None
        used.add(symbol)
        qty = max(1, int(600 / (t['entry'] - t['stop'])))
        buy(symbol, t['i'], qty, setup=t['setup'], thesis=t['thesis'], stop=t['stop'], target=t['target'], confidence=confidence)
        if t['j'] < len(price[symbol]):
            # A stop that was respected is a stop order; everything else was sold by hand.
            by_stop = price[symbol][t['j']] <= t['stop'] and accept is not rode_past_stop
            sell(symbol, t['j'], qty, minutes, **({'stop_order': t['stop']} if by_stop else {}), **(review or {}))
        return {**t, 'symbol': symbol}

    bad = planned(('TSLA', 'META', 'UNH', 'AMZN'), 110, 14, 0.07, rode_past_stop, 4, minutes=40, review={
        'grade': 1, 'mistakes': ['ignored-stop'], 'review': 'It closed below my stop and I kept it, hoping for a bounce. That turned a planned loss into a much bigger one.'})
    if bad and 'AMD' in price and len(price['AMD']) == len(price[bad['symbol']]):
        # Straight after that loss: bigger, with no plan. The coach picks this up from the trades alone.
        qty = int(27_000 / price['AMD'][bad['j']])
        buy('AMD', bad['j'], qty)
        sell('AMD', bad['j'] + 4, qty, grade=1, mistakes=['revenge-trade', 'no-plan'],
             review=f'Bought this minutes after the {bad["symbol"]} loss, with more money and no plan. However it turned out, the decision was bad.')
    planned(SWING, 125, 50, 0.05, hit_target, 4, {
        'grade': 5, 'review': 'Followed the plan from start to finish and sold at the target. The stop was never in doubt because I had sized for it.'})
    planned(SWING, 80, 10, 0.05, hit_target, 4, {
        'grade': 5, 'review': 'Sold at the target, as planned, instead of taking the first small gain.'})
    planned(SWING, 60, 5, 0.04, hit_target, 3, {'grade': 4, 'review': 'Reached the target. I nearly moved the stop up too early, so I’ll write that rule down next time.'})
    planned(('JPM', *SWING), 60, 10, 0.04, stopped_out, 3, {
        'grade': 4, 'review': 'The idea was wrong and the stop did its job. A small, planned loss is fine.'})
    planned(('AMZN', *SWING), 110, 30, 0.05, sold_early, 3, {
        'grade': 3, 'mistakes': ['exited-early'], 'review': 'Got nervous and took a small profit long before the target. Nothing in the plan had changed.'})
    planned(('AAPL', *SWING), 30, 2, 0.03, finished, 3)  # left without a review, so there's something to try

    if 'VTI' in price and len(price['VTI']) > 100:
        day = len(price['VTI']) - 100
        buy('VTI', day, int(15_000 / price['VTI'][day]), setup='long-term', confidence=5,
            thesis='A low-cost fund that owns the whole US market. Meant to be held for years, whatever the single-stock trades do.')
    planned(('MSFT', 'HD', *SWING), 40, 4, 0.06, still_open, 4)
    planned(('JNJ', 'PG', *SWING), 40, 4, 0.05, still_open, 3)
    fills.sort(key=lambda f: f['when'])
    return fills


def paper_rows(user_id: int, fills: list[dict], history: dict[str, Closes], source: dict[str, str]) -> tuple[PaperAccount, list[PaperOrder]]:
    """Run the fills through an account with the same average-cost rules the app uses. Trades it can't afford are left out."""
    first = min((f['when'] for f in fills), default=now_utc())
    opened = first - timedelta(days=3)
    cash, book, rows, skipped = DEFAULT_CASH, {}, [], set()
    for f in fills:
        symbol, total = f['symbol'], cents(f['qty'] * f['price'])
        pos = book.setdefault(symbol, {'qty': 0, 'cost': 0.0})
        row = PaperOrder(user_id=user_id, symbol=symbol, side=f['side'], qty=f['qty'], order_type='stop' if 'stop_order' in f else 'market', limit_price=f.get('stop_order'),
                         status='filled', status_note=f'Stop triggered at {f["stop_order"]:,.2f}.' if 'stop_order' in f else '', fill_price=f['price'], price_source=source.get(symbol, ''),
                         created_at=f['when'], filled_at=f['when'], account_epoch=0, setup=f.get('setup', ''), thesis=f.get('thesis', ''), stop_price=f.get('stop'),
                         target_price=f.get('target'), confidence=f.get('confidence'), review=f.get('review', ''), mistakes=f.get('mistakes', []), grade=f.get('grade'),
                         reviewed_at=min(f['when'] + timedelta(hours=3), now_utc()) if f.get('grade') else None)
        if f['side'] == 'buy':
            if total > cash:
                skipped.add(symbol)
                continue
            cash = cents(cash - total)
            pos['qty'] += f['qty']
            pos['cost'] += total
        else:
            if symbol in skipped or pos['qty'] < f['qty']:
                continue
            avg = pos['cost'] / pos['qty']
            row.avg_cost, row.realized_pnl = round(avg, 4), cents(f['qty'] * (f['price'] - avg))
            cash = cents(cash + total)
            pos['qty'] -= f['qty']
            pos['cost'] = max(0.0, pos['cost'] - f['qty'] * avg)
        rows.append(row)
    if 'KO' in history:  # one order still waiting, to show how limits work
        last = history['KO'][-1][1]
        rows.append(PaperOrder(user_id=user_id, symbol='KO', side='buy', qty=50, order_type='limit', limit_price=cents(last * 0.95), status='pending', account_epoch=0,
                               setup='dividend', thesis='Happy to own it 5% cheaper. If it never gets there, that’s fine too.', stop_price=cents(last * 0.89),
                               confidence=3, mistakes=[], created_at=now_utc()))
    return PaperAccount(user_id=user_id, cash=cash, starting_cash=DEFAULT_CASH, resets=0, created_at=opened), rows


async def price_history() -> tuple[dict[str, Closes], dict[str, str]]:
    """A year of finished daily closes per symbol, and where each came from. Empty when no provider answers in time."""
    symbols = list(dict.fromkeys([*SWING, 'TSLA', 'AMD', 'AAPL', 'VTI', 'MSFT', 'HD', 'JNJ', 'PG', 'KO']))
    try:
        found, _ = await asyncio.wait_for(load(symbols, '1Y', 'auto'), PRICE_WAIT)
    except Exception:  # noqa: BLE001 - the demo still works without trades
        return {}, {}
    cutoff = time.time()  # today's bar is stamped 4 PM, so it's skipped until the market has closed
    history = {s: [(t, v) for t, v in d['points'] if t <= cutoff] for s, d in found.items()}
    return {s: points for s, points in history.items() if len(points) >= 120}, {s: d['source'] for s, d in found.items()}


def sample_rows(user_id: int, history: dict[str, Closes], source: dict[str, str]) -> list:
    """Everything in the demo account except the user row itself."""
    now = now_utc()
    account, orders = paper_rows(user_id, build_trades(history), history, source)
    rows: list = [account, *orders]
    rows += [WatchlistItem(user_id=user_id, symbol=s, company_name=name, created_at=now - timedelta(days=30 - i)) for i, (s, name) in enumerate(WATCHLIST)]
    rows += [WatchNote(user_id=user_id, symbol=s, note=note, tags=tags) for s, note, tags in WATCH_NOTES]
    for i, lesson in enumerate(LESSONS):
        day = now - timedelta(days=3 * (len(LESSONS) - i))
        rows.append(LessonCompletion(user_id=user_id, lesson_id=lesson, completed_at=day))
        rows.append(QuizResult(user_id=user_id, quiz_id=lesson, kind='lesson', best_score=QUIZZES[lesson], last_score=QUIZZES[lesson], total=5, attempts=1, updated_at=day))
    rows += [QuizResult(user_id=user_id, quiz_id=q, kind='section', best_score=s, last_score=s, total=30, attempts=1, updated_at=now - timedelta(days=2)) for q, s in SECTION_TESTS.items()]
    rows.append(LessonNote(user_id=user_id, lesson_id='position-sizing', kind='bookmark'))
    rows.append(LessonNote(user_id=user_id, lesson_id='stop-orders', kind='snippet', quote='A stop order sits inactive until the price reaches your stop price.',
                           note='So it isn’t a guaranteed price. Size for a fill a bit worse than the stop.'))
    rows.append(ResearchNote(user_id=user_id, symbol='MSFT', answers=RESEARCH, verdict='watch'))
    for symbol, kind, change in (('NVDA', 'price_below', 0.9), ('AAPL', 'price_above', 1.1)):
        if symbol in history:
            rows.append(PriceAlert(user_id=user_id, symbol=symbol, kind=kind, value=cents(history[symbol][-1][1] * change)))
    rows.append(UserSettings(user_id=user_id, data={'tour': 'skipped', 'guide': 'dismissed', 'range': '3M', 'learn_path': 'swing'}))
    return rows


# ---------- route ----------

class DemoIn(BaseModel):
    """Empty on purpose. Requiring a JSON body means another site can't start a demo here with a plain form post."""


async def clear_expired(db: AsyncSession, limit: int = 20) -> None:
    cutoff = now_utc() - LIFETIME
    old = list(await db.scalars(select(User.id).where(User.is_demo_row(), User.created_at < cutoff).order_by(User.id).limit(limit)))
    await purge_users(db, old)
    await db.execute(delete(LoginEvent).where(LoginEvent.kind == 'demo', LoginEvent.created_at < now_utc() - EVENT_KEEP))
    await db.commit()


@router.post('/demo', response_model=UserRead, status_code=201)
async def start_demo(_: DemoIn, request: Request, response: Response, db: AsyncSession = Depends(get_session)):
    """Make a fresh demo account with sample activity and sign this browser in to it."""
    current = await _session_for(request, db)
    if current is not None:
        user = await db.get(User, current.user_id)
        if user is not None and user.is_demo:
            return user  # a double click, or a second tab
        raise HTTPException(status.HTTP_409_CONFLICT, 'You’re already signed in. Sign out first to try the demo.')
    recent = await db.scalar(select(func.count(LoginEvent.id)).where(LoginEvent.kind == 'demo', LoginEvent.ip == client_ip(request)[:64],
                                                                     LoginEvent.created_at >= now_utc() - timedelta(hours=1)))
    if recent >= PER_IP_HOURLY:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, 'The demo has been started many times from here. Try again in an hour, or create a free account.')
    await clear_expired(db)
    if await db.scalar(select(func.count(User.id)).where(User.is_demo_row())) >= MAX_LIVE:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, 'The demo is very busy right now. Try again later, or create a free account.')
    await db.commit()  # don't hold a connection while prices load
    history, source = await price_history()
    # '!' can't match any password, so the account can't be signed in to with one.
    user = User(email=f'demo-{secrets.token_hex(8)}@{DEMO_DOMAIN}', password_hash='!', display_name='Demo Investor')
    db.add(user)
    await db.flush()
    db.add_all(sample_rows(user.id, history, source))
    # Not linked to the account, so it outlives it: it's what the hourly limit counts, and how admins see the demo being used.
    record(db, request, 'demo', 'Demo visitor')
    await _start_session(db, user, response, LIFETIME)
    return user
