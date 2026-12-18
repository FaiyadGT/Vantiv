from datetime import datetime
from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint, false, func
from sqlalchemy.orm import Mapped, mapped_column
from backend.database import Base

# Demo accounts are told apart by this email domain. `.invalid` can never be a real address, and sign-up refuses it.
DEMO_DOMAIN = 'demo.vantiv.invalid'

class User(Base):
    __tablename__ = 'users'
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(40), default='')
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    disabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    @property
    def is_demo(self) -> bool:
        return self.email.endswith(f'@{DEMO_DOMAIN}')

    @classmethod
    def is_demo_row(cls):
        """The same test as `is_demo`, for queries."""
        return cls.email.endswith(f'@{DEMO_DOMAIN}', autoescape=True)

class AuthSession(Base):
    """A signed-in browser. Only a SHA-256 hash of the cookie token is stored."""
    __tablename__ = 'auth_sessions'
    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class LoginEvent(Base):
    """One account event: sign-up, sign-in (successful or not), sign-out or password change."""
    __tablename__ = 'login_events'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True, nullable=True)
    email: Mapped[str] = mapped_column(String(254), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # signup | login | logout | password_change
    success: Mapped[bool] = mapped_column(Boolean)
    # Why an attempt failed: bad_password | unknown_email | disabled. Empty on success.
    detail: Mapped[str] = mapped_column(String(40), default='')
    ip: Mapped[str] = mapped_column(String(64), default='')
    user_agent: Mapped[str] = mapped_column(String(255), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)

class WatchlistItem(Base):
    # Watchlists belong to a user. This replaces the old shared `watchlist_items` table.
    __tablename__ = 'user_watchlist_items'
    __table_args__ = (UniqueConstraint('user_id', 'symbol', name='uq_watchlist_user_symbol'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    symbol: Mapped[str] = mapped_column(String(12))
    company_name: Mapped[str] = mapped_column(String(120), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class LessonCompletion(Base):
    """A lesson the user has passed the quiz for."""
    __tablename__ = 'lesson_completions'
    __table_args__ = (UniqueConstraint('user_id', 'lesson_id', name='uq_lesson_completion'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    lesson_id: Mapped[str] = mapped_column(String(64))
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class QuizResult(Base):
    """Best and latest score for one lesson quiz (kind=lesson) or section test (kind=section)."""
    __tablename__ = 'quiz_results'
    __table_args__ = (UniqueConstraint('user_id', 'quiz_id', name='uq_quiz_result'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    quiz_id: Mapped[str] = mapped_column(String(64))  # a lesson id, or a topic id for section tests
    kind: Mapped[str] = mapped_column(String(10))  # lesson | section
    best_score: Mapped[int] = mapped_column(Integer)
    last_score: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class UserSettings(Base):
    """Preferences that follow the user between browsers: theme, chart range, Learn filter, data source."""
    __tablename__ = 'user_settings'
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class PasswordReset(Base):
    """A one-time password reset link. Only a SHA-256 hash of the token is stored."""
    __tablename__ = 'password_resets'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_by: Mapped[str] = mapped_column(String(10))  # self (emailed) | admin
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

class PaperAccount(Base):
    """A simulated brokerage account with virtual cash."""
    __tablename__ = 'paper_accounts'
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    cash: Mapped[float] = mapped_column(Float)
    starting_cash: Mapped[float] = mapped_column(Float)
    resets: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reset_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

class PaperOrder(Base):
    """A simulated order and, once filled, the trade, together with its journal entry."""
    __tablename__ = 'paper_orders'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    symbol: Mapped[str] = mapped_column(String(12))
    side: Mapped[str] = mapped_column(String(4))  # buy | sell
    qty: Mapped[int] = mapped_column(Integer)
    order_type: Mapped[str] = mapped_column(String(6))  # market | limit | stop
    limit_price: Mapped[float | None] = mapped_column(Float, nullable=True)  # limit price, or the trigger of a stop order
    status: Mapped[str] = mapped_column(String(10), index=True)  # pending | filled | cancelled | rejected
    status_note: Mapped[str] = mapped_column(String(200), default='')
    fill_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    price_source: Mapped[str] = mapped_column(String(20), default='')
    realized_pnl: Mapped[float | None] = mapped_column(Float, nullable=True)  # sells: profit vs average cost
    avg_cost: Mapped[float | None] = mapped_column(Float, nullable=True)  # sells: average cost of the shares sold
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    filled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    account_epoch: Mapped[int] = mapped_column(Integer, default=0)  # which reset of the account this belongs to
    # Journal: the plan when placing the order, and the review afterwards.
    setup: Mapped[str] = mapped_column(String(30), default='')
    thesis: Mapped[str] = mapped_column(String(1000), default='')
    stop_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    target_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1-5
    review: Mapped[str] = mapped_column(String(2000), default='')
    mistakes: Mapped[list] = mapped_column(JSON, default=list)
    grade: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1-5, how well the plan was followed
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CoachEvent(Base):
    """A cool-down prompt shown before an order, and whether the user went ahead."""
    __tablename__ = 'coach_events'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    codes: Mapped[list] = mapped_column(JSON, default=list)
    symbol: Mapped[str] = mapped_column(String(12), default='')
    action: Mapped[str] = mapped_column(String(10))  # proceeded | cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PriceAlert(Base):
    """An in-app alert on a symbol. It's checked whenever the app asks for alerts and fires once, then waits to be re-armed."""
    __tablename__ = 'price_alerts'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    symbol: Mapped[str] = mapped_column(String(12))
    # price_above | price_below | move_up | move_down | rsi_above | rsi_below | above_sma50 | below_sma50
    kind: Mapped[str] = mapped_column(String(20))
    value: Mapped[float | None] = mapped_column(Float, nullable=True)  # a price, a % move or an RSI level; empty for the moving-average alerts
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    triggered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    triggered_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    message: Mapped[str] = mapped_column(String(200), default='')
    seen: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PaperBackup(Base):
    """A saved copy of a user's paper account and every order with its journal entry, so either can be restored."""
    __tablename__ = 'paper_backups'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    # manual | before-reset | before-restore | before-import | before-challenge
    reason: Mapped[str] = mapped_column(String(20))
    label: Mapped[str] = mapped_column(String(80), default='')
    order_count: Mapped[int] = mapped_column(Integer, default=0)
    cash: Mapped[float] = mapped_column(Float, default=0)
    data: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class CoachCorrection(Base):
    """A coach observation the user says is wrong for a trade. It's kept with their note and left out of patterns."""
    __tablename__ = 'coach_corrections'
    __table_args__ = (UniqueConstraint('user_id', 'order_id', 'code', name='uq_coach_correction'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    order_id: Mapped[int] = mapped_column(Integer)
    code: Mapped[str] = mapped_column(String(30))
    reason: Mapped[str] = mapped_column(String(30), default='other')
    note: Mapped[str] = mapped_column(String(500), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ChallengeRun(Base):
    """One attempt at a practice challenge. It runs on its own paper account epoch, started by a reset."""
    __tablename__ = 'challenge_runs'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    challenge_id: Mapped[str] = mapped_column(String(30))
    epoch: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), default='active')  # active | finished | abandoned
    backup_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class WatchNote(Base):
    """Why a symbol is on the watchlist, and the tags that group it."""
    __tablename__ = 'watch_notes'
    __table_args__ = (UniqueConstraint('user_id', 'symbol', name='uq_watch_note'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    symbol: Mapped[str] = mapped_column(String(12))
    note: Mapped[str] = mapped_column(String(1000), default='')
    tags: Mapped[list] = mapped_column(JSON, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LessonNote(Base):
    """A bookmarked lesson, or a passage saved from one with the user's own note."""
    __tablename__ = 'lesson_notes'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    lesson_id: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(10))  # bookmark | snippet
    quote: Mapped[str] = mapped_column(String(1500), default='')
    note: Mapped[str] = mapped_column(String(1000), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PracticeReport(Base):
    """A frozen copy of a journal period or challenge, readable by anyone holding its private link until it expires or is revoked."""
    __tablename__ = 'practice_reports'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)  # sha256 of the link token; the token itself isn't stored
    kind: Mapped[str] = mapped_column(String(10))  # journal | challenge
    title: Mapped[str] = mapped_column(String(120))
    data: Mapped[dict] = mapped_column(JSON)
    views: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ReplaySession(Base):
    """A market replay: past daily prices revealed one bar at a time, traded with practice cash. Future bars stay on the server."""
    __tablename__ = 'replay_sessions'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    symbol: Mapped[str] = mapped_column(String(12))
    blind: Mapped[bool] = mapped_column(Boolean, default=False)  # hide the ticker and dates, and rescale prices, until the end
    bars: Mapped[list] = mapped_column(JSON)  # [[unix_seconds, close], ...]: history before the start, then the bars to trade through
    start: Mapped[int] = mapped_column(Integer)  # index of the first bar to trade on
    cursor: Mapped[int] = mapped_column(Integer)  # index of the latest bar shown
    cash: Mapped[float] = mapped_column(Float)
    starting_cash: Mapped[float] = mapped_column(Float)
    qty: Mapped[int] = mapped_column(Integer, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0.0)  # total cost basis of the shares held
    trades: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(10), default='active')  # active | finished
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ReviewItem(Base):
    """A quiz question the user got wrong, scheduled to come back at growing intervals until it's answered right enough times."""
    __tablename__ = 'review_items'
    __table_args__ = (UniqueConstraint('user_id', 'question_id', name='uq_review_item'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    question_id: Mapped[str] = mapped_column(String(80))  # lesson id and a hash of the question text
    lesson_id: Mapped[str] = mapped_column(String(64))
    box: Mapped[int] = mapped_column(Integer, default=0)  # 0 = just missed; each right answer moves it up a box
    misses: Mapped[int] = mapped_column(Integer, default=1)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    mastered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ResearchNote(Base):
    """The user's answers to the research checklist for one company, and where they landed."""
    __tablename__ = 'research_notes'
    __table_args__ = (UniqueConstraint('user_id', 'symbol', name='uq_research_note'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    symbol: Mapped[str] = mapped_column(String(12))
    answers: Mapped[dict] = mapped_column(JSON, default=dict)
    verdict: Mapped[str] = mapped_column(String(12), default='')  # '' | watch | research | pass | own
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Classroom(Base):
    """A class a teacher runs. Students join with its code."""
    __tablename__ = 'classrooms'
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    name: Mapped[str] = mapped_column(String(80))
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ClassMember(Base):
    __tablename__ = 'class_members'
    __table_args__ = (UniqueConstraint('class_id', 'user_id', name='uq_class_member'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey('classrooms.id', ondelete='CASCADE'), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Assignment(Base):
    """Something a teacher asked the class to do: a lesson, a section test or a practice challenge."""
    __tablename__ = 'assignments'
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey('classrooms.id', ondelete='CASCADE'), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # lesson | test | challenge
    ref: Mapped[str] = mapped_column(String(64))
    note: Mapped[str] = mapped_column(String(300), default='')
    due: Mapped[str | None] = mapped_column(String(10), nullable=True)  # YYYY-MM-DD
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PushSubscription(Base):
    """A browser that asked for alert notifications while VANTIV is closed."""
    __tablename__ = 'push_subscriptions'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    endpoint: Mapped[str] = mapped_column(String(1000), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OptionsAccount(Base):
    """A separate practice account for options, so option experiments don't change the stock paper account."""
    __tablename__ = 'options_accounts'
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    cash: Mapped[float] = mapped_column(Float)
    starting_cash: Mapped[float] = mapped_column(Float)
    resets: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class OptionOrder(Base):
    """A filled option trade: buying to open, selling to close, or settlement at expiry. Prices are per share (×100 per contract)."""
    __tablename__ = 'option_orders'
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    epoch: Mapped[int] = mapped_column(Integer, default=0)
    symbol: Mapped[str] = mapped_column(String(12))
    kind: Mapped[str] = mapped_column(String(4))  # call | put
    strike: Mapped[float] = mapped_column(Float)
    expiry: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD
    side: Mapped[str] = mapped_column(String(6))  # buy | sell | expire
    qty: Mapped[int] = mapped_column(Integer)  # contracts
    price: Mapped[float] = mapped_column(Float)  # premium per share
    underlying: Mapped[float] = mapped_column(Float)
    iv: Mapped[float] = mapped_column(Float)
    realized_pnl: Mapped[float | None] = mapped_column(Float, nullable=True)
    thesis: Mapped[str] = mapped_column(String(1000), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
