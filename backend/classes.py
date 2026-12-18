"""Classes: a teacher creates a class, students join with its code, and the teacher assigns lessons,
section tests and practice challenges and follows each student's progress.

Teachers see display names and learning progress only, never email addresses. Students can leave at any time.
"""
import re
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_user, full_account
from backend.challenges import CHALLENGES
from backend.database import get_session
from backend.models import Assignment, ChallengeRun, ClassMember, Classroom, LessonCompletion, PaperOrder, QuizResult, User

router = APIRouter(prefix='/api/classes', tags=['classes'])

ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'  # no 0/O, 1/I/L
MAX_TEACHING = 10
MAX_JOINED = 10
MAX_MEMBERS = 200
MAX_ASSIGNMENTS = 50
TEST_PASS = 24
REF = re.compile(r'^[a-z0-9][a-z0-9-]{0,63}$')
DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')


def new_code() -> str:
    return ''.join(secrets.choice(ALPHABET) for _ in range(8))


def name_of(u: User | None) -> str:
    if u is None:
        return 'Former member'
    return (u.display_name or '').strip() or 'Unnamed student'


class ClassIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)

    @field_validator('name')
    @classmethod
    def clean(cls, v: str) -> str:
        v = ' '.join(v.split())
        if not v:
            raise ValueError('Give the class a name.')
        return v


class JoinIn(BaseModel):
    code: str = Field(..., min_length=4, max_length=16)


class AssignmentIn(BaseModel):
    kind: Literal['lesson', 'test', 'challenge']
    ref: str = Field(..., max_length=64)
    note: str = Field('', max_length=300)
    due: str | None = None

    @field_validator('ref')
    @classmethod
    def check_ref(cls, v: str) -> str:
        if not REF.match(v):
            raise ValueError('Unknown item.')
        return v

    @field_validator('due')
    @classmethod
    def check_due(cls, v: str | None) -> str | None:
        if v in (None, ''):
            return None
        if not DATE.match(v):
            raise ValueError('Due dates look like 2027-01-31.')
        return v


def assignment_out(a: Assignment) -> dict:
    title = CHALLENGES[a.ref]['title'] if a.kind == 'challenge' and a.ref in CHALLENGES else None
    return {'id': a.id, 'kind': a.kind, 'ref': a.ref, 'title': title, 'note': a.note, 'due': a.due, 'created_at': a.created_at}


async def progress_for(user_ids: list[int], db: AsyncSession) -> dict[int, dict]:
    """What a teacher can see about each student: lessons, tests, challenges and journaling habits."""
    out: dict[int, dict] = {u: {'lessons': set(), 'tests': {}, 'challenges': {}, 'buys': 0, 'planned': 0, 'sells': 0, 'reviewed': 0} for u in user_ids}
    if not user_ids:
        return out
    for row in await db.execute(select(LessonCompletion.user_id, LessonCompletion.lesson_id).where(LessonCompletion.user_id.in_(user_ids))):
        out[row[0]]['lessons'].add(row[1])
    for row in await db.execute(select(QuizResult.user_id, QuizResult.quiz_id, QuizResult.best_score).where(QuizResult.user_id.in_(user_ids), QuizResult.kind == 'section')):
        out[row[0]]['tests'][row[1]] = row[2]
    for run in await db.scalars(select(ChallengeRun).where(ChallengeRun.user_id.in_(user_ids), ChallengeRun.status == 'finished')):
        prev = out[run.user_id]['challenges'].get(run.challenge_id)
        complete = bool((run.result or {}).get('complete'))
        out[run.user_id]['challenges'][run.challenge_id] = 'done' if complete or prev == 'done' else 'tried'
    for o in await db.scalars(select(PaperOrder).where(PaperOrder.user_id.in_(user_ids), PaperOrder.status == 'filled')):
        p = out[o.user_id]
        if o.side == 'buy':
            p['buys'] += 1
            p['planned'] += 1 if (o.thesis or '').strip() else 0
        else:
            p['sells'] += 1
            p['reviewed'] += 1 if o.reviewed_at else 0
    return out


def status_of(a: Assignment, p: dict) -> str:
    if a.kind == 'lesson':
        return 'done' if a.ref in p['lessons'] else 'todo'
    if a.kind == 'test':
        best = p['tests'].get(f'test-{a.ref}')
        return 'done' if best is not None and best >= TEST_PASS else 'tried' if best is not None else 'todo'
    return p['challenges'].get(a.ref, 'todo')


async def get_class(class_id: int, db: AsyncSession) -> Classroom:
    c = await db.get(Classroom, class_id)
    if c is None:
        raise HTTPException(404, 'Class not found.')
    return c


async def owned(class_id: int, user: User, db: AsyncSession) -> Classroom:
    c = await get_class(class_id, db)
    if c.owner_id != user.id:
        raise HTTPException(404, 'Class not found.')
    return c


async def member_count(class_id: int, db: AsyncSession) -> int:
    return await db.scalar(select(func.count()).select_from(ClassMember).where(ClassMember.class_id == class_id)) or 0


async def assignments_of(class_id: int, db: AsyncSession) -> list[Assignment]:
    return list(await db.scalars(select(Assignment).where(Assignment.class_id == class_id).order_by(Assignment.created_at, Assignment.id)))


async def student_view(c: Classroom, user: User, db: AsyncSession) -> dict:
    teacher = await db.get(User, c.owner_id)
    items = await assignments_of(c.id, db)
    p = (await progress_for([user.id], db))[user.id]
    return {'id': c.id, 'name': c.name, 'role': 'student', 'teacher': name_of(teacher), 'members': await member_count(c.id, db),
            'assignments': [{**assignment_out(a), 'status': status_of(a, p)} for a in items]}


@router.get('')
async def my_classes(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    teaching = list(await db.scalars(select(Classroom).where(Classroom.owner_id == user.id).order_by(Classroom.created_at)))
    joined_ids = [r for r in await db.scalars(select(ClassMember.class_id).where(ClassMember.user_id == user.id))]
    joined = list(await db.scalars(select(Classroom).where(Classroom.id.in_(joined_ids)).order_by(Classroom.name))) if joined_ids else []
    return {
        'teaching': [{'id': c.id, 'name': c.name, 'code': c.code, 'members': await member_count(c.id, db),
                      'assignments': len(await assignments_of(c.id, db)), 'created_at': c.created_at} for c in teaching],
        'joined': [await student_view(c, user, db) for c in joined],
        'challenges': [{'id': k, 'title': v['title']} for k, v in CHALLENGES.items()],
    }


@router.post('', status_code=201)
async def create_class(payload: ClassIn, user: User = Depends(full_account), db: AsyncSession = Depends(get_session)):
    count = await db.scalar(select(func.count()).select_from(Classroom).where(Classroom.owner_id == user.id)) or 0
    if count >= MAX_TEACHING:
        raise HTTPException(422, f'You can run up to {MAX_TEACHING} classes. Delete one to make another.')
    c = Classroom(owner_id=user.id, name=payload.name, code=new_code())
    db.add(c)
    await db.commit()
    return {'id': c.id, 'name': c.name, 'code': c.code, 'members': 0, 'assignments': 0, 'created_at': c.created_at}


@router.post('/join')
async def join(payload: JoinIn, user: User = Depends(full_account), db: AsyncSession = Depends(get_session)):
    code = re.sub(r'[\s-]', '', payload.code).upper()
    c = await db.scalar(select(Classroom).where(Classroom.code == code))
    if c is None:
        raise HTTPException(404, 'No class has that code. Check it with your teacher.')
    if c.owner_id == user.id:
        raise HTTPException(422, 'That’s your own class.')
    if await db.scalar(select(ClassMember).where(ClassMember.class_id == c.id, ClassMember.user_id == user.id)):
        return await student_view(c, user, db)
    joined = await db.scalar(select(func.count()).select_from(ClassMember).where(ClassMember.user_id == user.id)) or 0
    if joined >= MAX_JOINED:
        raise HTTPException(422, f'You can be in up to {MAX_JOINED} classes. Leave one to join another.')
    if await member_count(c.id, db) >= MAX_MEMBERS:
        raise HTTPException(422, 'This class is full.')
    db.add(ClassMember(class_id=c.id, user_id=user.id))
    await db.commit()
    return await student_view(c, user, db)


@router.get('/{class_id}')
async def class_detail(class_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    c = await get_class(class_id, db)
    if c.owner_id != user.id:
        if not await db.scalar(select(ClassMember).where(ClassMember.class_id == c.id, ClassMember.user_id == user.id)):
            raise HTTPException(404, 'Class not found.')
        return await student_view(c, user, db)
    members = list(await db.scalars(select(ClassMember).where(ClassMember.class_id == c.id).order_by(ClassMember.joined_at)))
    users = {u.id: u for u in await db.scalars(select(User).where(User.id.in_([m.user_id for m in members])))} if members else {}
    items = await assignments_of(c.id, db)
    progress = await progress_for([m.user_id for m in members], db)
    roster = []
    for m in members:
        p, u = progress[m.user_id], users.get(m.user_id)
        roster.append({
            'user_id': m.user_id, 'name': name_of(u), 'joined_at': m.joined_at, 'last_active': u.last_login_at if u else None,
            'lessons': len(p['lessons']), 'tests_passed': sum(1 for b in p['tests'].values() if b >= TEST_PASS),
            'challenges_done': sum(1 for s in p['challenges'].values() if s == 'done'),
            'closed_trades': p['sells'], 'planned_pct': round(p['planned'] / p['buys'] * 100) if p['buys'] else None,
            'reviewed_pct': round(p['reviewed'] / p['sells'] * 100) if p['sells'] else None,
            'assignments': {a.id: status_of(a, p) for a in items},
        })
    return {
        'id': c.id, 'name': c.name, 'role': 'teacher', 'code': c.code, 'created_at': c.created_at,
        'assignments': [{**assignment_out(a), 'done': sum(1 for r in roster if r['assignments'][a.id] == 'done')} for a in items],
        'roster': roster, 'challenges': [{'id': k, 'title': v['title']} for k, v in CHALLENGES.items()],
    }


@router.patch('/{class_id}')
async def rename(class_id: int, payload: ClassIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    c = await owned(class_id, user, db)
    c.name = payload.name
    await db.commit()
    return {'id': c.id, 'name': c.name}


@router.post('/{class_id}/code')
async def new_join_code(class_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """A fresh join code. The old one stops working; students already in the class stay."""
    c = await owned(class_id, user, db)
    c.code = new_code()
    await db.commit()
    return {'id': c.id, 'code': c.code}


@router.delete('/{class_id}', status_code=204)
async def delete_class(class_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    c = await owned(class_id, user, db)
    await db.execute(delete(Assignment).where(Assignment.class_id == c.id))
    await db.execute(delete(ClassMember).where(ClassMember.class_id == c.id))
    await db.delete(c)
    await db.commit()


@router.post('/{class_id}/leave', status_code=204)
async def leave(class_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    m = await db.scalar(select(ClassMember).where(ClassMember.class_id == class_id, ClassMember.user_id == user.id))
    if m is None:
        raise HTTPException(404, 'You’re not in that class.')
    await db.delete(m)
    await db.commit()


@router.delete('/{class_id}/members/{user_id}', status_code=204)
async def remove_member(class_id: int, user_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    c = await owned(class_id, user, db)
    m = await db.scalar(select(ClassMember).where(ClassMember.class_id == c.id, ClassMember.user_id == user_id))
    if m is None:
        raise HTTPException(404, 'That student isn’t in this class.')
    await db.delete(m)
    await db.commit()


@router.post('/{class_id}/assignments', status_code=201)
async def add_assignment(class_id: int, payload: AssignmentIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    c = await owned(class_id, user, db)
    if payload.kind == 'challenge' and payload.ref not in CHALLENGES:
        raise HTTPException(422, 'Unknown challenge.')
    items = await assignments_of(c.id, db)
    if len(items) >= MAX_ASSIGNMENTS:
        raise HTTPException(422, f'A class can have up to {MAX_ASSIGNMENTS} assignments.')
    if any(a.kind == payload.kind and a.ref == payload.ref for a in items):
        raise HTTPException(422, 'That’s already assigned to this class.')
    a = Assignment(class_id=c.id, kind=payload.kind, ref=payload.ref, note=payload.note.strip(), due=payload.due)
    db.add(a)
    await db.commit()
    return assignment_out(a)


@router.delete('/{class_id}/assignments/{assignment_id}', status_code=204)
async def remove_assignment(class_id: int, assignment_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    c = await owned(class_id, user, db)
    a = await db.get(Assignment, assignment_id)
    if a is None or a.class_id != c.id:
        raise HTTPException(404, 'Assignment not found.')
    await db.delete(a)
    await db.commit()


async def delete_user_classes(user_id: int, db: AsyncSession) -> None:
    """For account deletion: the classes they teach (with members and assignments) and their memberships."""
    owned_ids = list(await db.scalars(select(Classroom.id).where(Classroom.owner_id == user_id)))
    if owned_ids:
        await db.execute(delete(Assignment).where(Assignment.class_id.in_(owned_ids)))
        await db.execute(delete(ClassMember).where(ClassMember.class_id.in_(owned_ids)))
        await db.execute(delete(Classroom).where(Classroom.id.in_(owned_ids)))
    await db.execute(delete(ClassMember).where(ClassMember.user_id == user_id))

