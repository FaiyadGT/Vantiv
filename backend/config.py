from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://vantiv:vantiv@localhost:5432/vantiv"
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: str = "http://localhost:5173"
    # How long a sign-in lasts before the user must sign in again.
    session_days: int = 30
    # Set to true when the site is served over HTTPS so the session cookie is never sent in clear text.
    cookie_secure: bool = False
    # Trust the X-Real-IP header for rate limiting. Enable only when the API is reached through a proxy that sets it.
    trust_proxy_headers: bool = False
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()
