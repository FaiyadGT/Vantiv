"""How the paper account has done against simply buying an index fund with the same money on the same day.

The account's value is rebuilt for each trading day from its filled orders and that day's closing prices.
Both sides use price return only: dividends aren't added to either, and cash earns no interest.
"""
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.market import ET, load
from backend.models import User
from backend.paper import account_for, filled_orders

router = APIRouter(prefix='/api/paper', tags=['paper trading'])

BENCHMARKS = {'SPY': 'S&P 500 (SPY)', 'QQQ': 'Nasdaq-100 (QQQ)', 'VTI': 'US total market (VTI)', 'DIA': 'Dow Jones (DIA)'}
YIELDS = {'SPY': 1.2, 'QQQ': 0.6, 'VTI': 1.3, 'DIA': 1.6}  # rough trailing dividend yields, % a year, for the explanation only


def et_day(seconds: float) -> date:
    return datetime.fromtimestamp(seconds, ET).date()


def aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def drawdown(values: list[float]) -> float:
    peak, worst = values[0], 0.0
    for v in values:
        peak = max(peak, v)
        worst = min(worst, v / peak - 1)
    return worst * 100


@router.get('/performance')
async def performance(benchmark: str = Query('SPY'), user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Daily account value since the last reset next to the benchmark bought with the same starting cash."""
    benchmark = benchmark.upper() if benchmark.upper() in BENCHMARKS else 'SPY'
    account = await account_for(user, db)
    await db.refresh(account)
    start = aware(account.reset_at or account.created_at or datetime.now(timezone.utc)).astimezone(ET).date()
    orders = [o for o in await filled_orders(user, account, db) if o.filled_at and o.fill_price]
    orders.sort(key=lambda o: (aware(o.filled_at), o.id))
    meta = {'benchmark': benchmark, 'benchmark_name': BENCHMARKS[benchmark], 'benchmarks': BENCHMARKS, 'start': start.isoformat(),
            'starting_cash': account.starting_cash, 'yield_pct': YIELDS[benchmark]}

    days_old = (datetime.now(ET).date() - start).days
    rng = '1Y' if days_old <= 360 else '5Y'
    symbols = sorted({o.symbol for o in orders} | {benchmark})
    found, errors = await load(symbols, rng, 'auto')
    bench = found.get(benchmark)
    if bench is None:
        return {**meta, 'ready': False, 'message': f'No price history for {benchmark} right now. {errors.get(benchmark, "")}'.strip()}

    # Closing price per day per symbol.
    closes: dict[str, dict[date, float]] = {s: {et_day(t): v for t, v in d['points']} for s, d in found.items()}
    days = sorted(d for d in closes[benchmark] if d >= start)
    if len(days) < 2:
        return {**meta, 'ready': False, 'message': 'The comparison needs at least two trading days since the account was started or reset. Check back after the next close.'}
    weekly = rng == '5Y'

    missing = sorted({o.symbol for o in orders} - set(found))
    cash, qty, last_px = account.starting_cash, {}, {}
    i = 0
    series = []
    bench_shares = account.starting_cash / closes[benchmark][days[0]]
    for day in days:
        while i < len(orders) and aware(orders[i].filled_at).astimezone(ET).date() <= day:
            o = orders[i]
            signed = o.qty if o.side == 'buy' else -o.qty
            cash -= signed * o.fill_price
            qty[o.symbol] = qty.get(o.symbol, 0) + signed
            last_px.setdefault(o.symbol, o.fill_price)
            i += 1
        value = cash
        for symbol, q in qty.items():
            if not q:
                continue
            px = closes.get(symbol, {}).get(day)
            if px is not None:
                last_px[symbol] = px
            value += q * last_px.get(symbol, 0)
        series.append({'date': day.isoformat(), 'account': round(value, 2), 'benchmark': round(bench_shares * closes[benchmark][day], 2)})

    acct_vals = [p['account'] for p in series]
    bench_vals = [p['benchmark'] for p in series]
    acct_ret = (acct_vals[-1] / account.starting_cash - 1) * 100
    bench_ret = (bench_vals[-1] / account.starting_cash - 1) * 100
    span_years = max((days[-1] - days[0]).days, 1) / 365.25
    return {
        **meta, 'ready': True, 'weekly': weekly, 'series': series, 'missing': missing,
        'account_return_pct': round(acct_ret, 2), 'benchmark_return_pct': round(bench_ret, 2), 'difference_pct': round(acct_ret - bench_ret, 2),
        'account_drawdown_pct': round(drawdown(acct_vals), 2), 'benchmark_drawdown_pct': round(drawdown(bench_vals), 2),
        'dividends_missed_pct': round(YIELDS[benchmark] * span_years, 2),
        'trades': len(orders), 'source': bench['source'],
    }
