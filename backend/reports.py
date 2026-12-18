"""Private practice reports to review with a teacher or mentor.

A report is a frozen copy of a journal period or a finished practice challenge. Anyone with its link can read it
until it expires or the owner deletes it; the link holds a random token, and only a hash of that token is stored.
Reports never include the owner's email, and written notes and the owner's name are included only if they choose.
"""
import hashlib
import secrets
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user, full_account
from backend.challenges import CHALLENGES
from backend.coach import analyse, apply_corrections
from backend.database import get_session
from backend.market import ET
from backend.models import ChallengeRun, CoachCorrection, PaperAccount, PaperOrder, PracticeReport, User

router = APIRouter(prefix='/api/reports', tags=['practice reports'])

MAX_REPORTS = 25


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def utc(dt: datetime | None) -> datetime | None:
    return None if dt is None else dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def iso(v):
    return v.isoformat() if isinstance(v, (datetime, date)) else v


class ReportIn(BaseModel):
    kind: str = Field(pattern='^(journal|challenge)$')
    start: date | None = None
    end: date | None = None
    run_id: int | None = None
    title: str = Field('', max_length=120)
    include_notes: bool = True
    include_name: bool = False
    days_valid: int = Field(30, ge=1, le=90)

    @model_validator(mode='after')
    def check(self):
        if self.kind == 'journal':
            if not self.start or not self.end:
                raise ValueError('Choose the start and end of the period.')
            if self.end < self.start:
                raise ValueError('The end date is before the start date.')
            if (self.end - self.start).days > 366:
                raise ValueError('A report can cover at most a year.')
        elif self.run_id is None:
            raise ValueError('Choose a finished challenge.')
        return self


def trade_row(o: PaperOrder, notes: bool) -> dict:
    return {
        'date': iso(o.filled_at), 'symbol': o.symbol, 'side': o.side, 'qty': o.qty, 'price': o.fill_price, 'order_type': o.order_type,
        'realized_pnl': o.realized_pnl, 'setup': o.setup, 'stop': o.stop_price, 'target': o.target_price, 'confidence': o.confidence,
        'mistakes': o.mistakes or [], 'grade': o.grade, 'reviewed': o.reviewed_at is not None,
        'thesis': o.thesis if notes else None, 'review': o.review if notes else None,
    }


async def journal_report(user: User, db: AsyncSession, p: ReportIn) -> dict:
    # The period is in New York days, like the rest of the app's market dates.
    lo = datetime.combine(p.start, datetime.min.time(), ET)
    hi = datetime.combine(p.end + timedelta(days=1), datetime.min.time(), ET)
    orders = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status != 'rejected')
                                   .order_by(PaperOrder.filled_at, PaperOrder.id)))
    inside = [o for o in orders if o.status == 'filled' and o.filled_at and lo <= utc(o.filled_at) < hi]
    buys = [o for o in inside if o.side == 'buy']
    sells = [o for o in inside if o.side == 'sell']
    wins = [o for o in sells if (o.realized_pnl or 0) > 0]
    losses = [o for o in sells if (o.realized_pnl or 0) < 0]
    account = await db.get(PaperAccount, user.id)
    reviews = analyse(orders, account.starting_cash if account else 100_000)
    apply_corrections(reviews, list(await db.scalars(select(CoachCorrection).where(CoachCorrection.user_id == user.id))))
    ids = {o.id for o in sells}
    coach = [{'symbol': t['symbol'], 'closed_at': iso(t['closed_at']), 'pnl': t['pnl'],
              'flags': [{'label': f['label'], 'detail': f['detail'], 'severity': f['severity']} for f in t['flags']],
              'corrected': [{'label': f['label'], 'reason': f['correction']['reason_label']} for f in t.get('corrected', [])],
              'positives': t['positives']} for t in reviews if t['order_id'] in ids]
    pct = lambda part, whole: round(len(part) / len(whole) * 100) if whole else None  # noqa: E731
    return {
        'period': {'start': p.start.isoformat(), 'end': p.end.isoformat()},
        'stats': {
            'fills': len(inside), 'entries': len(buys), 'closed': len(sells), 'wins': len(wins), 'losses': len(losses),
            'win_rate': pct(wins, [o for o in sells if o.realized_pnl]), 'realized': round(sum(o.realized_pnl or 0 for o in sells), 2),
            'planned_pct': pct([o for o in buys if o.thesis or o.setup], buys), 'stop_pct': pct([o for o in buys if o.stop_price], buys),
            'reviewed_pct': pct([o for o in sells if o.reviewed_at], sells),
        },
        'trades': [trade_row(o, p.include_notes) for o in inside],
        'coach': coach,
    }


async def challenge_report(user: User, db: AsyncSession, p: ReportIn) -> tuple[dict, str]:
    run = await db.get(ChallengeRun, p.run_id)
    if run is None or run.user_id != user.id or run.status != 'finished' or not run.result:
        raise HTTPException(404, 'Finished challenge not found.')
    spec = CHALLENGES[run.challenge_id]
    result = dict(run.result)
    if not p.include_notes:
        result['trades'] = [{**t, 'thesis': None} for t in result.get('trades', [])]
    return {'challenge': {'title': spec['title'], 'level': spec['level'], 'brief': spec['brief'], 'started_at': iso(run.started_at),
                          'ended_at': iso(run.ended_at)}, 'review': result}, spec['title']


def report_out(r: PracticeReport) -> dict:
    expired = utc(r.expires_at) <= datetime.now(timezone.utc)
    return {'id': r.id, 'kind': r.kind, 'title': r.title, 'created_at': r.created_at, 'expires_at': r.expires_at, 'views': r.views, 'expired': expired}


@router.post('', status_code=201)
async def create(payload: ReportIn, user: User = Depends(full_account), db: AsyncSession = Depends(get_session)):
    count = await db.scalar(select(func.count()).select_from(PracticeReport).where(PracticeReport.user_id == user.id))
    if count >= MAX_REPORTS:
        raise HTTPException(422, f'You have {MAX_REPORTS} reports. Delete an old one to make another.')
    if payload.kind == 'journal':
        body = await journal_report(user, db, payload)
        default = f'Journal: {payload.start:%b %d} – {payload.end:%b %d, %Y}'
    else:
        body, name = await challenge_report(user, db, payload)
        default = f'Practice challenge: {name}'
    title = payload.title.strip() or default
    data = {'kind': payload.kind, 'title': title, 'author': (user.display_name or None) if payload.include_name else None,
            'notes_included': payload.include_notes, 'created_at': datetime.now(timezone.utc).isoformat(), **body}
    token = secrets.token_urlsafe(24)
    row = PracticeReport(user_id=user.id, token_hash=digest(token), kind=payload.kind, title=title, data=data,
                         expires_at=datetime.now(timezone.utc) + timedelta(days=payload.days_valid))
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return {**report_out(row), 'token': token}


@router.get('')
async def list_reports(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    rows = await db.scalars(select(PracticeReport).where(PracticeReport.user_id == user.id).order_by(PracticeReport.created_at.desc(), PracticeReport.id.desc()))
    return {'reports': [report_out(r) for r in rows], 'limit': MAX_REPORTS}


@router.delete('/{report_id}', status_code=204)
async def delete_report(report_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    row = await db.get(PracticeReport, report_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(404, 'Report not found.')
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)


@router.get('/shared/{token}')
async def shared(token: str, response: Response, db: AsyncSession = Depends(get_session)):
    """Read a report from its private link. No sign-in needed."""
    private = {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer'}
    response.headers.update(private)
    row = await db.scalar(select(PracticeReport).where(PracticeReport.token_hash == digest(token[:64]))) if 16 <= len(token) <= 64 else None
    if row is None or utc(row.expires_at) <= datetime.now(timezone.utc):
        raise HTTPException(404, 'This report link has expired or been turned off.', headers=private)
    row.views += 1
    await db.commit()
    return {**row.data, 'expires_at': iso(row.expires_at)}
