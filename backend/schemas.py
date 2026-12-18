from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_PATTERN = r'^[^@\s]+@[^@\s]+\.[^@\s]+$'

class WatchlistCreate(BaseModel):
    symbol: str = Field(min_length=1, max_length=12, pattern=r'^[A-Za-z0-9.\-]+$')
    company_name: str = Field(default='', max_length=120)

class WatchlistRead(BaseModel):
    id: int
    symbol: str
    company_name: str
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class _EmailNormalized(BaseModel):
    @field_validator('email', mode='before', check_fields=False)
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value

class RegisterRequest(_EmailNormalized):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(default='', max_length=40)

class LoginRequest(_EmailNormalized):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)

class ProfileUpdate(BaseModel):
    display_name: str = Field(max_length=40)

class PasswordChange(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

class AccountDelete(BaseModel):
    password: str = Field(max_length=128)

class UserRead(BaseModel):
    id: int
    email: str
    display_name: str
    is_admin: bool
    is_demo: bool = False
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class LoginEventRead(BaseModel):
    id: int
    user_id: int | None
    email: str
    kind: str
    success: bool
    detail: str
    ip: str
    user_agent: str
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class AdminUserRead(BaseModel):
    id: int
    email: str
    display_name: str
    is_admin: bool
    disabled: bool
    created_at: datetime
    last_login_at: datetime | None
    active_sessions: int
    watchlist_count: int
    lessons_completed: int = 0

class AdminStats(BaseModel):
    users: int
    admins: int
    disabled: int
    signups_7d: int
    logins_24h: int
    failed_logins_24h: int
    active_sessions: int

class AdminUserUpdate(BaseModel):
    is_admin: bool | None = None
    disabled: bool | None = None
