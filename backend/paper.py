"""Paper trading: a simulated account with virtual cash, filled at real market prices.

Prices always come from the server's market data (never from the browser), so fills can't be
faked. Market orders fill at the latest price. Limit and stop orders wait: whenever the account
is loaded, each one is checked against every price since it was placed (today's 5-minute bars),
so a stop that was hit while nobody was looking still triggers. A limit order fills at its limit
or better; a stop order becomes a market order once its trigger is touched, so it can fill past
the trigger when the price gaps, just like a real one. Positions use the average-cost method, and
each sell records its realized profit so the journal can report performance.
"""
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from backend.auth import current_user
from backend.database import get_session
from backend.market import SYMBOL, load
from backend.models import PaperAccount, PaperOrder, User

router = APIRouter(prefix='/api/paper', tags=['paper trading'])

DEFAULT_CASH = 100_000.0
CASH_CHOICES = (10_000.0, 25_000.0, 100_000.0, 1_000_000.0)
SETUPS = ('breakout', 'pullback', 'trend', 'reversal', 'earnings', 'news', 'value', 'dividend', 'long-term', 'other')
MISTAKES = ('no-plan', 'chased-entry', 'no-stop', 'ignored-stop', 'oversized', 'exited-early', 'held-loser', 'fomo', 'revenge-trade', 'overtraded')


def now() -> datetime:
    return datetime.now(timezone.utc)


def cents(value: float) -> float:
    return round(value + 0.0, 2)


class JournalFields(BaseModel):
    setup: str = Field('', max_length=30)
    thesis: str = Field('', max_length=1000)
    stop_price: float | None = Field(None, gt=0, lt=10_000_000)
    target_price: float | None = Field(None, gt=0, lt=10_000_000)
    confidence: int | None = Field(None, ge=1, le=5)

    @field_validator('setup')
    @classmethod
    def known_setup(cls, value: str) -> str:
        if value and value not in SETUPS:
            raise ValueError('Unknown setup.')
        return value


class OrderIn(JournalFields):
    symbol: str = Field(min_length=1, max_length=12)
    side: Literal['buy', 'sell']
    qty: int = Field(ge=1, le=1_000_000)
    order_type: Literal['market', 'limit', 'stop'] = 'market'
    # The limit for a limit order, or the trigger for a stop order.
    limit_price: float | None = Field(None, gt=0, lt=10_000_000)

    @field_validator('symbol')
    @classmethod
    def upper(cls, value: str) -> str:
        value = value.strip().upper()
        if not SYMBOL.match(value):
            raise ValueError('Invalid symbol.')
        return value


class JournalUpdate(JournalFields):
    review: str = Field('', max_length=2000)
    mistakes: list[str] = Field(default_factory=list, max_length=len(MISTAKES))
    grade: int | None = Field(None, ge=1, le=5)

    @field_validator('mistakes')
    @classmethod
    def known_mistakes(cls, value: list[str]) -> list[str]:
        bad = [m for m in value if m not in MISTAKES]
        if bad:
            raise ValueError(f'Unknown mistake tags: {", ".join(bad)}.')
        return list(dict.fromkeys(value))


class ResetIn(BaseModel):
    starting_cash: float = DEFAULT_CASH

    @field_validator('starting_cash')
    @classmethod
    def allowed(cls, value: float) -> float:
        if value not in CASH_CHOICES:
            raise ValueError('Choose one of the starting balances offered.')
        return value


async def account_for(user: User, db: AsyncSession) -> PaperAccount:
    account = await db.get(PaperAccount, user.id)
    if account is None:
        account = PaperAccount(user_id=user.id, cash=DEFAULT_CASH, starting_cash=DEFAULT_CASH, resets=0)
        db.add(account)
        await db.flush()
    return account


async def filled_orders(user: User, account: PaperAccount, db: AsyncSession) -> list[PaperOrder]:
    rows = await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'filled',
                                                     PaperOrder.account_epoch == account.resets)
                            .order_by(PaperOrder.filled_at, PaperOrder.id))
    return list(rows)


def holdings(orders: list[PaperOrder]) -> dict[str, dict]:
    """Shares and average cost per symbol from filled orders (average-cost method)."""
    book: dict[str, dict] = {}
    for order in orders:
        pos = book.setdefault(order.symbol, {'qty': 0, 'cost': 0.0, 'opened_at': order.filled_at})
        if order.side == 'buy':
            if pos['qty'] == 0:
                pos['opened_at'] = order.filled_at
            pos['qty'] += order.qty
            pos['cost'] += order.qty * (order.fill_price or 0)
        else:
            avg = pos['cost'] / pos['qty'] if pos['qty'] else 0
            pos['qty'] -= order.qty
            pos['cost'] = max(0.0, pos['cost'] - order.qty * avg) if pos['qty'] else 0.0
    return {s: p for s, p in book.items() if p['qty'] > 0}


async def prices(symbols: list[str]) -> tuple[dict[str, dict], dict[str, str]]:
    """Latest price, previous close and source per symbol, from the server's market data."""
    if not symbols:
        return {}, {}
    found, errors = await load(sorted(set(symbols)), '1D', 'auto')
    out = {}
    for symbol, data in found.items():
        last = data['points'][-1][1]
        out[symbol] = {'last': last, 'prev_close': data.get('prev_close') or data['points'][0][1], 'source': data['source'],
                       'points': data['points']}
    return out, errors


def triggered(order: PaperOrder, price: float) -> bool:
    """Whether `price` reaches a waiting order: limits fill at or better than the limit, stops once touched."""
    level = order.limit_price
    if order.order_type == 'stop':
        return price >= level if order.side == 'buy' else price <= level
    return price <= level if order.side == 'buy' else price >= level


def fill_price(order: PaperOrder, price: float) -> float:
    """A limit order never fills worse than its limit; a stop fills at the market price that triggered it."""
    if order.order_type == 'limit':
        return min(price, order.limit_price) if order.side == 'buy' else max(price, order.limit_price)
    return price


def first_touch(order: PaperOrder, quote: dict) -> float | None:
    """The first price since the order was placed that reaches it, or None."""
    placed = order.created_at
    if placed is not None and placed.tzinfo is None:
        placed = placed.replace(tzinfo=timezone.utc)
    since = placed.timestamp() if placed else 0
    for t, v in quote.get('points') or []:
        if t >= since and triggered(order, v):
            return v
    return quote['last'] if triggered(order, quote['last']) else None


def fill(order: PaperOrder, account: PaperAccount, book: dict[str, dict], price: float, source: str) -> str | None:
    """Fill an order at `price` if the account can afford it. Returns a reason when it can't."""
    price = cents(price)
    cost = cents(order.qty * price)
    if order.side == 'buy':
        if cost > account.cash + 1e-6:
            return f'Not enough cash: this needs ${cost:,.2f} and the account has ${account.cash:,.2f}.'
        account.cash = cents(account.cash - cost)
        pos = book.setdefault(order.symbol, {'qty': 0, 'cost': 0.0})
        pos['qty'] += order.qty
        pos['cost'] += cost
    else:
        pos = book.get(order.symbol)
        held = pos['qty'] if pos else 0
        if order.qty > held:
            return f'You hold {held} share{"s" if held != 1 else ""} of {order.symbol}, so you can sell at most {held}. Short selling isn’t available.'
        avg = pos['cost'] / pos['qty']
        order.avg_cost = round(avg, 4)
        order.realized_pnl = cents(order.qty * (price - avg))
        account.cash = cents(account.cash + cost)
        pos['qty'] -= order.qty
        pos['cost'] = max(0.0, pos['cost'] - order.qty * avg) if pos['qty'] else 0.0
    order.status, order.fill_price, order.price_source, order.filled_at = 'filled', price, source, now()
    return None


async def trim_sell_orders(user: User, account: PaperAccount, db: AsyncSession, book: dict[str, dict], symbol: str) -> None:
    """After shares are sold, shrink or cancel open sell orders that now exceed what's held."""
    held = book.get(symbol, {}).get('qty', 0)
    waiting = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'pending', PaperOrder.side == 'sell',
                                                             PaperOrder.symbol == symbol, PaperOrder.account_epoch == account.resets).order_by(PaperOrder.id)))
    for order in waiting:
        if held <= 0:
            order.status, order.status_note = 'cancelled', 'Cancelled: no shares left to sell.'
        elif order.qty > held:
            order.status_note = f'Reduced from {order.qty} to {held} shares to match your position.'
            order.qty = held
        held -= order.qty if order.status == 'pending' else 0


async def settle_pending(user: User, account: PaperAccount, db: AsyncSession, book: dict[str, dict], quotes: dict[str, dict]) -> None:
    """Fill limit and stop orders whose price has been reached since they were placed."""
    pending = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'pending',
                                                             PaperOrder.account_epoch == account.resets).order_by(PaperOrder.id)))
    if not pending:
        return
    missing = [o.symbol for o in pending if o.symbol not in quotes]
    if missing:
        more, _ = await prices(missing)
        quotes.update(more)
    for order in pending:
        quote = quotes.get(order.symbol)
        if not quote or order.limit_price is None:
            continue
        touched = first_touch(order, quote)
        if touched is not None:
            problem = fill(order, account, book, fill_price(order, touched), quote['source'])
            if problem:
                what = 'stop was triggered' if order.order_type == 'stop' else 'limit was reached'
                order.status, order.status_note = 'cancelled', f'Cancelled when the {what}. {problem}'
            elif order.order_type == 'stop':
                order.status_note = f'Stop triggered at {order.limit_price:,.2f}.'
            if not problem and order.side == 'sell':
                await trim_sell_orders(user, account, db, book, order.symbol)


def order_out(order: PaperOrder) -> dict:
    return {c: getattr(order, c) for c in (
        'id', 'symbol', 'side', 'qty', 'order_type', 'limit_price', 'status', 'status_note', 'fill_price', 'price_source',
        'realized_pnl', 'avg_cost', 'created_at', 'filled_at', 'setup', 'thesis', 'stop_price', 'target_price', 'confidence',
        'review', 'mistakes', 'grade', 'reviewed_at')}


def gain_today(symbol: str, qty: int, quote: dict, filled: list[PaperOrder]) -> float:
    """What the shares still held have made since yesterday's close, or since they were bought if that was later."""
    opened = quote['points'][0][0] if quote.get('points') else 0
    bought = [o for o in filled if o.symbol == symbol and o.side == 'buy' and o.filled_at
              and (o.filled_at if o.filled_at.tzinfo else o.filled_at.replace(tzinfo=timezone.utc)).timestamp() >= opened]
    shares = sum(o.qty for o in bought)
    new = min(qty, shares)  # sales come out of the older shares first
    paid = sum(o.qty * (o.fill_price or 0) for o in bought) / shares if shares else 0
    return (qty - new) * (quote['last'] - quote['prev_close']) + new * (quote['last'] - paid)


async def snapshot(user: User, db: AsyncSession, quotes: dict[str, dict] | None = None, settle: bool = True) -> dict:
    account = await account_for(user, db)
    filled = await filled_orders(user, account, db)
    book = holdings(filled)
    quotes = dict(quotes or {})
    need = [s for s in book if s not in quotes]
    errors: dict[str, str] = {}
    if need:
        more, errors = await prices(need)
        quotes.update(more)
    if settle:
        await settle_pending(user, account, db, book, quotes)
        await db.commit()
        filled = await filled_orders(user, account, db)
        book = holdings(filled)
    positions, value, day_change = [], 0.0, 0.0
    for symbol, pos in sorted(book.items()):
        quote = quotes.get(symbol)
        avg = pos['cost'] / pos['qty']
        last = quote['last'] if quote else avg
        market_value = pos['qty'] * last
        value += market_value
        if quote:
            day_change += gain_today(symbol, pos['qty'], quote, filled)
        positions.append({
            'symbol': symbol, 'qty': pos['qty'], 'avg_cost': round(avg, 4), 'last': last, 'market_value': cents(market_value),
            'unrealized_pnl': cents(market_value - pos['cost']), 'unrealized_pct': (last / avg - 1) * 100 if avg else 0,
            'day_change_pct': ((last / quote['prev_close']) - 1) * 100 if quote and quote['prev_close'] else None,
            'source': quote['source'] if quote else None, 'stale': quote is None, 'note': errors.get(symbol),
        })
    equity = account.cash + value
    orders = await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.account_epoch == account.resets)
                              .order_by(PaperOrder.created_at.desc(), PaperOrder.id.desc()).limit(500))
    return {
        'account': {
            'cash': account.cash, 'starting_cash': account.starting_cash, 'positions_value': cents(value), 'equity': cents(equity),
            'total_pnl': cents(equity - account.starting_cash), 'total_pnl_pct': (equity / account.starting_cash - 1) * 100,
            'day_pnl': cents(day_change), 'resets': account.resets, 'created_at': account.created_at, 'reset_at': account.reset_at,
        },
        'positions': positions,
        'orders': [order_out(o) for o in orders],
        'setups': SETUPS, 'mistakes': MISTAKES, 'cash_choices': CASH_CHOICES,
    }


@router.get('')
async def get_account(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    return await snapshot(user, db)


@router.post('/orders')
async def place_order(payload: OrderIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    if payload.order_type == 'limit' and payload.limit_price is None:
        raise HTTPException(422, 'A limit order needs a limit price.')
    if payload.order_type == 'stop' and payload.limit_price is None:
        raise HTTPException(422, 'A stop order needs a stop price.')
    account = await account_for(user, db)
    quotes, errors = await prices([payload.symbol])
    quote = quotes.get(payload.symbol)
    if quote is None:
        raise HTTPException(422,
                            f'No live price for {payload.symbol}, so the order can’t be placed. {errors.get(payload.symbol, "")}'.strip())
    order = PaperOrder(user_id=user.id, symbol=payload.symbol, side=payload.side, qty=payload.qty, order_type=payload.order_type,
                       limit_price=cents(payload.limit_price) if payload.limit_price else None, status='pending',
                       account_epoch=account.resets, setup=payload.setup, thesis=payload.thesis.strip(), stop_price=payload.stop_price,
                       target_price=payload.target_price, confidence=payload.confidence, mistakes=[])
    book = holdings(await filled_orders(user, account, db))
    if payload.side == 'sell':
        held = book.get(payload.symbol, {}).get('qty', 0)
        if payload.qty > held:
            raise HTTPException(422,
                                f'You hold {held} share{"s" if held != 1 else ""} of {payload.symbol}. Short selling isn’t available, so you can sell at most {held}.')
    if payload.order_type == 'stop' and triggered(order, quote['last']):
        # A stop that would trigger immediately is almost always a mistake (a stop-loss above the price).
        where = 'above' if payload.side == 'buy' else 'below'
        raise HTTPException(422, f'A {payload.side} stop must be {where} the current price (${quote["last"]:,.2f}). '
                                 f'To {payload.side} right away, use a market order.')
    marketable = payload.order_type == 'market' or (payload.order_type == 'limit' and triggered(order, quote['last']))
    if marketable:
        price = quote['last'] if payload.order_type == 'market' else fill_price(order, quote['last'])
        problem = fill(order, account, book, price, quote['source'])
        if problem:
            raise HTTPException(422, problem)
        if payload.side == 'sell':
            await trim_sell_orders(user, account, db, book, payload.symbol)
    elif payload.side == 'buy' and payload.qty * order.limit_price > account.cash + 1e-6:
        raise HTTPException(422,
                            f'Not enough cash: at that price this needs ${payload.qty * order.limit_price:,.2f} and the account has ${account.cash:,.2f}.')
    db.add(order)
    await db.flush()
    placed = order_out(order)
    result = await snapshot(user, db, quotes, settle=False)
    await db.commit()
    return {'order': placed, **result}


@router.post('/orders/{order_id}/cancel')
async def cancel_order(order_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    order = await db.get(PaperOrder, order_id)
    if order is None or order.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'Order not found.')
    if order.status != 'pending':
        raise HTTPException(status.HTTP_409_CONFLICT, f'This order is already {order.status}.')
    order.status, order.status_note = 'cancelled', 'Cancelled by you.'
    await db.commit()
    return await snapshot(user, db, settle=False)


@router.patch('/orders/{order_id}/journal')
async def update_journal(order_id: int, payload: JournalUpdate, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    order = await db.get(PaperOrder, order_id)
    if order is None or order.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'Order not found.')
    order.setup, order.thesis, order.stop_price, order.target_price, order.confidence = (
        payload.setup, payload.thesis.strip(), payload.stop_price, payload.target_price, payload.confidence)
    order.review, order.mistakes, order.grade = payload.review.strip(), payload.mistakes, payload.grade
    order.reviewed_at = now() if (payload.review.strip() or payload.mistakes or payload.grade) else None
    await db.commit()
    return order_out(order)


@router.post('/reset')
async def reset_account(payload: ResetIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Start over with fresh cash. Earlier trades stay in the database but no longer count."""
    from backend.data import save_backup  # imported here: data.py builds on this module
    account = await account_for(user, db)
    await save_backup(user, db, 'before-reset', f'Before resetting to ${payload.starting_cash:,.0f}')
    pending = await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'pending'))
    for order in pending:
        order.status, order.status_note = 'cancelled', 'Cancelled when the account was reset.'
    account.resets += 1
    account.cash = account.starting_cash = payload.starting_cash
    account.reset_at = now()
    await db.commit()
    return await snapshot(user, db, settle=False)



@router.get('/journal')
async def journal(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Every filled trade, including those from before an account reset, for the journal and its stats."""
    account = await account_for(user, db)
    rows = await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'filled')
                            .order_by(PaperOrder.filled_at.desc(), PaperOrder.id.desc()).limit(2000))
    await db.commit()
    return {'trades': [{**order_out(o), 'current_account': o.account_epoch == account.resets} for o in rows],
            'setups': SETUPS, 'mistakes': MISTAKES}
