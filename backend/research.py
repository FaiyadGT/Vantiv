"""Company research: key numbers from Yahoo Finance, and the user's own research checklist per company."""
import time
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.config import settings
from backend.database import get_session
from backend.events import _session, crumb
from backend.market import BROWSER_UA, SYMBOL, TIMEOUT, YAHOO_INDEX, describe
from backend.models import ResearchNote, User

router = APIRouter(prefix='/api', tags=['research'])

TTL = 6 * 3600
_cache: dict[str, tuple[float, dict]] = {}
MODULES = 'price,summaryDetail,financialData,defaultKeyStatistics,assetProfile,quoteType'
QUESTIONS = ('business', 'customers', 'competition', 'advantage', 'growth', 'risks', 'valuation', 'sell_if')
VERDICTS = ('', 'watch', 'research', 'pass', 'own')
MAX_NOTES = 200


def raw(block: dict, key: str):
    v = (block or {}).get(key)
    if isinstance(v, dict):
        v = v.get('raw')
    return v if isinstance(v, (int, float)) and v == v else None


def shape(symbol: str, data: dict) -> dict:
    price, detail, fin, stats = data.get('price') or {}, data.get('summaryDetail') or {}, data.get('financialData') or {}, data.get('defaultKeyStatistics') or {}
    profile, qtype = data.get('assetProfile') or {}, data.get('quoteType') or {}
    summary = (profile.get('longBusinessSummary') or '').strip()
    return {
        'symbol': symbol, 'name': price.get('longName') or price.get('shortName') or qtype.get('longName') or symbol,
        'type': (qtype.get('quoteType') or price.get('quoteType') or '').lower() or None,
        'exchange': price.get('exchangeName'), 'currency': price.get('currency'),
        'sector': profile.get('sector'), 'industry': profile.get('industry'), 'employees': profile.get('fullTimeEmployees'),
        'website': profile.get('website'), 'country': profile.get('country'),
        'summary': summary[:1200] + ('…' if len(summary) > 1200 else ''),
        'price': raw(price, 'regularMarketPrice'), 'market_cap': raw(price, 'marketCap') or raw(detail, 'marketCap'),
        'pe': raw(detail, 'trailingPE'), 'forward_pe': raw(detail, 'forwardPE') or raw(stats, 'forwardPE'),
        'peg': raw(stats, 'pegRatio'), 'price_to_sales': raw(detail, 'priceToSalesTrailing12Months'), 'price_to_book': raw(stats, 'priceToBook'),
        'eps': raw(stats, 'trailingEps'), 'dividend_yield': raw(detail, 'dividendYield'), 'payout_ratio': raw(detail, 'payoutRatio'),
        'beta': raw(detail, 'beta') or raw(stats, 'beta'), 'week52_high': raw(detail, 'fiftyTwoWeekHigh'), 'week52_low': raw(detail, 'fiftyTwoWeekLow'),
        'revenue': raw(fin, 'totalRevenue'), 'revenue_growth': raw(fin, 'revenueGrowth'), 'earnings_growth': raw(fin, 'earningsGrowth'),
        'gross_margin': raw(fin, 'grossMargins'), 'operating_margin': raw(fin, 'operatingMargins'), 'profit_margin': raw(fin, 'profitMargins'),
        'roe': raw(fin, 'returnOnEquity'), 'debt_to_equity': raw(fin, 'debtToEquity'), 'current_ratio': raw(fin, 'currentRatio'),
        'free_cash_flow': raw(fin, 'freeCashflow'), 'total_cash': raw(fin, 'totalCash'), 'total_debt': raw(fin, 'totalDebt'),
        'expense_ratio': raw(detail, 'annualReportExpenseRatio') or raw(stats, 'annualReportExpenseRatio'),
        'total_assets': raw(detail, 'totalAssets') or raw(stats, 'totalAssets'),
        'source': 'Yahoo Finance', 'fetched_at': round(time.time()),
    }


async def fetch(symbol: str) -> dict:
    ticker = YAHOO_INDEX.get(symbol, symbol.replace('.', '-'))
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True, headers={'User-Agent': BROWSER_UA}) as client:
        for attempt in range(2):
            token = await crumb(client)
            r = await client.get(f'https://query2.finance.yahoo.com/v10/finance/quoteSummary/{ticker}', params={'modules': MODULES, 'crumb': token})
            if r.status_code == 401 and attempt == 0:
                _session.update(crumb=None, expires=0)
                continue
            if r.status_code == 404:
                raise HTTPException(404, f'Yahoo Finance has no company data for {symbol}.')
            r.raise_for_status()
            result = (r.json().get('quoteSummary') or {}).get('result') or []
            if not result:
                raise HTTPException(404, f'Yahoo Finance has no company data for {symbol}.')
            return shape(symbol, result[0])
    raise HTTPException(502, 'Yahoo Finance didn’t accept the request.')


@router.get('/market/fundamentals')
async def fundamentals(response: Response, symbol: str = Query(..., max_length=12), _: User = Depends(current_user)):
    """Valuation, growth, profitability and balance-sheet numbers for one company or fund."""
    symbol = symbol.strip().upper()
    if not SYMBOL.match(symbol):
        raise HTTPException(422, 'Give a valid ticker.')
    hit = _cache.get(symbol)
    if hit and hit[0] > time.monotonic():
        data = hit[1]
    else:
        if not settings.yahoo_enabled:
            raise HTTPException(503, 'Company data comes from Yahoo Finance, which is turned off on this server.')
        try:
            data = await fetch(symbol)
        except HTTPException:
            raise
        except Exception as error:  # noqa: BLE001
            raise HTTPException(502, f'Company data is unavailable right now ({describe(error)}).') from error
        _cache[symbol] = (time.monotonic() + TTL, data)
    response.headers['Cache-Control'] = 'private, max-age=1800'
    return data


# ---------- research checklist ----------

class ResearchIn(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)
    verdict: str = ''

    @field_validator('answers')
    @classmethod
    def check_answers(cls, v: dict[str, str]) -> dict[str, str]:
        out = {}
        for k, text in v.items():
            if k not in QUESTIONS:
                raise ValueError(f'Unknown checklist question: {k}')
            text = (text or '').strip()
            if len(text) > 2000:
                raise ValueError('Each answer can be up to 2,000 characters.')
            if text:
                out[k] = text
        return out

    @field_validator('verdict')
    @classmethod
    def check_verdict(cls, v: str) -> str:
        if v not in VERDICTS:
            raise ValueError('Unknown verdict.')
        return v


def note_out(n: ResearchNote) -> dict:
    return {'symbol': n.symbol, 'answers': n.answers or {}, 'verdict': n.verdict, 'updated_at': n.updated_at,
            'answered': len(n.answers or {}), 'total': len(QUESTIONS)}


@router.get('/research')
async def list_research(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    rows = await db.scalars(select(ResearchNote).where(ResearchNote.user_id == user.id).order_by(ResearchNote.updated_at.desc()))
    return {'notes': [note_out(n) for n in rows], 'questions': QUESTIONS}


@router.get('/research/{symbol}')
async def get_research(symbol: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    symbol = symbol.upper()
    n = await db.scalar(select(ResearchNote).where(ResearchNote.user_id == user.id, ResearchNote.symbol == symbol))
    return note_out(n) if n else {'symbol': symbol, 'answers': {}, 'verdict': '', 'updated_at': None, 'answered': 0, 'total': len(QUESTIONS)}


@router.put('/research/{symbol}')
async def save_research(symbol: str, payload: ResearchIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    symbol = symbol.upper()
    if not SYMBOL.match(symbol):
        raise HTTPException(422, 'Give a valid ticker.')
    n = await db.scalar(select(ResearchNote).where(ResearchNote.user_id == user.id, ResearchNote.symbol == symbol))
    if not payload.answers and not payload.verdict:
        if n:
            await db.delete(n)
            await db.commit()
        return {'symbol': symbol, 'answers': {}, 'verdict': '', 'updated_at': None, 'answered': 0, 'total': len(QUESTIONS)}
    if n is None:
        count = await db.scalar(select(func.count()).select_from(ResearchNote).where(ResearchNote.user_id == user.id)) or 0
        if count >= MAX_NOTES:
            raise HTTPException(422, f'You can keep research notes on up to {MAX_NOTES} companies. Clear one to add another.')
        n = ResearchNote(user_id=user.id, symbol=symbol)
        db.add(n)
    n.answers, n.verdict, n.updated_at = payload.answers, payload.verdict, datetime.now(timezone.utc)
    await db.commit()
    return note_out(n)
