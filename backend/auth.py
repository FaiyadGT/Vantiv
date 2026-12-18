"""Account routes: sign up, sign in, sign out, profile, password, activity and account deletion.

Sessions use an opaque random token in an httpOnly, SameSite=Lax cookie. The database
stores only a SHA-256 hash of each token, so a leaked database cannot be used to sign in.
Every sign-up, sign-in attempt, sign-out and password change is recorded in `login_events`.
"""
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool
from backend.config import settings
from backend.database import get_session
from backend.models import DEMO_DOMAIN, AuthSession, ChallengeRun, LessonNote, PracticeReport, WatchNote, ReplaySession, ReviewItem, ResearchNote, PushSubscription, OptionOrder, OptionsAccount, CoachCorrection, CoachEvent, LessonCompletion, PaperBackup, PriceAlert, LoginEvent, PaperAccount, PaperOrder, PasswordReset, QuizResult, User, UserSettings, WatchlistItem
from backend.schemas import AccountDelete, LoginEventRead, LoginRequest, PasswordChange, ProfileUpdate, RegisterRequest, UserRead
from backend.security import (
    DUMMY_HASH, hash_password, hash_token, login_limiter_account, login_limiter_ip, new_session_token, verify_password,
)

COOKIE_NAME = 'vantiv_session'
router = APIRouter(prefix='/api/auth', tags=['auth'])

def now_utc() -> datetime:
    return datetime.now(timezone.utc)

def _aware(value: datetime) -> datetime:
    # SQLite returns naive datetimes; treat them as UTC.
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)

def client_ip(request: Request) -> str:
    forwarded = request.headers.get('x-real-ip') if settings.trust_proxy_headers else None
    return forwarded or (request.client.host if request.client else 'unknown')

def record(db: AsyncSession, request: Request, kind: str, email: str, *, user: User | None = None, success: bool = True, detail: str = '') -> None:
    """Queues an account event; it is saved with the caller's next commit."""
    db.add(LoginEvent(
        user_id=user.id if user else None, email=email, kind=kind, success=success, detail=detail,
        ip=client_ip(request)[:64], user_agent=request.headers.get('user-agent', '')[:255],
    ))

async def _start_session(db: AsyncSession, user: User, response: Response, lifetime: timedelta | None = None) -> None:
    token = new_session_token()
    lifetime = lifetime or timedelta(days=settings.session_days)
    db.add(AuthSession(token_hash=hash_token(token), user_id=user.id, expires_at=now_utc() + lifetime))
    user.last_login_at = now_utc()
    await db.commit()
    await db.refresh(user)
    response.set_cookie(
        COOKIE_NAME, token, max_age=int(lifetime.total_seconds()), httponly=True,
        secure=settings.cookie_secure, samesite='lax', path='/',
    )

def _clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path='/', httponly=True, secure=settings.cookie_secure, samesite='lax')

async def _session_for(request: Request, db: AsyncSession) -> AuthSession | None:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    row = await db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    if row is None:
        return None
    if _aware(row.expires_at) <= now_utc():
        await db.delete(row)
        await db.commit()
        return None
    return row

async def current_user(request: Request, db: AsyncSession = Depends(get_session)) -> User:
    row = await _session_for(request, db)
    user = await db.get(User, row.user_id) if row else None
    if user is None or user.disabled:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, 'Sign in to continue.')
    return user

async def full_account(user: User = Depends(current_user)) -> User:
    """For things that reach other people or outlive the visit, which a throwaway demo account can't do."""
    if user.is_demo:
        raise HTTPException(status.HTTP_403_FORBIDDEN, 'This isn’t available in the demo. Create a free account to use it.')
    return user

async def purge_users(db: AsyncSession, ids: list[int]) -> None:
    """Delete accounts and everything that belongs to them. The caller commits."""
    if not ids:
        return
    from backend.classes import delete_user_classes
    for user_id in ids:
        await delete_user_classes(user_id, db)
    for table in (WatchlistItem, AuthSession, LoginEvent, LessonCompletion, QuizResult, UserSettings, PasswordReset, CoachEvent, PriceAlert, PaperBackup, CoachCorrection, ChallengeRun, WatchNote, LessonNote, PracticeReport,
                  ReplaySession, ReviewItem, ResearchNote, PushSubscription, OptionOrder, OptionsAccount, PaperOrder, PaperAccount):
        await db.execute(delete(table).where(table.user_id.in_(ids)))
    await db.execute(delete(User).where(User.id.in_(ids)))

async def require_admin(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, 'Admin access required.')
    return user

@router.post('/register', response_model=UserRead, status_code=201)
async def register(payload: RegisterRequest, request: Request, response: Response, db: AsyncSession = Depends(get_session)):
    if payload.email.endswith(f'@{DEMO_DOMAIN}'):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, 'That email address is reserved for demo accounts. Use your own.')
    user = User(email=payload.email, password_hash=await run_in_threadpool(hash_password, payload.password), display_name=payload.display_name.strip())
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, 'An account with that email already exists. Try signing in.') from error
    record(db, request, 'signup', user.email, user=user)
    await _start_session(db, user, response)
    return user

@router.post('/login', response_model=UserRead)
async def login(payload: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_session)):
    ip = client_ip(request)
    if login_limiter_account.blocked(payload.email) or login_limiter_ip.blocked(ip):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, 'Too many sign-in attempts. Wait 15 minutes and try again.')
    user = await db.scalar(select(User).where(User.email == payload.email))
    valid = await run_in_threadpool(verify_password, payload.password, user.password_hash if user else DUMMY_HASH)
    if user is None or not valid:
        login_limiter_account.fail(payload.email)
        login_limiter_ip.fail(ip)
        record(db, request, 'login', payload.email[:254], user=user, success=False, detail='bad_password' if user else 'unknown_email')
        await db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, 'Email or password is incorrect.')
    if user.disabled:
        record(db, request, 'login', user.email, user=user, success=False, detail='disabled')
        await db.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, 'This account has been disabled. Contact an administrator.')
    login_limiter_account.reset(payload.email)
    if not user.is_admin and user.email in {e.strip().lower() for e in settings.admin_emails.split(',') if e.strip()}:
        user.is_admin = True  # promoted from ADMIN_EMAILS after a correct password
    record(db, request, 'login', user.email, user=user)
    await _start_session(db, user, response)
    return user

@router.post('/logout', status_code=204)
async def logout(request: Request, db: AsyncSession = Depends(get_session)):
    row = await _session_for(request, db)
    if row is not None:
        user = await db.get(User, row.user_id)
        if user and user.is_demo:
            await purge_users(db, [user.id])  # nothing in a demo is worth keeping, and nobody can get back in
        else:
            if user:
                record(db, request, 'logout', user.email, user=user)
            await db.delete(row)
        await db.commit()
    response = Response(status_code=204)
    _clear_cookie(response)
    return response

@router.get('/me', response_model=UserRead)
async def me(user: User = Depends(current_user)):
    return user

@router.patch('/me', response_model=UserRead)
async def update_profile(payload: ProfileUpdate, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    user.display_name = payload.display_name.strip()
    await db.commit()
    await db.refresh(user)
    return user

@router.get('/activity', response_model=list[LoginEventRead])
async def my_activity(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    """The signed-in user's own recent account events, newest first."""
    query = select(LoginEvent).where(LoginEvent.user_id == user.id).order_by(LoginEvent.created_at.desc(), LoginEvent.id.desc()).limit(20)
    return list(await db.scalars(query))

@router.post('/password', status_code=204)
async def change_password(payload: PasswordChange, request: Request, user: User = Depends(full_account), db: AsyncSession = Depends(get_session)):
    if not await run_in_threadpool(verify_password, payload.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'Your current password is incorrect.')
    user.password_hash = await run_in_threadpool(hash_password, payload.new_password)
    # Sign out every other browser; keep this one signed in.
    current = await _session_for(request, db)
    await db.execute(delete(AuthSession).where(AuthSession.user_id == user.id, AuthSession.id != (current.id if current else -1)))
    record(db, request, 'password_change', user.email, user=user)
    await db.commit()
    return Response(status_code=204)

@router.post('/delete-account', status_code=204)
async def delete_account(payload: AccountDelete, user: User = Depends(full_account), db: AsyncSession = Depends(get_session)):
    if not await run_in_threadpool(verify_password, payload.password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'Password is incorrect.')
    if user.is_admin and await db.scalar(select(User.id).where(User.is_admin, User.id != user.id, User.disabled.is_(False)).limit(1)) is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'You are the only admin. Make someone else an admin before deleting this account.')
    await purge_users(db, [user.id])
    await db.commit()
    response = Response(status_code=204)
    _clear_cookie(response)
    return response
