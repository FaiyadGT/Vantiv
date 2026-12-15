"""Learning progress and preferences, saved to the signed-in user's account."""
import re
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from backend.auth import current_user
from backend.database import get_session
from backend.models import LessonCompletion, QuizResult, User, UserSettings

router = APIRouter(prefix='/api/progress', tags=['progress'])

ID = r'^[a-z0-9][a-z0-9-]{0,63}$'

# Only these preferences are stored, each with its allowed values.
ALLOWED_SETTINGS: dict[str, set[str]] = {
    'theme': {'system', 'light', 'dark'},
    'range': {'1D', '1W', '1M', '3M', '1Y', '5Y'},
    'learn_level': {'All', 'Beginner', 'Intermediate', 'Advanced'},
    'market_source': {'auto', 'yahoo', 'twelvedata', 'tiingo', 'sample'},
    # The getting-started guide: hidden or shown, and whether the chart step was read.
    'guide': {'shown', 'dismissed', 'finished'},
    'tour': {'done', 'skipped'},
    'guide_chart': {'done'},
    'guide_watch': {'done'},
    'learn_path': {'none', 'long-term', 'swing', 'options', 'research'},
}


class ResultIn(BaseModel):
    quiz_id: str = Field(pattern=ID)
    kind: Literal['lesson', 'section']
    score: int = Field(ge=0, le=100)
    total: int = Field(ge=1, le=100)


class ImportIn(BaseModel):
    """Progress kept in a browser before it was saved to accounts. Merged, never overwritten."""
    completed: list[str] = Field(default_factory=list, max_length=500)
    section_best: dict[str, int] = Field(default_factory=dict, max_length=100)


def now() -> datetime:
    return datetime.now(timezone.utc)


async def snapshot(user: User, db: AsyncSession) -> dict:
    completions = await db.scalars(select(LessonCompletion).where(LessonCompletion.user_id == user.id).order_by(LessonCompletion.completed_at))
    results = await db.scalars(select(QuizResult).where(QuizResult.user_id == user.id))
    prefs = await db.get(UserSettings, user.id)
    return {
        'completed': [{'lesson_id': c.lesson_id, 'completed_at': c.completed_at} for c in completions],
        'results': {r.quiz_id: {'kind': r.kind, 'best': r.best_score, 'last': r.last_score, 'total': r.total, 'attempts': r.attempts, 'updated_at': r.updated_at} for r in results},
        'settings': {k: v for k, v in (prefs.data if prefs else {}).items() if k != 'chart_layouts'},
        'chart_layouts': (prefs.data or {}).get('chart_layouts') if prefs else None,
    }


async def complete(user: User, lesson_id: str, db: AsyncSession) -> None:
    exists = await db.scalar(select(LessonCompletion.id).where(LessonCompletion.user_id == user.id, LessonCompletion.lesson_id == lesson_id))
    if exists is None:
        db.add(LessonCompletion(user_id=user.id, lesson_id=lesson_id))


async def save_result(user: User, quiz_id: str, kind: str, score: int, total: int, db: AsyncSession, *, count_attempt: bool = True) -> None:
    score = min(score, total)
    row = await db.scalar(select(QuizResult).where(QuizResult.user_id == user.id, QuizResult.quiz_id == quiz_id))
    if row is None:
        db.add(QuizResult(user_id=user.id, quiz_id=quiz_id, kind=kind, best_score=score, last_score=score, total=total, attempts=1, updated_at=now()))
        return
    row.best_score = max(row.best_score, score)
    if count_attempt:
        row.last_score, row.attempts = score, row.attempts + 1
    row.total, row.kind, row.updated_at = total, kind, now()


async def commit(db: AsyncSession) -> None:
    try:
        await db.commit()
    except IntegrityError:  # two tabs saved the same thing at once; the first one won
        await db.rollback()


@router.get('')
async def get_progress(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    return await snapshot(user, db)


@router.put('/lessons/{lesson_id}', status_code=204)
async def mark_complete(lesson_id: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    if not re.match(ID, lesson_id):
        raise HTTPException(status_code=422, detail='Invalid lesson id.')
    await complete(user, lesson_id, db)
    await commit(db)
    return Response(status_code=204)


@router.post('/results', status_code=204)
async def record_result(payload: ResultIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    await save_result(user, payload.quiz_id, payload.kind, payload.score, payload.total, db)
    await commit(db)
    return Response(status_code=204)


@router.patch('/settings')
async def update_settings(payload: dict[str, str], user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    bad = [k for k, v in payload.items() if k not in ALLOWED_SETTINGS or v not in ALLOWED_SETTINGS[k]]
    if bad:
        raise HTTPException(status_code=422, detail=f'Unsupported setting: {", ".join(bad)}.')
    row = await db.get(UserSettings, user.id)
    if row is None:
        row = UserSettings(user_id=user.id, data={})
        db.add(row)
    row.data = {**(row.data or {}), **payload}  # reassign so the JSON change is saved
    row.updated_at = now()
    await commit(db)
    return {k: v for k, v in row.data.items() if k != 'chart_layouts'}


class ChartLayout(BaseModel):
    range: Literal['1D', '1W', '1M', '3M', '1Y', '5Y'] = '1M'
    sma20: bool = False
    sma50: bool = False
    rsi: bool = False
    size: Literal['compact', 'standard', 'tall'] = 'standard'


class NamedLayout(ChartLayout):
    name: str = Field(min_length=1, max_length=40)


class ChartLayoutsIn(BaseModel):
    default: ChartLayout | None = None
    saved: list[NamedLayout] = Field(default_factory=list, max_length=6)


@router.put('/chart-layouts')
async def save_chart_layouts(payload: ChartLayoutsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Your default chart settings and up to six named layouts."""
    names = [l.name.strip().lower() for l in payload.saved]
    if len(set(names)) != len(names):
        raise HTTPException(status_code=422, detail='Each saved layout needs a different name.')
    row = await db.get(UserSettings, user.id)
    if row is None:
        row = UserSettings(user_id=user.id, data={})
        db.add(row)
    value = payload.model_dump()
    row.data = {**(row.data or {}), 'chart_layouts': value}
    row.updated_at = now()
    await commit(db)
    return value


@router.post('/import')
async def import_progress(payload: ImportIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    for lesson_id in dict.fromkeys(payload.completed):
        if re.match(ID, lesson_id):
            await complete(user, lesson_id, db)
    for topic_id, best in payload.section_best.items():
        if re.match(ID, topic_id) and 0 <= best <= 30:
            await save_result(user, topic_id, 'section', best, 30, db, count_attempt=False)
    await commit(db)
    return await snapshot(user, db)


@router.delete('', status_code=204)
async def reset_progress(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Clear lessons and scores. Preferences are kept."""
    for table in (LessonCompletion, QuizResult):
        await db.execute(delete(table).where(table.user_id == user.id))
    await db.commit()
    return Response(status_code=204)
