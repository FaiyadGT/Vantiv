"""Admin-only routes: user list, sign-in activity and account controls."""
from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from backend.auth import now_utc, require_admin
from backend.database import get_session
from backend.models import AuthSession, LessonCompletion, LoginEvent, User, WatchlistItem
from backend.schemas import AdminStats, AdminUserRead, AdminUserUpdate, LoginEventRead

router = APIRouter(prefix='/api/admin', tags=['admin'], dependencies=[Depends(require_admin)])

def _active_sessions():
    return (select(func.count(AuthSession.id))
            .where(AuthSession.user_id == User.id, AuthSession.expires_at > now_utc())
            .correlate(User).scalar_subquery())

def _watchlist_count():
    return select(func.count(WatchlistItem.id)).where(WatchlistItem.user_id == User.id).correlate(User).scalar_subquery()

def _lessons_completed():
    return select(func.count(LessonCompletion.id)).where(LessonCompletion.user_id == User.id).correlate(User).scalar_subquery()

def _read(user: User, sessions: int, watchlist: int, lessons: int) -> AdminUserRead:
    return AdminUserRead(**{c: getattr(user, c) for c in ('id', 'email', 'display_name', 'is_admin', 'disabled', 'created_at', 'last_login_at')},
                         active_sessions=sessions, watchlist_count=watchlist, lessons_completed=lessons)

async def _user_row(db: AsyncSession, user_id: int) -> AdminUserRead:
    row = (await db.execute(select(User, _active_sessions(), _watchlist_count(), _lessons_completed()).where(User.id == user_id))).one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'User not found.')
    return _read(*row)

@router.get('/stats', response_model=AdminStats)
async def stats(db: AsyncSession = Depends(get_session)):
    now = now_utc()
    # Demo accounts are throwaway visitors, not people who signed up, so they're left out here and in the list.
    count = lambda *where: select(func.count()).select_from(User).where(~User.is_demo_row(), *where)  # noqa: E731
    events = lambda *where: select(func.count(LoginEvent.id)).where(LoginEvent.created_at >= now - timedelta(hours=24), *where)  # noqa: E731
    return AdminStats(
        users=await db.scalar(count()),
        admins=await db.scalar(count(User.is_admin)),
        disabled=await db.scalar(count(User.disabled)),
        signups_7d=await db.scalar(count(User.created_at >= now - timedelta(days=7))),
        logins_24h=await db.scalar(events(LoginEvent.kind == 'login', LoginEvent.success)),
        failed_logins_24h=await db.scalar(events(LoginEvent.kind == 'login', LoginEvent.success.is_(False))),
        active_sessions=await db.scalar(select(func.count(AuthSession.id)).join(User, User.id == AuthSession.user_id).where(AuthSession.expires_at > now, ~User.is_demo_row())),
    )

@router.get('/users', response_model=list[AdminUserRead])
async def list_users(q: str = Query('', max_length=254), db: AsyncSession = Depends(get_session)):
    # Every account, newest first. No cap: admins should always see everyone who signed up.
    query = select(User, _active_sessions(), _watchlist_count(), _lessons_completed()).where(~User.is_demo_row()).order_by(User.created_at.desc(), User.id.desc())
    if q.strip():
        term = f'%{q.strip().lower()}%'
        query = query.where(or_(func.lower(User.email).like(term), func.lower(User.display_name).like(term)))
    rows = (await db.execute(query)).all()
    return [_read(*row) for row in rows]

@router.get('/events', response_model=list[LoginEventRead])
async def list_events(
    user_id: int | None = None, failed: bool = False, limit: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_session),
):
    query = select(LoginEvent).order_by(LoginEvent.created_at.desc(), LoginEvent.id.desc()).limit(limit)
    if user_id is not None:
        query = query.where(LoginEvent.user_id == user_id)
    if failed:
        query = query.where(LoginEvent.success.is_(False))
    return list(await db.scalars(query))

@router.patch('/users/{user_id}', response_model=AdminUserRead)
async def update_user(user_id: int, payload: AdminUserUpdate, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_session)):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'User not found.')
    if user.id == admin.id and (payload.is_admin is False or payload.disabled is True):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'You can’t remove your own admin access or disable your own account.')
    if payload.is_admin is not None:
        user.is_admin = payload.is_admin
    if payload.disabled is not None:
        user.disabled = payload.disabled
        if payload.disabled:
            await db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    await db.commit()
    return await _user_row(db, user_id)

@router.post('/users/{user_id}/sign-out', response_model=AdminUserRead)
async def sign_out_everywhere(user_id: int, db: AsyncSession = Depends(get_session)):
    if await db.get(User, user_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'User not found.')
    await db.execute(delete(AuthSession).where(AuthSession.user_id == user_id))
    await db.commit()
    return await _user_row(db, user_id)
