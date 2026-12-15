"""In-app price alerts on any symbol: a price level, a day's move, RSI, or the 50-day moving average.

Alerts are checked on the server, against the same market data as everything else, whenever the app
asks for them (it polls about once a minute while open). Each alert fires once, records the price
and a plain-language message, and then waits until the user re-arms or deletes it.
"""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.market import SYMBOL, load
from backend.models import PriceAlert, User

router = APIRouter(prefix='/api/alerts', tags=['alerts'])

Kind = Literal['price_above', 'price_below', 'move_up', 'move_down', 'rsi_above', 'rsi_below', 'above_sma50', 'below_sma50']
MAX_ALERTS = 50
INDICATOR_KINDS = {'rsi_above', 'rsi_below', 'above_sma50', 'below_sma50'}


def sma(values: list[float], n: int) -> float | None:
    return sum(values[-n:]) / n if len(values) >= n else None


def rsi(values: list[float], n: int = 14) -> float | None:
    """Wilder's RSI on closing prices, the same method the charts use."""
    if len(values) <= n:
        return None
    gains = [max(0.0, b - a) for a, b in zip(values, values[1:])]
    losses = [max(0.0, a - b) for a, b in zip(values, values[1:])]
    avg_gain, avg_loss = sum(gains[:n]) / n, sum(losses[:n]) / n
    for g, l in zip(gains[n:], losses[n:]):
        avg_gain = (avg_gain * (n - 1) + g) / n
        avg_loss = (avg_loss * (n - 1) + l) / n
    if avg_loss == 0:
        return 100.0
    return 100 - 100 / (1 + avg_gain / avg_loss)


def money(v: float) -> str:
    return f'${v:,.2f}'


class AlertIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=12)
    kind: Kind
    value: float | None = None

    @model_validator(mode='after')
    def check(self):
        self.symbol = self.symbol.strip().upper()
        if not SYMBOL.match(self.symbol):
            raise ValueError('Enter a valid ticker.')
        v = self.value
        if self.kind in ('price_above', 'price_below') and not (v and 0 < v < 1_000_000):
            raise ValueError('Enter a price above zero.')
        if self.kind in ('move_up', 'move_down') and not (v and 0.1 <= v <= 100):
            raise ValueError('Enter a move between 0.1% and 100%.')
        if self.kind in ('rsi_above', 'rsi_below') and not (v and 1 <= v <= 99):
            raise ValueError('Enter an RSI level between 1 and 99.')
        if self.kind in ('above_sma50', 'below_sma50'):
            self.value = None
        return self


def out(a: PriceAlert) -> dict:
    return {'id': a.id, 'symbol': a.symbol, 'kind': a.kind, 'value': a.value, 'active': a.active, 'triggered_at': a.triggered_at,
            'triggered_price': a.triggered_price, 'message': a.message, 'seen': a.seen, 'created_at': a.created_at}


async def snapshot(symbols: set[str], indicators: set[str]) -> dict[str, dict]:
    """Latest price and day move for each symbol, plus RSI(14) and the 50-day average where an alert needs them."""
    data: dict[str, dict] = {}
    if not symbols:
        return data
    day, _ = await load(sorted(symbols), '1D', 'auto')
    for symbol, series in day.items():
        points = series['points']
        last = points[-1][1]
        base = series.get('prev_close') or points[0][1]
        data[symbol] = {'price': last, 'pct': (last - base) / base * 100 if base else 0.0, 'rsi': None, 'sma50': None, 'as_of': points[-1][0]}
    if indicators:
        daily, _ = await load(sorted(indicators), '3M', 'auto')
        for symbol, series in daily.items():
            closes = [v for _, v in series['points']]
            if symbol in data:
                closes[-1] = data[symbol]['price']  # today's daily bar can lag the 5-minute data
            entry = data.setdefault(symbol, {'price': closes[-1], 'pct': 0.0, 'as_of': series['points'][-1][0]})
            entry['rsi'] = rsi(closes)
            entry['sma50'] = sma(closes, 50)
    return data


def evaluate(alert: PriceAlert, q: dict) -> str | None:
    """A message if the alert's condition holds now, otherwise None."""
    price, pct, k, v = q['price'], q['pct'], alert.kind, alert.value
    if k == 'price_above' and price >= v:
        return f'{alert.symbol} is at {money(price)}, at or above your {money(v)} alert.'
    if k == 'price_below' and price <= v:
        return f'{alert.symbol} is at {money(price)}, at or below your {money(v)} alert.'
    if k == 'move_up' and pct >= v:
        return f'{alert.symbol} is up {pct:.2f}% today ({money(price)}), past your +{v:g}% alert.'
    if k == 'move_down' and pct <= -v:
        return f'{alert.symbol} is down {abs(pct):.2f}% today ({money(price)}), past your −{v:g}% alert.'
    r, avg = q.get('rsi'), q.get('sma50')
    if k == 'rsi_above' and r is not None and r >= v:
        return f'{alert.symbol} RSI(14) is {r:.0f}, at or above {v:g}. Often read as overbought.'
    if k == 'rsi_below' and r is not None and r <= v:
        return f'{alert.symbol} RSI(14) is {r:.0f}, at or below {v:g}. Often read as oversold.'
    if k == 'above_sma50' and avg is not None and price > avg:
        return f'{alert.symbol} ({money(price)}) is above its 50-day average ({money(avg)}).'
    if k == 'below_sma50' and avg is not None and price < avg:
        return f'{alert.symbol} ({money(price)}) is below its 50-day average ({money(avg)}).'
    return None


@router.get('')
async def list_alerts(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Every alert, after checking the active ones against current prices."""
    alerts = list(await db.scalars(select(PriceAlert).where(PriceAlert.user_id == user.id).order_by(PriceAlert.created_at.desc(), PriceAlert.id.desc())))
    active = [a for a in alerts if a.active]
    quotes = await snapshot({a.symbol for a in alerts}, {a.symbol for a in active if a.kind in INDICATOR_KINDS})
    fired = 0
    for alert in active:
        q = quotes.get(alert.symbol)
        message = evaluate(alert, q) if q else None
        if message:
            alert.active, alert.seen, alert.message = False, False, message
            alert.triggered_at, alert.triggered_price = datetime.now(timezone.utc), q['price']
            fired += 1
    if fired:
        await db.commit()
    return {'alerts': [out(a) for a in alerts], 'unseen': sum(1 for a in alerts if not a.seen), 'quotes': quotes}


@router.post('', status_code=201)
async def create_alert(payload: AlertIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    count = len(list(await db.scalars(select(PriceAlert.id).where(PriceAlert.user_id == user.id))))
    if count >= MAX_ALERTS:
        raise HTTPException(422, f'You can keep up to {MAX_ALERTS} alerts. Delete some first.')
    alert = PriceAlert(user_id=user.id, symbol=payload.symbol, kind=payload.kind, value=payload.value, active=True, seen=True)
    db.add(alert)
    await db.commit()
    await db.refresh(alert)
    return out(alert)


async def owned(alert_id: int, user: User, db: AsyncSession) -> PriceAlert:
    alert = await db.get(PriceAlert, alert_id)
    if alert is None or alert.user_id != user.id:
        raise HTTPException(404, 'Alert not found.')
    return alert


@router.delete('/{alert_id}', status_code=204)
async def delete_alert(alert_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    await db.delete(await owned(alert_id, user, db))
    await db.commit()
    return Response(status_code=204)


@router.post('/{alert_id}/rearm')
async def rearm_alert(alert_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    alert = await owned(alert_id, user, db)
    alert.active, alert.seen, alert.triggered_at, alert.triggered_price, alert.message = True, True, None, None, ''
    await db.commit()
    return out(alert)


@router.post('/seen', status_code=204)
async def mark_seen(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    await db.execute(update(PriceAlert).where(PriceAlert.user_id == user.id, PriceAlert.seen.is_(False)).values(seen=True))
    await db.commit()
    return Response(status_code=204)
