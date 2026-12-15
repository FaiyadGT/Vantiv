"""Notes the user keeps: why a symbol is on the watchlist (with tags), and bookmarks and saved passages from lessons."""
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user
from backend.database import get_session
from backend.market import SYMBOL
from backend.models import LessonNote, User, WatchNote

watch_router = APIRouter(prefix='/api/watchlist/notes', tags=['watchlist'])
lesson_router = APIRouter(prefix='/api/notes', tags=['lesson notes'])

TAG = re.compile(r'^[\w][\w &+./-]{0,23}$', re.UNICODE)
MAX_TAGS = 8
MAX_LESSON_NOTES = 500
LESSON_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,63}$')


def now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- watchlist notes and tags ----------

class WatchNoteIn(BaseModel):
    note: str = Field('', max_length=1000)
    tags: list[str] = Field(default_factory=list, max_length=MAX_TAGS)

    @field_validator('tags')
    @classmethod
    def clean_tags(cls, value: list[str]) -> list[str]:
        out: list[str] = []
        for tag in value:
            tag = ' '.join(tag.split()).strip()
            if not tag:
                continue
            if not TAG.match(tag):
                raise ValueError(f'“{tag[:30]}” isn’t a valid tag. Use up to 24 letters, numbers, spaces or - & + . /')
            if tag.lower() not in (t.lower() for t in out):
                out.append(tag)
        return out


def watch_out(n: WatchNote) -> dict:
    return {'note': n.note, 'tags': n.tags or [], 'updated_at': n.updated_at}


@watch_router.get('')
async def list_watch_notes(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    rows = list(await db.scalars(select(WatchNote).where(WatchNote.user_id == user.id)))
    tags = sorted({t.lower(): t for r in rows for t in (r.tags or [])}.values(), key=str.lower)
    return {'notes': {r.symbol: watch_out(r) for r in rows}, 'tags': tags}


@watch_router.put('/{symbol}')
async def save_watch_note(symbol: str, payload: WatchNoteIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    symbol = symbol.strip().upper()
    if not SYMBOL.match(symbol):
        raise HTTPException(422, 'Invalid symbol.')
    row = await db.scalar(select(WatchNote).where(WatchNote.user_id == user.id, WatchNote.symbol == symbol))
    if not payload.note.strip() and not payload.tags:
        if row is not None:
            await db.delete(row)
            await db.commit()
        return {'symbol': symbol, 'note': '', 'tags': [], 'updated_at': None}
    # Reuse the spelling of a tag already in use on another symbol, so "tech" and "Tech" stay one group.
    others = await db.scalars(select(WatchNote).where(WatchNote.user_id == user.id, WatchNote.symbol != symbol))
    known = {t.lower(): t for n in others for t in (n.tags or [])}
    tags = [known.get(t.lower(), t) for t in payload.tags]
    if row is None:
        row = WatchNote(user_id=user.id, symbol=symbol)
        db.add(row)
    row.note, row.tags, row.updated_at = payload.note.strip(), tags, now()
    await db.commit()
    return {'symbol': symbol, **watch_out(row)}


# ---------- lesson bookmarks and saved passages ----------

class LessonNoteIn(BaseModel):
    lesson_id: str
    kind: str = Field(pattern='^(bookmark|snippet)$')
    quote: str = Field('', max_length=1500)
    note: str = Field('', max_length=1000)

    @field_validator('lesson_id')
    @classmethod
    def valid_lesson(cls, value: str) -> str:
        if not LESSON_ID.match(value):
            raise ValueError('Invalid lesson.')
        return value


class LessonNotePatch(BaseModel):
    note: str = Field('', max_length=1000)


def lesson_out(n: LessonNote) -> dict:
    return {'id': n.id, 'lesson_id': n.lesson_id, 'kind': n.kind, 'quote': n.quote, 'note': n.note, 'created_at': n.created_at, 'updated_at': n.updated_at}


@lesson_router.get('')
async def list_lesson_notes(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    rows = await db.scalars(select(LessonNote).where(LessonNote.user_id == user.id).order_by(LessonNote.created_at.desc(), LessonNote.id.desc()))
    return {'notes': [lesson_out(n) for n in rows]}


@lesson_router.post('', status_code=201)
async def add_lesson_note(payload: LessonNoteIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    if payload.kind == 'snippet' and not payload.quote.strip():
        raise HTTPException(422, 'Select some text in the lesson to save it.')
    if payload.kind == 'bookmark':
        existing = await db.scalar(select(LessonNote).where(LessonNote.user_id == user.id, LessonNote.lesson_id == payload.lesson_id, LessonNote.kind == 'bookmark'))
        if existing is not None:
            return lesson_out(existing)
    count = await db.scalar(select(func.count()).select_from(LessonNote).where(LessonNote.user_id == user.id))
    if count >= MAX_LESSON_NOTES:
        raise HTTPException(422, f'You have {MAX_LESSON_NOTES} saved notes, the most allowed. Delete some to save more.')
    row = LessonNote(user_id=user.id, lesson_id=payload.lesson_id, kind=payload.kind, quote=' '.join(payload.quote.split()),
                     note=payload.note.strip(), updated_at=now())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return lesson_out(row)


async def owned(note_id: int, user: User, db: AsyncSession) -> LessonNote:
    row = await db.get(LessonNote, note_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(404, 'Note not found.')
    return row


@lesson_router.patch('/{note_id}')
async def edit_lesson_note(note_id: int, payload: LessonNotePatch, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    row = await owned(note_id, user, db)
    row.note, row.updated_at = payload.note.strip(), now()
    await db.commit()
    return lesson_out(row)


@lesson_router.delete('/{note_id}', status_code=204)
async def delete_lesson_note(note_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    row = await owned(note_id, user, db)
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)
