"""Practice options trading on a separate virtual account.

There is no free real-time options data, so prices are estimated: Black-Scholes, using the stock's
volatility over the past year and a fixed 4% interest rate, with a simulated bid/ask spread. Every
response says so. Only buying (calls and puts) and selling what you hold are allowed: no writing
options, so the most you can lose on a trade is what you paid. Contracts are 100 shares, and expired
contracts are settled at their intrinsic value using the stock's closing price on the expiry date.
"""
import math
import statistics
import time
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.market import ET, SYMBOL, load
from backend.models import OptionOrder, OptionsAccount, User
from backend.paper import prices

router = APIRouter(prefix='/api/options', tags=['options practice'])

RATE = 0.04
CASH_CHOICES = (10_000.0, 25_000.0)
CONTRACT = 100
MAX_QTY = 50
NOTE = ('Estimated prices: Black-Scholes with the stock’s past-year volatility and a 4% interest rate, plus a simulated spread. '
        'Real option prices also reflect expected moves, demand and dividends, so they will differ.')
_vol_cache: dict[str, tuple[float, float]] = {}


def now() -> datetime:
    return datetime.now(timezone.utc)


def cents(v: float) -> float:
    return round(v, 2)


def today_et() -> date:
    return datetime.now(ET).date()


def N(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def n(x: float) -> float:
    return math.exp(-x * x / 2) / math.sqrt(2 * math.pi)


def years_to(expiry: date) -> float:
    """Time to 4:00 PM New York on the expiry date, in years."""
    close = datetime(expiry.year, expiry.month, expiry.day, 16, tzinfo=ET)
    return max(0.0, (close - datetime.now(ET)).total_seconds() / (365 * 86400))


def black_scholes(kind: str, S: float, K: float, T: float, sigma: float, r: float = RATE) -> dict:
    """Price and Greeks per share. Theta is per calendar day; vega is per 1 point of volatility."""
    intrinsic = max(0.0, S - K) if kind == 'call' else max(0.0, K - S)
    if T <= 0 or sigma <= 0:
        itm = intrinsic > 0
        return {'price': intrinsic, 'delta': (1.0 if itm else 0.0) * (1 if kind == 'call' else -1), 'gamma': 0.0, 'theta': 0.0, 'vega': 0.0}
    st = sigma * math.sqrt(T)
    d1 = (math.log(S / K) + (r + sigma * sigma / 2) * T) / st
    d2 = d1 - st
    disc = math.exp(-r * T)
    if kind == 'call':
        price = S * N(d1) - K * disc * N(d2)
        delta = N(d1)
        theta = (-S * n(d1) * sigma / (2 * math.sqrt(T)) - r * K * disc * N(d2)) / 365
    else:
        price = K * disc * N(-d2) - S * N(-d1)
        delta = N(d1) - 1
        theta = (-S * n(d1) * sigma / (2 * math.sqrt(T)) + r * K * disc * N(-d2)) / 365
    # Never below intrinsic value: a US option can always be exercised for at least that.
    return {'price': max(price, intrinsic), 'delta': delta, 'gamma': n(d1) / (S * st),
            'theta': theta, 'vega': S * n(d1) * math.sqrt(T) / 100}


def quote(kind: str, S: float, K: float, expiry: date, sigma: float) -> dict:
    g = black_scholes(kind, S, K, years_to(expiry), sigma)
    mid = g['price']
    half = max(0.01, round(max(0.02, mid * 0.04) / 2, 2))
    return {'mid': cents(mid), 'bid': cents(max(0.0, mid - half)) if mid > 0.005 else 0.0, 'ask': cents(max(0.01, mid + half)),
            'delta': round(g['delta'], 3), 'gamma': round(g['gamma'], 4), 'theta': round(g['theta'], 3), 'vega': round(g['vega'], 3)}


async def volatility(symbol: str) -> float:
    """Annualised volatility of daily returns over the past year, kept between 10% and 200%."""
    hit = _vol_cache.get(symbol)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    found, errors = await load([symbol], '1Y', 'auto')
    if symbol not in found:
        raise HTTPException(422, f'No price history for {symbol}. {errors.get(symbol, "")}'.strip())
    closes = [v for _, v in found[symbol]['points'] if v > 0]
    returns = [math.log(b / a) for a, b in zip(closes, closes[1:])]
    sigma = statistics.stdev(returns) * math.sqrt(252) if len(returns) > 20 else 0.3
    sigma = min(2.0, max(0.10, sigma))
    _vol_cache[symbol] = (time.monotonic() + 3600, sigma)
    return sigma


def expiries(start: date | None = None) -> list[date]:
    """The next four Fridays, then monthly expiries (third Fridays) out to about six months. Exchange holidays aren't modelled."""
    d = start or today_et()
    fridays, day = [], d + timedelta(days=1)
    while len(fridays) < 4:
        if day.weekday() == 4:
            fridays.append(day)
        day += timedelta(days=1)
    monthly = []
    y, m = d.year, d.month
    for _ in range(7):
        first = date(y, m, 1)
        third = first + timedelta(days=(4 - first.weekday()) % 7 + 14)
        if third > fridays[-1]:
            monthly.append(third)
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return sorted(set(fridays + monthly))[:9]


def strike_step(price: float) -> float:
    for limit, step in ((25, 0.5), (60, 1), (150, 2.5), (500, 5), (1000, 10)):
        if price < limit:
            return step
    return 25


def strikes(price: float, count: int = 10) -> list[float]:
    step = strike_step(price)
    atm = round(price / step) * step
    return [round(atm + i * step, 2) for i in range(-count, count + 1) if atm + i * step > 0]


async def account_for(user: User, db: AsyncSession) -> OptionsAccount:
    acct = await db.get(OptionsAccount, user.id)
    if acct is None:
        acct = OptionsAccount(user_id=user.id, cash=CASH_CHOICES[0], starting_cash=CASH_CHOICES[0], resets=0)
        db.add(acct)
        await db.flush()
    return acct


def book(orders: list[OptionOrder]) -> dict[tuple, dict]:
    """Open contracts by (symbol, kind, strike, expiry), with average cost per share."""
    out: dict[tuple, dict] = {}
    for o in sorted(orders, key=lambda o: o.id):
        k = (o.symbol, o.kind, o.strike, o.expiry)
        p = out.setdefault(k, {'qty': 0, 'cost': 0.0})
        if o.side == 'buy':
            p['qty'] += o.qty
            p['cost'] += o.qty * o.price
        else:
            avg = p['cost'] / p['qty'] if p['qty'] else 0
            p['qty'] -= o.qty
            p['cost'] -= avg * o.qty
    return {k: v for k, v in out.items() if v['qty'] > 0}


async def orders_for(user: User, acct: OptionsAccount, db: AsyncSession) -> list[OptionOrder]:
    return list(await db.scalars(select(OptionOrder).where(OptionOrder.user_id == user.id, OptionOrder.epoch == acct.resets)))


def expired(expiry: str) -> bool:
    d = date.fromisoformat(expiry)
    t = datetime.now(ET)
    return d < t.date() or (d == t.date() and t.hour >= 16)


async def close_on(symbol: str, day: date) -> float | None:
    """The stock's closing price on a given New York date, if it's in recent history."""
    for rng in ('1M', '3M', '1Y'):
        found, _ = await load([symbol], rng, 'auto')
        if symbol not in found:
            continue
        best = None
        for t, v in found[symbol]['points']:
            d = datetime.fromtimestamp(t, ET).date()
            if d <= day:
                best = v
        first = datetime.fromtimestamp(found[symbol]['points'][0][0], ET).date()
        if best is not None and first <= day:
            return best
    return None


async def settle(user: User, acct: OptionsAccount, db: AsyncSession) -> list[dict]:
    """Pay out expired contracts at intrinsic value. Worthless ones close at zero."""
    settled = []
    for (symbol, kind, strike, expiry), p in book(await orders_for(user, acct, db)).items():
        if not expired(expiry):
            continue
        S = await close_on(symbol, date.fromisoformat(expiry))
        if S is None:
            continue
        value = cents(max(0.0, S - strike) if kind == 'call' else max(0.0, strike - S))
        avg = p['cost'] / p['qty']
        pnl = cents((value - avg) * CONTRACT * p['qty'])
        acct.cash = cents(acct.cash + value * CONTRACT * p['qty'])
        db.add(OptionOrder(user_id=user.id, epoch=acct.resets, symbol=symbol, kind=kind, strike=strike, expiry=expiry, side='expire',
                           qty=p['qty'], price=cents(value), underlying=S, iv=0.0, realized_pnl=pnl))
        settled.append({'symbol': symbol, 'kind': kind, 'strike': strike, 'expiry': expiry, 'qty': p['qty'], 'value': cents(value), 'pnl': pnl, 'close': S})
    if settled:
        await db.flush()
    return settled


def order_out(o: OptionOrder) -> dict:
    return {'id': o.id, 'symbol': o.symbol, 'kind': o.kind, 'strike': o.strike, 'expiry': o.expiry, 'side': o.side, 'qty': o.qty,
            'price': o.price, 'underlying': o.underlying, 'iv': o.iv, 'realized_pnl': o.realized_pnl, 'thesis': o.thesis, 'created_at': o.created_at}


async def state(user: User, db: AsyncSession) -> dict:
    acct = await account_for(user, db)
    settled = await settle(user, acct, db)
    await db.commit()
    orders = await orders_for(user, acct, db)
    open_book = book(orders)
    symbols = sorted({k[0] for k in open_book})
    quotes, errors = await prices(symbols)
    positions, value = [], 0.0
    for (symbol, kind, strike, expiry), p in sorted(open_book.items()):
        avg = p['cost'] / p['qty']
        S = quotes.get(symbol, {}).get('last')
        exp = date.fromisoformat(expiry)
        q = quote(kind, S, strike, exp, await volatility(symbol)) if S else None
        mark = q['bid'] if q else avg
        value += mark * CONTRACT * p['qty']
        positions.append({
            'symbol': symbol, 'kind': kind, 'strike': strike, 'expiry': expiry, 'qty': p['qty'], 'avg_price': round(avg, 4),
            'underlying': S, 'quote': q, 'value': cents(mark * CONTRACT * p['qty']), 'cost': cents(p['cost'] * CONTRACT),
            'unrealized': cents((mark - avg) * CONTRACT * p['qty']), 'days_left': (exp - today_et()).days,
            'breakeven': cents(strike + avg if kind == 'call' else strike - avg), 'stale': S is None, 'note': errors.get(symbol),
        })
    history = sorted(orders, key=lambda o: o.id, reverse=True)[:100]
    realized = sum(o.realized_pnl or 0 for o in orders)
    return {
        'account': {'cash': cents(acct.cash), 'starting_cash': acct.starting_cash, 'positions_value': cents(value),
                    'equity': cents(acct.cash + value), 'total_pnl': cents(acct.cash + value - acct.starting_cash), 'realized': cents(realized),
                    'resets': acct.resets},
        'positions': positions, 'orders': [order_out(o) for o in history], 'settled': settled,
        'cash_choices': CASH_CHOICES, 'note': NOTE, 'rate': RATE,
    }


@router.get('')
async def get_options(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    return await state(user, db)


@router.get('/chain')
async def chain(symbol: str = Query(..., max_length=12), expiry: str | None = Query(None, max_length=10), _: User = Depends(current_user)):
    symbol = symbol.strip().upper()
    if not SYMBOL.match(symbol):
        raise HTTPException(422, 'Give a valid ticker.')
    quotes, errors = await prices([symbol])
    if symbol not in quotes:
        raise HTTPException(422, f'No price for {symbol}. {errors.get(symbol, "")}'.strip())
    S = quotes[symbol]['last']
    sigma = await volatility(symbol)
    dates = expiries()
    chosen = date.fromisoformat(expiry) if expiry and expiry in {d.isoformat() for d in dates} else dates[min(2, len(dates) - 1)]
    rows = [{'strike': K, 'call': quote('call', S, K, chosen, sigma), 'put': quote('put', S, K, chosen, sigma)} for K in strikes(S)]
    return {'symbol': symbol, 'underlying': S, 'source': quotes[symbol]['source'], 'volatility': round(sigma, 4), 'rate': RATE,
            'expiries': [d.isoformat() for d in dates], 'expiry': chosen.isoformat(), 'days_left': (chosen - today_et()).days,
            'rows': rows, 'note': NOTE, 'contract': CONTRACT}


class OrderIn(BaseModel):
    symbol: str = Field(..., max_length=12)
    kind: Literal['call', 'put']
    strike: float = Field(..., gt=0, lt=1_000_000)
    expiry: str = Field(..., max_length=10)
    side: Literal['buy', 'sell']
    qty: int = Field(..., ge=1, le=MAX_QTY)
    thesis: str = Field('', max_length=1000)

    @field_validator('symbol')
    @classmethod
    def check_symbol(cls, v: str) -> str:
        v = v.strip().upper()
        if not SYMBOL.match(v):
            raise ValueError('Give a valid ticker.')
        return v

    @field_validator('expiry')
    @classmethod
    def check_expiry(cls, v: str) -> str:
        try:
            date.fromisoformat(v)
        except ValueError as error:
            raise ValueError('Expiry dates look like 2027-01-15.') from error
        return v


@router.post('/orders', status_code=201)
async def place(payload: OrderIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    acct = await account_for(user, db)
    await settle(user, acct, db)
    if expired(payload.expiry):
        raise HTTPException(422, 'That contract has expired.')
    open_book = book(await orders_for(user, acct, db))
    key = (payload.symbol, payload.kind, round(payload.strike, 2), payload.expiry)
    held = open_book.get(key)
    if payload.side == 'buy':
        if payload.expiry not in {d.isoformat() for d in expiries()}:
            raise HTTPException(422, 'Pick an expiry from the chain.')
        if round(payload.strike, 2) not in strikes((await prices([payload.symbol]))[0].get(payload.symbol, {}).get('last') or payload.strike, 30):
            raise HTTPException(422, 'Pick a strike from the chain.')
    elif not held or held['qty'] < payload.qty:
        have = held['qty'] if held else 0
        raise HTTPException(422, f'You hold {have} of these contracts. Writing (selling options you don’t own) isn’t available in practice mode.')
    quotes, errors = await prices([payload.symbol])
    S = quotes.get(payload.symbol, {}).get('last')
    if S is None:
        raise HTTPException(422, f'No price for {payload.symbol}, so the order can’t be filled. {errors.get(payload.symbol, "")}'.strip())
    sigma = await volatility(payload.symbol)
    q = quote(payload.kind, S, key[2], date.fromisoformat(payload.expiry), sigma)
    if payload.side == 'buy':
        price = q['ask']
        cost = cents(price * CONTRACT * payload.qty)
        if cost > acct.cash + 1e-6:
            raise HTTPException(422, f'Not enough cash: {payload.qty} contract{"s" if payload.qty != 1 else ""} at ${price:,.2f} cost ${cost:,.2f} '
                                     f'(${price:,.2f} × 100 shares each) and the options account has ${acct.cash:,.2f}.')
        acct.cash = cents(acct.cash - cost)
        pnl = None
    else:
        price = q['bid']
        avg = held['cost'] / held['qty']
        pnl = cents((price - avg) * CONTRACT * payload.qty)
        acct.cash = cents(acct.cash + price * CONTRACT * payload.qty)
    o = OptionOrder(user_id=user.id, epoch=acct.resets, symbol=payload.symbol, kind=payload.kind, strike=key[2], expiry=payload.expiry,
                    side=payload.side, qty=payload.qty, price=price, underlying=S, iv=sigma, realized_pnl=pnl, thesis=payload.thesis.strip())
    db.add(o)
    await db.commit()
    return {'order': order_out(o), **(await state(user, db))}


class ResetIn(BaseModel):
    starting_cash: float = CASH_CHOICES[0]

    @field_validator('starting_cash')
    @classmethod
    def check(cls, v: float) -> float:
        if v not in CASH_CHOICES:
            raise ValueError('Starting cash must be $10,000 or $25,000.')
        return v


@router.post('/reset')
async def reset(payload: ResetIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Start the options account over. Past trades are kept but no longer count."""
    acct = await account_for(user, db)
    acct.cash, acct.starting_cash, acct.resets = payload.starting_cash, payload.starting_cash, acct.resets + 1
    await db.commit()
    return await state(user, db)
