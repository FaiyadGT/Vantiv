from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.exc import DBAPIError, IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from backend.admin import router as admin_router
from backend.auth import current_user, router as auth_router
from backend.demo import router as demo_router
from backend.market import router as market_router
from backend.progress import router as progress_router
from backend.reset import router as reset_router
from backend.paper import router as paper_router
from backend.coach import router as coach_router
from backend.alerts import router as alerts_router
from backend.data import router as data_router
from backend.performance import router as performance_router
from backend.challenges import router as challenges_router
from backend.events import router as events_router
from backend.notes import lesson_router as lesson_notes_router, watch_router as watch_notes_router
from backend.reports import router as reports_router
from backend.replay import router as replay_router
from backend.review import router as review_router
from backend.research import router as research_router
from backend.classes import router as classes_router
from backend.push import router as push_router
from backend.options import router as options_router
from backend.config import DATABASE_MISSING, settings
from backend.database import engine, ensure_schema, get_session
from backend.models import User, WatchlistItem
from backend.schemas import WatchlistCreate, WatchlistRead

@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        await ensure_schema()
    except Exception:
        pass  # Database not reachable yet; the first request will try again.
    yield
    await engine.dispose()

app = FastAPI(title='VANTIV API', description='VANTIV market data, accounts and watchlists', version='0.3.0', lifespan=lifespan, docs_url='/api/docs', openapi_url='/api/openapi.json', redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=[item.strip() for item in settings.cors_origins.split(',')], allow_credentials=True, allow_methods=['*'], allow_headers=['*'])
NO_DATABASE = 'No database is connected. In Vercel, open Storage, create a Postgres (Neon) database, connect it to this project, then redeploy.'

def database_problem(error: Exception) -> str:
    if DATABASE_MISSING:
        return NO_DATABASE
    return f'The database is not reachable ({type(getattr(error, "orig", None) or error).__name__}). Check DATABASE_URL and that the database is running.'

@app.exception_handler(OperationalError)
@app.exception_handler(DBAPIError)
@app.exception_handler(OSError)
async def database_unavailable(_: Request, error: Exception):
    return JSONResponse(status_code=503, content={'detail': database_problem(error)})

app.include_router(auth_router)
app.include_router(demo_router)
app.include_router(admin_router)
app.include_router(market_router)
app.include_router(progress_router)
app.include_router(reset_router)
app.include_router(paper_router)
app.include_router(coach_router)
app.include_router(alerts_router)
app.include_router(data_router)
app.include_router(performance_router)
app.include_router(challenges_router)
app.include_router(events_router)
app.include_router(watch_notes_router)
app.include_router(lesson_notes_router)
app.include_router(reports_router)
app.include_router(replay_router)
app.include_router(review_router)
app.include_router(research_router)
app.include_router(classes_router)
app.include_router(push_router)
app.include_router(options_router)

@app.get('/api/health')
async def health():
    services = {'api': 'ok'}
    problem = None
    try:
        async with engine.connect() as connection:
            await connection.exec_driver_sql('SELECT 1')
        services['database'] = 'ok'
    except Exception as error:
        services['database'] = 'unavailable'
        problem = database_problem(error)
    if settings.redis_url:
        redis = Redis.from_url(settings.redis_url, socket_connect_timeout=1)
        try:
            await redis.ping()
            services['redis'] = 'ok'
        except Exception:
            services['redis'] = 'unavailable'
        finally:
            await redis.aclose()
    body = {'status': 'ok' if all(value == 'ok' for value in services.values()) else 'degraded', 'services': services}
    if problem:
        body['problem'] = problem
    return body

@app.get('/api/watchlist', response_model=list[WatchlistRead])
async def list_watchlist(user: User = Depends(current_user), session: AsyncSession = Depends(get_session)):
    query = select(WatchlistItem).where(WatchlistItem.user_id == user.id).order_by(WatchlistItem.created_at.desc(), WatchlistItem.id.desc())
    return list(await session.scalars(query))

@app.post('/api/watchlist', response_model=WatchlistRead, status_code=201)
async def add_to_watchlist(payload: WatchlistCreate, user: User = Depends(current_user), session: AsyncSession = Depends(get_session)):
    item = WatchlistItem(user_id=user.id, symbol=payload.symbol.upper(), company_name=payload.company_name.strip())
    session.add(item)
    try:
        await session.commit()
        await session.refresh(item)
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(status_code=409, detail='That symbol is already on your watchlist.') from error
    return item

@app.delete('/api/watchlist/{symbol}', status_code=204)
async def remove_from_watchlist(symbol: str, user: User = Depends(current_user), session: AsyncSession = Depends(get_session)):
    item = await session.scalar(select(WatchlistItem).where(WatchlistItem.user_id == user.id, WatchlistItem.symbol == symbol.upper()))
    if item is None:
        raise HTTPException(status_code=404, detail='Symbol not found in your watchlist.')
    await session.delete(item)
    await session.commit()
    return Response(status_code=204)
