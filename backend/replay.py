"""Market replay: trade through past daily prices one bar at a time, without seeing what comes next.

The whole window of prices is fetched when a replay starts and kept on the server; the browser only
ever receives the bars up to the current one, so there's no peeking ahead. Blind mode also hides the
ticker and the dates until the replay ends, so memory of what the stock did can't help either.
"""
import random
from datetime import datetime, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.market import BROWSER_UA, ET, SYMBOL, TIMEOUT, YAHOO_INDEX, load
from backend.models import ReplaySession, User

router = APIRouter(prefix='/api/replay', tags=['market replay'])

HISTORY = 120      # bars shown before the first trading day
MAX_DAYS = 120     # trading days in one replay
AFTER = 20         # bars revealed after the end, to show what happened next
CASH_CHOICES = (10_000.0, 25_000.0, 100_000.0)
# Liquid, well-known names with long histories, for "surprise me".
POOL = ('AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'NVDA', 'TSLA', 'JPM', 'V', 'KO', 'PEP', 'WMT', 'COST', 'DIS', 'NKE', 'MCD',
        'XOM', 'CVX', 'PFE', 'JNJ', 'HD', 'INTC', 'AMD', 'NFLX', 'BA', 'SPY', 'QQQ', 'IWM', 'DIA', 'XLE', 'XLF')


def now() -> datetime:
    return datetime.now(timezone.utc)


def cents(v: float) -> float:
    return round(v, 2)


async def daily_history(symbol: str) -> list[list[float]]:
    """About five years of daily closes, oldest first. Falls back to weekly bars from the market data service."""
    ticker = YAHOO_INDEX.get(symbol, symbol.replace('.', '-'))
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True, headers={'User-Agent': BROWSER_UA}) as client:
            r = await client.get(f'https://query1.finance.yahoo.com/v8/finance/chart/{ticker}', params={'range': '5y', 'interval': '1d'})
            r.raise_for_status()
            result = (r.json().get('chart') or {}).get('result') or []
            if result:
                times = result[0].get('timestamp') or []
                closes = ((result[0].get('indicators') or {}).get('quote') or [{}])[0].get('close') or []
                bars = [[int(t), round(float(c), 4)] for t, c in zip(times, closes) if c is not None and c == c and c > 0]
                if len(bars) >= HISTORY + MAX_DAYS + AFTER:
                    return bars
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        pass
    found, errors = await load([symbol], '5Y', 'auto')
    if symbol not in found:
        raise HTTPException(422, f'No price history for {symbol}. {errors.get(symbol, "")}'.strip())
    return [[int(t), float(v)] for t, v in found[symbol]['points']]


def fmt_date(ts: float) -> str:
    d = datetime.fromtimestamp(ts, ET)
    return f'{d:%b} {d.day}, {d.year}'


def equity(s: ReplaySession, price: float) -> float:
    return s.cash + s.qty * price


def view(s: ReplaySession) -> dict:
    """What the browser may see: bars up to the cursor (or a little past the end once finished)."""
    done = s.status != 'active'
    upto = min(len(s.bars) - 1, s.cursor + AFTER) if done and s.status == 'finished' else s.cursor
    hide = s.blind and not done
    bars = [{'i': i, 't': None if hide else int(t), 'v': v, 'after': i > s.cursor} for i, (t, v) in enumerate(s.bars[:upto + 1])]
    price = s.bars[s.cursor][1]
    return {
        'id': s.id, 'status': s.status, 'blind': s.blind, 'symbol': None if hide else s.symbol,
        'bars': bars, 'start': s.start, 'cursor': s.cursor, 'day': s.cursor - s.start + 1, 'max_days': MAX_DAYS,
        'date': None if hide else fmt_date(s.bars[s.cursor][0]), 'price': price,
        'cash': cents(s.cash), 'starting_cash': s.starting_cash, 'qty': s.qty,
        'avg_cost': round(s.cost / s.qty, 4) if s.qty else None, 'equity': cents(equity(s, price)),
        'trades': [{**t, 'date': None if hide else t.get('date')} for t in s.trades],
        'result': s.result, 'created_at': s.created_at,
    }


def summary(s: ReplaySession) -> dict:
    r = s.result or {}
    return {'id': s.id, 'symbol': s.symbol, 'blind': s.blind, 'status': s.status, 'pnl_pct': r.get('pnl_pct'), 'hold_pct': r.get('hold_pct'),
            'days': r.get('days'), 'trades': r.get('trades'), 'start_date': r.get('start_date'), 'end_date': r.get('end_date'),
            'finished_at': s.finished_at}


async def owned(session_id: int, user: User, db: AsyncSession) -> ReplaySession:
    s = await db.get(ReplaySession, session_id)
    if s is None or s.user_id != user.id:
        raise HTTPException(404, 'Replay not found.')
    return s


def finish(s: ReplaySession, status: str = 'finished') -> None:
    """Close out the position at the current bar and work out how it went next to simply holding."""
    price = s.bars[s.cursor][1]
    first = s.bars[s.start][1]
    curve, cash, qty = [], s.starting_cash, 0
    by_bar: dict[int, list[dict]] = {}
    for t in s.trades:
        by_bar.setdefault(t['bar'], []).append(t)
    for i in range(s.start, s.cursor + 1):
        for t in by_bar.get(i, []):
            if t['side'] == 'buy':
                cash -= t['qty'] * t['price']; qty += t['qty']
            else:
                cash += t['qty'] * t['price']; qty -= t['qty']
        curve.append(cash + qty * s.bars[i][1])
    peak, worst = curve[0] if curve else s.starting_cash, 0.0
    for v in curve:
        peak = max(peak, v)
        worst = min(worst, (v - peak) / peak * 100 if peak else 0)
    final = equity(s, price)
    sells = [t for t in s.trades if t['side'] == 'sell']
    s.result = {
        'final_equity': cents(final), 'pnl': cents(final - s.starting_cash), 'pnl_pct': round((final / s.starting_cash - 1) * 100, 2),
        'hold_pct': round((price / first - 1) * 100, 2), 'max_drawdown_pct': round(worst, 2), 'days': s.cursor - s.start + 1,
        'trades': len(s.trades), 'wins': sum(1 for t in sells if (t.get('pnl') or 0) > 0), 'losses': sum(1 for t in sells if (t.get('pnl') or 0) < 0),
        'open_qty': s.qty, 'symbol': s.symbol, 'start_date': fmt_date(s.bars[s.start][0]), 'end_date': fmt_date(s.bars[s.cursor][0]),
        'exposure_pct': round(sum(1 for i in range(len(curve)) if _held_at(s, s.start + i)) / max(1, len(curve)) * 100),
    }
    s.status, s.finished_at = status, now()


def _held_at(s: ReplaySession, bar: int) -> bool:
    qty = 0
    for t in s.trades:
        if t['bar'] <= bar:
            qty += t['qty'] if t['side'] == 'buy' else -t['qty']
    return qty > 0


class StartIn(BaseModel):
    symbol: str | None = Field(None, max_length=12)
    blind: bool = True
    cash: float = 10_000.0

    @field_validator('symbol')
    @classmethod
    def check_symbol(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        v = v.strip().upper()
        if not SYMBOL.match(v):
            raise ValueError('Enter a ticker like AAPL.')
        return v

    @field_validator('cash')
    @classmethod
    def check_cash(cls, v: float) -> float:
        if v not in CASH_CHOICES:
            raise ValueError('Starting cash must be $10,000, $25,000 or $100,000.')
        return v


class StepIn(BaseModel):
    count: int = Field(1, ge=1, le=20)


class TradeIn(BaseModel):
    side: Literal['buy', 'sell']
    qty: int = Field(..., ge=1, le=1_000_000)
    note: str = Field('', max_length=300)


@router.get('')
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    active = await db.scalar(select(ReplaySession).where(ReplaySession.user_id == user.id, ReplaySession.status == 'active')
                             .order_by(ReplaySession.id.desc()).limit(1))
    past = await db.scalars(select(ReplaySession).where(ReplaySession.user_id == user.id, ReplaySession.status == 'finished')
                            .order_by(ReplaySession.id.desc()).limit(20))
    return {'active': view(active) if active else None, 'history': [summary(s) for s in past],
            'cash_choices': CASH_CHOICES, 'max_days': MAX_DAYS, 'pool': POOL}


@router.post('', status_code=201)
async def start(payload: StartIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    symbol = payload.symbol or random.choice(POOL)
    bars = await daily_history(symbol)
    need = HISTORY + MAX_DAYS + AFTER
    if len(bars) < need:
        raise HTTPException(422, f'{symbol} doesn’t have enough price history for a replay (needs about a year).')
    first = random.randint(HISTORY, len(bars) - MAX_DAYS - AFTER)
    window = bars[first - HISTORY:first + MAX_DAYS + AFTER]
    # One replay at a time: starting another ends the one in progress without a result.
    for old in await db.scalars(select(ReplaySession).where(ReplaySession.user_id == user.id, ReplaySession.status == 'active')):
        old.status, old.finished_at = 'abandoned', now()
    s = ReplaySession(user_id=user.id, symbol=symbol, blind=payload.blind, bars=window, start=HISTORY, cursor=HISTORY,
                      cash=payload.cash, starting_cash=payload.cash, qty=0, cost=0.0, trades=[], status='active')
    db.add(s)
    await db.commit()
    return view(s)


@router.get('/{session_id}')
async def get_replay(session_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    return view(await owned(session_id, user, db))


@router.post('/{session_id}/step')
async def step(session_id: int, payload: StepIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    s = await owned(session_id, user, db)
    if s.status != 'active':
        raise HTTPException(409, 'This replay has ended.')
    s.cursor = min(s.start + MAX_DAYS - 1, s.cursor + payload.count)
    if s.cursor >= s.start + MAX_DAYS - 1:
        finish(s)
    await db.commit()
    return view(s)


@router.post('/{session_id}/trade')
async def trade(session_id: int, payload: TradeIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    s = await owned(session_id, user, db)
    if s.status != 'active':
        raise HTTPException(409, 'This replay has ended.')
    price = s.bars[s.cursor][1]
    entry = {'bar': s.cursor, 'day': s.cursor - s.start + 1, 'side': payload.side, 'qty': payload.qty, 'price': price,
             'date': fmt_date(s.bars[s.cursor][0]), 'note': payload.note.strip(), 'pnl': None}
    if payload.side == 'buy':
        cost = payload.qty * price
        if cost > s.cash + 1e-6:
            raise HTTPException(422, f'Not enough cash: {payload.qty} shares at ${price:,.2f} cost ${cost:,.2f} and you have ${s.cash:,.2f}.')
        s.cash -= cost
        s.qty += payload.qty
        s.cost += cost
    else:
        if payload.qty > s.qty:
            raise HTTPException(422, f'You hold {s.qty} share{"s" if s.qty != 1 else ""}; short selling isn’t available in replays.')
        avg = s.cost / s.qty
        entry['pnl'] = cents((price - avg) * payload.qty)
        s.cash += payload.qty * price
        s.cost -= avg * payload.qty
        s.qty -= payload.qty
        if s.qty == 0:
            s.cost = 0.0
    s.trades = [*s.trades, entry]
    await db.commit()
    return view(s)


@router.post('/{session_id}/finish')
async def finish_replay(session_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    s = await owned(session_id, user, db)
    if s.status != 'active':
        raise HTTPException(409, 'This replay has already ended.')
    finish(s)
    await db.commit()
    return view(s)
