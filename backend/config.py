import os
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Vercel sets VERCEL=1 in every deployment. There the site is always HTTPS and Vercel's edge
# sets X-Real-IP itself (clients can't spoof it), so both of those defaults flip on.
ON_VERCEL = bool(os.getenv("VERCEL"))

class Settings(BaseSettings):
    # Vercel's Neon/Postgres integration provides DATABASE_URL or POSTGRES_URL; either works.
    database_url: str = Field("postgresql+asyncpg://vantiv:vantiv@localhost:5432/vantiv", validation_alias=AliasChoices("DATABASE_URL", "POSTGRES_URL"))
    # Optional. Only the health check uses it; leave empty to skip.
    redis_url: str = ""
    cors_origins: str = "http://localhost:5173"
    # How long a sign-in lasts before the user must sign in again.
    session_days: int = 30
    # Set to true when the site is served over HTTPS so the session cookie is never sent in clear text.
    cookie_secure: bool = ON_VERCEL
    # Trust the X-Real-IP header for rate limiting. Enable only when the API is reached through a proxy that sets it.
    trust_proxy_headers: bool = ON_VERCEL
    # Serverless: open a fresh database connection per request instead of keeping a pool.
    serverless: bool = ON_VERCEL
    # Comma-separated emails that are made admins the next time they sign in with their password.
    # For hosts where you can't run the create-admin command against the database (e.g. Vercel).
    # Accounts are never created from this list; register the account first, then sign in.
    admin_emails: str = ""
    # Password reset emails, sent with Resend (resend.com). Without a key, people ask an admin for a reset link.
    resend_api_key: str = ""
    # Written trade reviews from the AI coach. Without a key the coach still flags patterns, it just doesn't write reviews.
    # OpenRouter (free models available) is used when its key is set; otherwise Anthropic, if that key is set.
    openrouter_api_key: str = ""
    # Comma-separated, tried in order. Keep these ":free" (or openrouter/free): any paid model listed here is billed.
    openrouter_models: str = "google/gemma-4-31b-it:free,z-ai/glm-5.3:free,openrouter/free"
    anthropic_api_key: str = ""
    coach_model: str = "claude-opus-5-5"
    # Sender, e.g. "VANTIV <no-reply@yourdomain.com>". Resend's test sender only delivers to your own Resend email.
    email_from: str = "VANTIV <onboarding@resend.dev>"
    # Public address used in reset links. Defaults to the address the request came in on.
    site_url: str = ""
    # Market data. MARKET_PROVIDER is auto, yahoo, twelvedata or tiingo; auto tries Yahoo first,
    # then any provider with a key. People can still pick a source in Settings.
    market_provider: str = "auto"
    yahoo_enabled: bool = True
    twelve_data_api_key: str = ""
    tiingo_api_key: str = ""
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", populate_by_name=True)

def _database_from_env() -> str | None:
    """Vercel storage integrations can add a prefix (e.g. STORAGE_DATABASE_URL). Accept those too."""
    for name in ("DATABASE_URL", "POSTGRES_URL"):
        if os.getenv(name):
            return os.environ[name]
    for name, value in sorted(os.environ.items()):
        if value and (name.endswith("_DATABASE_URL") or name.endswith("_POSTGRES_URL")) and value.startswith(("postgres://", "postgresql")):
            return value
    return None

DATABASE_FROM_ENV = _database_from_env()
settings = Settings(**({"database_url": DATABASE_FROM_ENV} if DATABASE_FROM_ENV else {}))
# On Vercel there is no local Postgres, so a missing variable is a setup problem worth naming.
DATABASE_MISSING = ON_VERCEL and not DATABASE_FROM_ENV
