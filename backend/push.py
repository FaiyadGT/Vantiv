"""Alert notifications while VANTIV is closed, using the browser Push API.

Browsers subscribe with the server's VAPID public key. A scheduled job calls /api/cron/alerts with the
CRON_SECRET; it checks every active alert belonging to someone with a subscription and sends a
notification for each one that fires. Without VAPID keys or a cron secret, this is switched off.
"""
import asyncio
import hmac
import json
from datetime import datetime, timezone
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.alerts import INDICATOR_KINDS, evaluate, snapshot
from backend.auth import current_user, full_account
from backend.config import settings
from backend.database import get_session
from backend.models import PriceAlert, PushSubscription, User

router = APIRouter(prefix='/api', tags=['notifications'])

MAX_SUBSCRIPTIONS = 10
# Only the browsers' own push services are accepted, so the server never posts to an arbitrary address.
PUSH_HOSTS = ('fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'notify.windows.com',
              'push.apple.com', 'web.push.apple.com')


def enabled() -> bool:
    return bool(settings.vapid_public_key and settings.vapid_private_key)


def now() -> datetime:
    return datetime.now(timezone.utc)


class Keys(BaseModel):
    p256dh: str = Field(..., min_length=20, max_length=200)
    auth: str = Field(..., min_length=8, max_length=100)


class SubscriptionIn(BaseModel):
    endpoint: str = Field(..., max_length=1000)
    keys: Keys

    @field_validator('endpoint')
    @classmethod
    def check_endpoint(cls, v: str) -> str:
        url = urlparse(v)
        host = (url.hostname or '').lower()
        if url.scheme != 'https' or not any(host == h or host.endswith('.' + h) for h in PUSH_HOSTS):
            raise ValueError('That isn’t a browser push service address.')
        return v


class EndpointIn(BaseModel):
    endpoint: str = Field(..., max_length=1000)


def _send_sync(sub: PushSubscription, payload: dict) -> int:
    """Returns the push service's status code. Imported lazily so the app runs without pywebpush installed."""
    from pywebpush import WebPushException, webpush
    try:
        response = webpush(
            subscription_info={'endpoint': sub.endpoint, 'keys': {'p256dh': sub.p256dh, 'auth': sub.auth}},
            data=json.dumps(payload), vapid_private_key=settings.vapid_private_key,
            vapid_claims={'sub': settings.vapid_subject or 'mailto:admin@example.com'}, ttl=3600, timeout=10,
        )
        return response.status_code
    except WebPushException as error:
        return error.response.status_code if error.response is not None else 0
    except Exception:  # noqa: BLE001 - network trouble counts as a failed send
        return 0


async def send_to(user_id: int, payload: dict, db: AsyncSession) -> tuple[int, int]:
    """Send to every browser the user subscribed. Subscriptions the push service says are gone are removed."""
    subs = list(await db.scalars(select(PushSubscription).where(PushSubscription.user_id == user_id)))
    sent = 0
    for sub in subs:
        code = await asyncio.to_thread(_send_sync, sub, payload)
        if code in (404, 410):
            await db.delete(sub)
        elif 200 <= code < 300:
            sent += 1
            sub.last_sent_at = now()
    await db.commit()
    return sent, len(subs)


@router.get('/push/config')
async def config(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    count = await db.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.user_id == user.id)) or 0
    return {'enabled': enabled(), 'public_key': settings.vapid_public_key if enabled() else None, 'subscriptions': count,
            'scheduled': bool(settings.cron_secret)}


@router.post('/push/subscribe', status_code=201)
async def subscribe(payload: SubscriptionIn, user: User = Depends(full_account), db: AsyncSession = Depends(get_session)):
    if not enabled():
        raise HTTPException(503, 'Notifications aren’t set up on this server yet.')
    sub = await db.scalar(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    if sub is None:
        count = await db.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.user_id == user.id)) or 0
        if count >= MAX_SUBSCRIPTIONS:
            raise HTTPException(422, f'Notifications are on in {MAX_SUBSCRIPTIONS} browsers already. Turn them off in one first.')
        sub = PushSubscription(user_id=user.id, endpoint=payload.endpoint)
        db.add(sub)
    sub.user_id, sub.p256dh, sub.auth = user.id, payload.keys.p256dh, payload.keys.auth  # a browser shared by two accounts follows the latest
    await db.commit()
    return {'ok': True}


@router.post('/push/unsubscribe', status_code=204)
async def unsubscribe(payload: EndpointIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    sub = await db.scalar(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint, PushSubscription.user_id == user.id))
    if sub:
        await db.delete(sub)
        await db.commit()


@router.post('/push/test')
async def test(user: User = Depends(current_user), db: AsyncSession = Depends(get_session)):
    if not enabled():
        raise HTTPException(503, 'Notifications aren’t set up on this server yet.')
    sent, total = await send_to(user.id, {'title': 'VANTIV', 'body': 'Notifications are working. Alerts will show up like this.', 'url': '#/watchlist/alerts'}, db)
    if not total:
        raise HTTPException(422, 'Notifications aren’t on in any browser for this account.')
    return {'sent': sent, 'total': total}


@router.get('/cron/alerts')
async def cron_alerts(authorization: str = Header(''), db: AsyncSession = Depends(get_session)):
    """Check alerts for everyone with notifications on, and notify for the ones that fire. Called on a schedule."""
    secret = settings.cron_secret
    if not secret:
        raise HTTPException(404, 'Not found')
    if not hmac.compare_digest(authorization.encode(), f'Bearer {secret}'.encode()):
        raise HTTPException(401, 'Not allowed')
    if not enabled():
        return {'checked': 0, 'fired': 0, 'notified': 0, 'note': 'VAPID keys are not set.'}
    users = list(await db.scalars(select(PushSubscription.user_id).distinct()))
    alerts = list(await db.scalars(select(PriceAlert).where(PriceAlert.active.is_(True), PriceAlert.user_id.in_(users)).limit(5000))) if users else []
    quotes = await snapshot({a.symbol for a in alerts}, {a.symbol for a in alerts if a.kind in INDICATOR_KINDS})
    fired: dict[int, list[str]] = {}
    for alert in alerts:
        q = quotes.get(alert.symbol)
        message = evaluate(alert, q) if q else None
        if message:
            alert.active, alert.seen, alert.message = False, False, message
            alert.triggered_at, alert.triggered_price = now(), q['price']
            fired.setdefault(alert.user_id, []).append(message)
    await db.commit()
    notified = 0
    for user_id, messages in fired.items():
        body = messages[0] if len(messages) == 1 else f'{len(messages)} alerts fired. {messages[0]}'
        sent, _ = await send_to(user_id, {'title': 'VANTIV alert', 'body': body, 'url': '#/watchlist/alerts'}, db)
        notified += 1 if sent else 0
    return {'checked': len(alerts), 'fired': sum(len(m) for m in fired.values()), 'notified': notified}
