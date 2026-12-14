from collections.abc import AsyncIterator
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool
from backend.config import settings

def _engine_args(raw: str) -> tuple[object, dict]:
    """Accept the plain postgres:// URLs that hosted databases (Neon, Vercel, Supabase) hand out."""
    url = make_url(raw)
    kwargs: dict = {}
    if url.drivername in ('postgres', 'postgresql', 'postgresql+psycopg2', 'postgresql+asyncpg'):
        url = url.set(drivername='postgresql+asyncpg')
        query = dict(url.query)
        # asyncpg doesn't understand libpq's sslmode / channel_binding options.
        sslmode = query.pop('sslmode', None)
        query.pop('channel_binding', None)
        url = url.set(query=query)
        connect_args: dict = {}
        if sslmode and sslmode != 'disable':
            connect_args['ssl'] = 'require'
        if settings.serverless:
            # Pooled endpoints (PgBouncer) can't keep prepared statements between transactions.
            connect_args['statement_cache_size'] = 0
        kwargs['connect_args'] = connect_args
    if settings.serverless:
        kwargs['poolclass'] = NullPool
    else:
        kwargs['pool_pre_ping'] = True
    return url, kwargs

_url, _kwargs = _engine_args(settings.database_url)
engine = create_async_engine(_url, **_kwargs)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

class Base(DeclarativeBase):
    pass

_schema_ready = False

async def ensure_schema() -> None:
    """Create missing tables once per process. Serverless hosts may never run the app's startup hook."""
    global _schema_ready
    if _schema_ready:
        return
    import backend.models  # noqa: F401  (registers the tables)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    _schema_ready = True

async def get_session() -> AsyncIterator[AsyncSession]:
    await ensure_schema()
    async with SessionLocal() as session:
        yield session
