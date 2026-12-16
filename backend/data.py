"""Your data: download everything, and back up or restore the paper account and journal.

Backups are copies of the paper account and every order (with its journal entry) stored in the database.
One is taken automatically before anything that replaces that data: an account reset, a restore, an
import or starting a practice challenge. Restoring first backs up the current state, so it can be undone.
"""
import csv
import io
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.market import SYMBOL
from backend.models import (CoachCorrection, CoachEvent, LessonNote, WatchNote, ReplaySession, ReviewItem, ResearchNote, OptionOrder, OptionsAccount, ClassMember, Classroom, LessonCompletion, PaperAccount, PaperBackup, PaperOrder, PriceAlert, QuizResult, User,
                            UserSettings, WatchlistItem)

router = APIRouter(prefix='/api/data', tags=['your data'])

MAX_BACKUPS = 20
ORDER_FIELDS = ('symbol', 'side', 'qty', 'order_type', 'limit_price', 'status', 'status_note', 'fill_price', 'price_source', 'realized_pnl',
                'avg_cost', 'created_at', 'filled_at', 'account_epoch', 'setup', 'thesis', 'stop_price', 'target_price', 'confidence',
                'review', 'mistakes', 'grade', 'reviewed_at')
REASONS = {'manual': 'Saved by you', 'before-reset': 'Before an account reset', 'before-restore': 'Before restoring a backup',
           'before-import': 'Before importing a file', 'before-challenge': 'Before starting a challenge'}


def iso(v):
    return v.isoformat() if isinstance(v, datetime) else v


def order_dict(o: PaperOrder) -> dict:
    return {f: iso(getattr(o, f)) for f in ORDER_FIELDS}


def account_dict(a: PaperAccount | None) -> dict | None:
    if a is None:
        return None
    return {'cash': a.cash, 'starting_cash': a.starting_cash, 'resets': a.resets, 'created_at': iso(a.created_at), 'reset_at': iso(a.reset_at)}


async def paper_copy(user: User, db: AsyncSession) -> dict:
    account = await db.get(PaperAccount, user.id)
    orders = list(await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id).order_by(PaperOrder.id)))
    return {'account': account_dict(account), 'orders': [order_dict(o) for o in orders]}


async def save_backup(user: User, db: AsyncSession, reason: str, label: str = '') -> PaperBackup | None:
    """Store a copy of the paper account and orders. Skipped when there's nothing to keep. Doesn't commit."""
    data = await paper_copy(user, db)
    if data['account'] is None and not data['orders']:
        return None
    backup = PaperBackup(user_id=user.id, reason=reason, label=label[:80], order_count=len(data['orders']),
                         cash=(data['account'] or {}).get('cash') or 0, data=data)
    db.add(backup)
    await db.flush()
    # Keep the newest MAX_BACKUPS, dropping automatic ones before the user's own.
    rows = list(await db.scalars(select(PaperBackup).where(PaperBackup.user_id == user.id).order_by(PaperBackup.created_at.desc(), PaperBackup.id.desc())))
    extra = len(rows) - MAX_BACKUPS
    for old in sorted(rows[1:], key=lambda b: (b.reason == 'manual', b.created_at or datetime.min.replace(tzinfo=timezone.utc), b.id))[:max(0, extra)]:
        await db.delete(old)
    return backup


def parse_time(v) -> datetime | None:
    if not v:
        return None
    t = datetime.fromisoformat(str(v).replace('Z', '+00:00'))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


class OrderIn(BaseModel):
    symbol: str = Field(max_length=12)
    side: Literal['buy', 'sell']
    qty: int = Field(ge=1, le=10_000_000)
    order_type: Literal['market', 'limit', 'stop'] = 'market'
    limit_price: float | None = None
    status: Literal['pending', 'filled', 'cancelled', 'rejected']
    status_note: str = Field('', max_length=200)
    fill_price: float | None = None
    price_source: str = Field('', max_length=20)
    realized_pnl: float | None = None
    avg_cost: float | None = None
    created_at: str | None = None
    filled_at: str | None = None
    account_epoch: int = Field(0, ge=0, le=100_000)
    setup: str = Field('', max_length=30)
    thesis: str = Field('', max_length=1000)
    stop_price: float | None = None
    target_price: float | None = None
    confidence: int | None = Field(None, ge=1, le=5)
    review: str = Field('', max_length=2000)
    mistakes: list[str] = Field(default_factory=list, max_length=20)
    grade: int | None = Field(None, ge=1, le=5)
    reviewed_at: str | None = None

    @field_validator('symbol')
    @classmethod
    def valid_symbol(cls, v: str) -> str:
        v = v.strip().upper()
        if not SYMBOL.match(v):
            raise ValueError('Invalid symbol in file.')
        return v

    @field_validator('created_at', 'filled_at', 'reviewed_at')
    @classmethod
    def valid_time(cls, v):
        if v:
            parse_time(v)
        return v


class AccountIn(BaseModel):
    cash: float = Field(ge=0, le=1e12)
    starting_cash: float = Field(gt=0, le=1e12)
    resets: int = Field(0, ge=0, le=100_000)
    created_at: str | None = None
    reset_at: str | None = None


class PaperIn(BaseModel):
    account: AccountIn | None = None
    orders: list[OrderIn] = Field(default_factory=list, max_length=20_000)


async def replace_paper(user: User, db: AsyncSession, data: PaperIn) -> None:
    """Swap the user's paper account and orders for the given copy. New order ids are assigned."""
    await db.execute(delete(PaperOrder).where(PaperOrder.user_id == user.id))
    account = await db.get(PaperAccount, user.id)
    if data.account:
        if account is None:
            account = PaperAccount(user_id=user.id, cash=data.account.cash, starting_cash=data.account.starting_cash, resets=data.account.resets)
            db.add(account)
        account.cash, account.starting_cash, account.resets = data.account.cash, data.account.starting_cash, data.account.resets
        account.reset_at = parse_time(data.account.reset_at)
        if data.account.created_at:
            account.created_at = parse_time(data.account.created_at)
    for o in data.orders:
        fields = o.model_dump()
        for key in ('created_at', 'filled_at', 'reviewed_at'):
            fields[key] = parse_time(fields[key])
        if fields['created_at'] is None:
            fields.pop('created_at')
        db.add(PaperOrder(user_id=user.id, **fields))


# ---------- export ----------

@router.get('/export')
async def export_all(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Everything VANTIV stores about you, as one JSON file."""
    settings = await db.get(UserSettings, user.id)
    watch = await db.scalars(select(WatchlistItem).where(WatchlistItem.user_id == user.id).order_by(WatchlistItem.created_at))
    lessons = await db.scalars(select(LessonCompletion).where(LessonCompletion.user_id == user.id))
    quizzes = await db.scalars(select(QuizResult).where(QuizResult.user_id == user.id))
    alerts = await db.scalars(select(PriceAlert).where(PriceAlert.user_id == user.id))
    events = await db.scalars(select(CoachEvent).where(CoachEvent.user_id == user.id))
    corrections = await db.scalars(select(CoachCorrection).where(CoachCorrection.user_id == user.id))
    watch_notes = await db.scalars(select(WatchNote).where(WatchNote.user_id == user.id))
    lesson_notes = await db.scalars(select(LessonNote).where(LessonNote.user_id == user.id).order_by(LessonNote.created_at))
    replays = await db.scalars(select(ReplaySession).where(ReplaySession.user_id == user.id, ReplaySession.status == 'finished').order_by(ReplaySession.id))
    reviews = await db.scalars(select(ReviewItem).where(ReviewItem.user_id == user.id))
    research = await db.scalars(select(ResearchNote).where(ResearchNote.user_id == user.id))
    options_account = await db.get(OptionsAccount, user.id)
    option_orders = await db.scalars(select(OptionOrder).where(OptionOrder.user_id == user.id).order_by(OptionOrder.id))
    teaching = await db.scalars(select(Classroom).where(Classroom.owner_id == user.id))
    joined = await db.scalars(select(Classroom).join(ClassMember, ClassMember.class_id == Classroom.id).where(ClassMember.user_id == user.id))
    body = {
        'format': 'vantiv-export', 'version': 1, 'exported_at': datetime.now(timezone.utc).isoformat(),
        'profile': {'email': user.email, 'display_name': user.display_name, 'created_at': iso(user.created_at)},
        'settings': settings.data if settings else {},
        'watchlist': [{'symbol': w.symbol, 'company_name': w.company_name, 'added_at': iso(w.created_at)} for w in watch],
        'learning': {
            'completed': [{'lesson_id': c.lesson_id, 'completed_at': iso(c.completed_at)} for c in lessons],
            'quiz_results': [{'quiz_id': q.quiz_id, 'kind': q.kind, 'best': q.best_score, 'last': q.last_score, 'total': q.total,
                              'attempts': q.attempts, 'updated_at': iso(q.updated_at)} for q in quizzes],
        },
        'paper': await paper_copy(user, db),
        'alerts': [{'symbol': a.symbol, 'kind': a.kind, 'value': a.value, 'active': a.active, 'triggered_at': iso(a.triggered_at),
                    'triggered_price': a.triggered_price, 'message': a.message, 'created_at': iso(a.created_at)} for a in alerts],
        'watchlist_notes': [{'symbol': n.symbol, 'note': n.note, 'tags': n.tags or [], 'updated_at': iso(n.updated_at)} for n in watch_notes],
        'lesson_notes': [{'lesson_id': n.lesson_id, 'kind': n.kind, 'quote': n.quote, 'note': n.note, 'created_at': iso(n.created_at)} for n in lesson_notes],
        'replays': [{'symbol': r.symbol, 'blind': r.blind, 'result': r.result, 'trades': r.trades, 'finished_at': iso(r.finished_at)} for r in replays],
        'quiz_review': [{'question_id': r.question_id, 'box': r.box, 'misses': r.misses, 'due_at': iso(r.due_at), 'mastered_at': iso(r.mastered_at)} for r in reviews],
        'research_notes': [{'symbol': n.symbol, 'answers': n.answers, 'verdict': n.verdict, 'updated_at': iso(n.updated_at)} for n in research],
        'options': {'cash': options_account.cash if options_account else None, 'starting_cash': options_account.starting_cash if options_account else None,
                    'orders': [{'symbol': o.symbol, 'kind': o.kind, 'strike': o.strike, 'expiry': o.expiry, 'side': o.side, 'qty': o.qty, 'price': o.price,
                                'underlying': o.underlying, 'realized_pnl': o.realized_pnl, 'epoch': o.epoch, 'thesis': o.thesis, 'created_at': iso(o.created_at)} for o in option_orders]},
        'classes': {'teaching': [{'name': c.name, 'created_at': iso(c.created_at)} for c in teaching], 'joined': [{'name': c.name} for c in joined]},
        'coach_corrections': [{'order_id': c.order_id, 'code': c.code, 'reason': c.reason, 'note': c.note, 'created_at': iso(c.created_at)}
                              for c in corrections],
        'cooldown_prompts': [{'codes': e.codes, 'symbol': e.symbol, 'action': e.action, 'created_at': iso(e.created_at)} for e in events],
    }
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    import json
    return Response(json.dumps(body, indent=2), media_type='application/json',
                    headers={'Content-Disposition': f'attachment; filename="vantiv-export-{stamp}.json"', 'Cache-Control': 'no-store'})


def csv_safe(v) -> str:
    """Stop spreadsheet apps from treating a cell as a formula."""
    s = '' if v is None else str(v)
    return "'" + s if s[:1] in ('=', '+', '-', '@', '\t', '\r') and not s.replace('.', '', 1).lstrip('-').isdigit() else s


@router.get('/trades.csv')
async def export_trades(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Every filled trade with its journal entry, for a spreadsheet."""
    rows = await db.scalars(select(PaperOrder).where(PaperOrder.user_id == user.id, PaperOrder.status == 'filled').order_by(PaperOrder.filled_at, PaperOrder.id))
    out = io.StringIO()
    w = csv.writer(out)
    cols = ['filled_at', 'symbol', 'side', 'qty', 'fill_price', 'order_type', 'realized_pnl', 'avg_cost', 'account_epoch', 'setup', 'thesis',
            'stop_price', 'target_price', 'confidence', 'review', 'mistakes', 'grade', 'reviewed_at']
    w.writerow(cols)
    for o in rows:
        w.writerow([csv_safe(';'.join(o.mistakes or []) if c == 'mistakes' else iso(getattr(o, c))) for c in cols])
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    return Response('\ufeff' + out.getvalue(), media_type='text/csv; charset=utf-8',
                    headers={'Content-Disposition': f'attachment; filename="vantiv-trades-{stamp}.csv"', 'Cache-Control': 'no-store'})


# ---------- backups ----------

def backup_out(b: PaperBackup) -> dict:
    return {'id': b.id, 'reason': b.reason, 'reason_label': REASONS.get(b.reason, b.reason), 'label': b.label, 'orders': b.order_count,
            'cash': b.cash, 'created_at': b.created_at}


@router.get('/backups')
async def list_backups(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    rows = await db.scalars(select(PaperBackup).where(PaperBackup.user_id == user.id).order_by(PaperBackup.created_at.desc(), PaperBackup.id.desc()))
    return {'backups': [backup_out(b) for b in rows], 'limit': MAX_BACKUPS}


class BackupIn(BaseModel):
    label: str = Field('', max_length=80)


@router.post('/backups', status_code=201)
async def create_backup(payload: BackupIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    backup = await save_backup(user, db, 'manual', payload.label.strip())
    if backup is None:
        raise HTTPException(422, 'There’s nothing to back up yet. Place a paper trade first.')
    await db.commit()
    await db.refresh(backup)
    return backup_out(backup)


@router.post('/backups/{backup_id}/restore')
async def restore_backup(backup_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    backup = await db.get(PaperBackup, backup_id)
    if backup is None or backup.user_id != user.id:
        raise HTTPException(404, 'Backup not found.')
    data = PaperIn.model_validate(backup.data)
    undo = await save_backup(user, db, 'before-restore', f'Before restoring the backup from {backup.created_at:%b %d, %H:%M} UTC' if backup.created_at else '')
    await replace_paper(user, db, data)
    await db.commit()
    return {'restored': backup_out(backup), 'undo': backup_out(undo) if undo else None}


@router.delete('/backups/{backup_id}', status_code=204)
async def delete_backup(backup_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    backup = await db.get(PaperBackup, backup_id)
    if backup is None or backup.user_id != user.id:
        raise HTTPException(404, 'Backup not found.')
    await db.delete(backup)
    await db.commit()
    return Response(status_code=204)


class ImportIn(BaseModel):
    format: Literal['vantiv-export']
    version: int = Field(ge=1, le=1)
    paper: PaperIn
    watchlist: list[dict] = Field(default_factory=list, max_length=500)
    learning: dict = Field(default_factory=dict)


@router.post('/import')
async def import_file(payload: ImportIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Restore the paper account and journal from an export file. Watchlist symbols and completed lessons are added, never removed."""
    undo = await save_backup(user, db, 'before-import', 'Before importing a file')
    await replace_paper(user, db, payload.paper)
    have = {w for w in await db.scalars(select(WatchlistItem.symbol).where(WatchlistItem.user_id == user.id))}
    added_symbols = 0
    for item in payload.watchlist:
        symbol = str(item.get('symbol', '')).strip().upper()
        if SYMBOL.match(symbol) and symbol not in have and len(have) < 200:
            db.add(WatchlistItem(user_id=user.id, symbol=symbol, company_name=str(item.get('company_name', ''))[:120]))
            have.add(symbol)
            added_symbols += 1
    done = {c for c in await db.scalars(select(LessonCompletion.lesson_id).where(LessonCompletion.user_id == user.id))}
    added_lessons = 0
    for c in (payload.learning.get('completed') or [])[:500]:
        lesson_id = str((c or {}).get('lesson_id', ''))[:64]
        if lesson_id and lesson_id not in done and lesson_id.replace('-', '').isalnum():
            db.add(LessonCompletion(user_id=user.id, lesson_id=lesson_id))
            done.add(lesson_id)
            added_lessons += 1
    await db.commit()
    return {'orders': len(payload.paper.orders), 'watchlist_added': added_symbols, 'lessons_added': added_lessons,
            'undo': backup_out(undo) if undo else None}


@router.get('/summary')
async def summary(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    count = lambda model: select(func.count()).select_from(model).where(model.user_id == user.id)  # noqa: E731
    return {'orders': await db.scalar(count(PaperOrder)), 'backups': await db.scalar(count(PaperBackup)),
            'watchlist': await db.scalar(count(WatchlistItem)), 'lessons': await db.scalar(count(LessonCompletion))}
