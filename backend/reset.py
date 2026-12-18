"""Password reset: emailed links (when an email service is set up) and admin-created links."""
from datetime import datetime, timedelta, timezone
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool
from backend.auth import _start_session, client_ip, record, require_admin
from backend.config import settings
from backend.database import get_session
from backend.models import AuthSession, PasswordReset, User
from backend.schemas import UserRead, _EmailNormalized
from backend.security import AttemptLimiter, hash_password, hash_token, new_session_token

router = APIRouter(tags=['password reset'])

SELF_TTL = timedelta(hours=1)
ADMIN_TTL = timedelta(hours=24)
# Reset requests per email and per address, so the form can't be used to flood someone's inbox.
reset_limiter_email = AttemptLimiter(limit=3, window_seconds=3600)
reset_limiter_ip = AttemptLimiter(limit=10, window_seconds=3600)


class ForgotRequest(_EmailNormalized):
    email: str = Field(max_length=254)


class ResetRequest(BaseModel):
    token: str = Field(min_length=20, max_length=128)
    password: str = Field(min_length=8, max_length=128)


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def email_enabled() -> bool:
    return bool(settings.resend_api_key)


def site_url(request: Request, *, trust_origin: bool = False) -> str:
    """Base address for reset links.

    Emailed links never trust client-supplied headers (a forged Host or Origin could point the link at
    another site and leak the token): they use SITE_URL, or the host reported by a trusted proxy such as
    Vercel. Links shown to a signed-in admin may use the browser's Origin, which is right in local dev.
    """
    if settings.site_url:
        return settings.site_url.rstrip('/')
    origin = request.headers.get('origin')
    if trust_origin and origin and origin.startswith(('http://', 'https://')):
        return origin.rstrip('/')
    if settings.trust_proxy_headers and request.headers.get('x-forwarded-host'):
        proto = request.headers.get('x-forwarded-proto') or 'https'
        return f"{proto}://{request.headers['x-forwarded-host']}"
    return f'{request.url.scheme}://{request.headers.get("host") or request.url.netloc}'


async def create_link(db: AsyncSession, user: User, request: Request, created_by: str) -> tuple[str, datetime]:
    # A new link replaces any earlier unused ones.
    await db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id, PasswordReset.used_at.is_(None)))
    token = new_session_token()
    expires = now() + (ADMIN_TTL if created_by == 'admin' else SELF_TTL)
    db.add(PasswordReset(user_id=user.id, token_hash=hash_token(token), created_by=created_by, expires_at=expires))
    return f'{site_url(request, trust_origin=created_by == "admin")}/#/reset/{token}', expires


async def send_email(to: str, link: str) -> None:
    text = (f'Someone asked to reset the password for your VANTIV account ({to}).\n\n'
            f'Set a new password here (the link works once, for 1 hour):\n{link}\n\n'
            'If this wasn\'t you, ignore this email; your password hasn\'t changed.')
    html = (f'<p>Someone asked to reset the password for your VANTIV account (<b>{to}</b>).</p>'
            f'<p><a href="{link}">Set a new password</a>. The link works once, for 1 hour.</p>'
            '<p>If this wasn\'t you, ignore this email; your password hasn\'t changed.</p>')
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post('https://api.resend.com/emails', headers={'Authorization': f'Bearer {settings.resend_api_key}'},
                                     json={'from': settings.email_from, 'to': [to], 'subject': 'Reset your VANTIV password', 'text': text, 'html': html})
        response.raise_for_status()


async def valid_reset(db: AsyncSession, token: str) -> PasswordReset | None:
    row = await db.scalar(select(PasswordReset).where(PasswordReset.token_hash == hash_token(token)))
    if row is None or row.used_at is not None or aware(row.expires_at) <= now():
        return None
    return row


@router.get('/api/auth/reset-options')
async def reset_options():
    return {'email': email_enabled()}


@router.post('/api/auth/forgot')
async def forgot_password(payload: ForgotRequest, request: Request, db: AsyncSession = Depends(get_session)):
    generic = {'email': email_enabled(), 'message': 'If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.'}
    if not email_enabled():
        return {'email': False, 'message': 'Password reset by email isn’t set up on this site. Ask an administrator to create a reset link for you.'}
    ip = client_ip(request)
    if reset_limiter_email.blocked(payload.email) or reset_limiter_ip.blocked(ip):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, 'Too many reset requests. Try again in an hour.')
    reset_limiter_email.fail(payload.email)
    reset_limiter_ip.fail(ip)
    user = await db.scalar(select(User).where(User.email == payload.email))
    if user is None or user.disabled or user.is_demo:
        return generic  # same answer either way, so the form doesn't reveal who has an account
    link, _ = await create_link(db, user, request, 'self')
    await db.commit()
    try:
        await send_email(user.email, link)
    except Exception as error:  # noqa: BLE001
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, 'The reset email couldn’t be sent. Try again later or ask an administrator.') from error
    return generic


@router.get('/api/auth/reset/{token}')
async def check_reset(token: str, db: AsyncSession = Depends(get_session)):
    row = await valid_reset(db, token)
    if row is None:
        return {'valid': False}
    user = await db.get(User, row.user_id)
    return {'valid': bool(user and not user.disabled), 'email': user.email if user else None}


@router.post('/api/auth/reset', response_model=UserRead)
async def reset_password(payload: ResetRequest, request: Request, response: Response, db: AsyncSession = Depends(get_session)):
    row = await valid_reset(db, payload.token)
    user = await db.get(User, row.user_id) if row else None
    if row is None or user is None or user.disabled:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'This reset link has expired or was already used. Ask for a new one.')
    # Claim the link atomically so it can't be used twice at the same moment.
    claimed = await db.execute(update(PasswordReset).where(PasswordReset.id == row.id, PasswordReset.used_at.is_(None)).values(used_at=now()))
    if claimed.rowcount != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'This reset link has expired or was already used. Ask for a new one.')
    user.password_hash = await run_in_threadpool(hash_password, payload.password)
    await db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))  # sign out everywhere
    record(db, request, 'password_reset', user.email, user=user, detail=row.created_by)
    await _start_session(db, user, response)  # and sign in here
    return user


@router.post('/api/admin/users/{user_id}/reset-link', dependencies=[Depends(require_admin)])
async def admin_reset_link(user_id: int, request: Request, db: AsyncSession = Depends(get_session)):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'User not found.')
    link, expires = await create_link(db, user, request, 'admin')
    await db.commit()
    return {'url': link, 'expires_at': expires, 'email': user.email}
