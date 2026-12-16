"""Spaced review of quiz mistakes.

A question answered wrong comes back the next day. Each right answer pushes it further out
(3, 7, 16 and 35 days); a wrong answer starts it over. After five right answers in a row it's mastered.
The questions themselves live in the frontend; the server only keeps their ids and the schedule.
"""
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.models import ReviewItem, User

router = APIRouter(prefix='/api/review', tags=['quiz review'])

INTERVALS = (1, 3, 7, 16, 35)  # days until the next review, by box
MASTERED = len(INTERVALS)
QUESTION_ID = re.compile(r'^[a-z0-9-]{1,64}:[a-z0-9]{4,12}$')
MAX_ITEMS = 2000


def now() -> datetime:
    return datetime.now(timezone.utc)


def utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def out(r: ReviewItem) -> dict:
    return {'question_id': r.question_id, 'lesson_id': r.lesson_id, 'box': r.box, 'misses': r.misses,
            'due_at': utc(r.due_at).isoformat(), 'mastered': r.mastered_at is not None}


class Missed(BaseModel):
    question_id: str

    @field_validator('question_id')
    @classmethod
    def check(cls, v: str) -> str:
        if not QUESTION_ID.match(v):
            raise ValueError('Unknown question id.')
        return v


class MissedIn(BaseModel):
    items: list[Missed] = Field(..., min_length=1, max_length=60)


class AnswerIn(BaseModel):
    correct: bool


@router.get('')
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Questions due now, plus counts of what's coming up and what's mastered."""
    items = list(await db.scalars(select(ReviewItem).where(ReviewItem.user_id == user.id)))
    t = now()
    learning = [r for r in items if r.mastered_at is None]
    due = sorted((r for r in learning if utc(r.due_at) <= t), key=lambda r: (r.box, utc(r.due_at)))
    upcoming = sorted((r for r in learning if utc(r.due_at) > t), key=lambda r: utc(r.due_at))
    return {
        'due': [out(r) for r in due], 'upcoming': [out(r) for r in upcoming[:50]],
        'counts': {'due': len(due), 'learning': len(learning), 'mastered': len(items) - len(learning),
                   'next_due_at': utc(upcoming[0].due_at).isoformat() if upcoming else None},
    }


@router.post('/missed')
async def record_missed(payload: MissedIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Add wrong answers from a quiz. A question already being reviewed starts over."""
    t = now()
    ids = list(dict.fromkeys(i.question_id for i in payload.items))
    existing = {r.question_id: r for r in await db.scalars(select(ReviewItem).where(ReviewItem.user_id == user.id, ReviewItem.question_id.in_(ids)))}
    total = await db.scalar(select(func.count()).select_from(ReviewItem).where(ReviewItem.user_id == user.id)) or 0
    added = 0
    for qid in ids:
        r = existing.get(qid)
        if r:
            r.box, r.misses, r.mastered_at = 0, r.misses + 1, None
            r.due_at, r.updated_at = t + timedelta(days=INTERVALS[0]), t
        elif total + added < MAX_ITEMS:
            db.add(ReviewItem(user_id=user.id, question_id=qid, lesson_id=qid.split(':')[0], box=0, misses=1,
                              due_at=t + timedelta(days=INTERVALS[0]), updated_at=t))
            added += 1
    await db.commit()
    return {'added': added, 'reset': len([q for q in ids if q in existing])}


@router.post('/{question_id}')
async def answer(question_id: str, payload: AnswerIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """Record a review answer and schedule the next one."""
    r = await db.scalar(select(ReviewItem).where(ReviewItem.user_id == user.id, ReviewItem.question_id == question_id))
    if r is None:
        raise HTTPException(404, 'That question isn’t in your review list.')
    t = now()
    if payload.correct:
        r.box = min(MASTERED, r.box + 1)
        if r.box >= MASTERED:
            r.mastered_at = t
        else:
            r.due_at = t + timedelta(days=INTERVALS[r.box])
    else:
        r.box, r.misses, r.mastered_at = 0, r.misses + 1, None
        r.due_at = t + timedelta(days=INTERVALS[0])
    r.updated_at = t
    await db.commit()
    return out(r)


@router.delete('/{question_id}', status_code=204)
async def remove(question_id: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    r = await db.scalar(select(ReviewItem).where(ReviewItem.user_id == user.id, ReviewItem.question_id == question_id))
    if r is None:
        raise HTTPException(404, 'That question isn’t in your review list.')
    await db.delete(r)
    await db.commit()
