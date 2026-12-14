"""Password hashing, session tokens and a small sign-in rate limiter."""
import base64
import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque

# scrypt cost parameters (about 16 MB of memory per hash). Stored with each hash so they can be raised later.
_N, _R, _P = 2**14, 8, 1

def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()

def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=64, maxmem=64 * 1024 * 1024)

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f'scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(_scrypt(password, salt, _N, _R, _P))}'

def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, expected = stored.split('$')
        if scheme != 'scrypt':
            return False
        actual = _scrypt(password, base64.b64decode(salt), int(n), int(r), int(p))
        return hmac.compare_digest(actual, base64.b64decode(expected))
    except ValueError:
        return False

# Verified against when an email is unknown, so a miss takes as long as a wrong password.
DUMMY_HASH = hash_password(secrets.token_urlsafe(16))

def new_session_token() -> str:
    return secrets.token_urlsafe(32)

def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

class AttemptLimiter:
    """Counts failed sign-ins per key in a sliding window. In-memory, so it is per API process."""

    def __init__(self, limit: int, window_seconds: int):
        self.limit = limit
        self.window = window_seconds
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str) -> deque[float]:
        attempts = self._failures[key]
        cutoff = time.monotonic() - self.window
        while attempts and attempts[0] < cutoff:
            attempts.popleft()
        return attempts

    def blocked(self, key: str) -> bool:
        return len(self._prune(key)) >= self.limit

    def fail(self, key: str) -> None:
        self._prune(key).append(time.monotonic())

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)

# 10 wrong passwords for one email (from anywhere), or 20 from one address, pauses sign-in for 15 minutes.
login_limiter_account = AttemptLimiter(limit=10, window_seconds=15 * 60)
login_limiter_ip = AttemptLimiter(limit=20, window_seconds=15 * 60)
