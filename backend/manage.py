"""Command-line admin tasks.

    python -m backend.manage create-admin you@example.com [--name "Your Name"]
    python -m backend.manage list-admins

`create-admin` makes a new admin account, or gives admin access to an existing account
(keeping its password). The password is asked for interactively, or read from the
ADMIN_PASSWORD environment variable for non-interactive setups.
With Docker Compose:  docker compose exec api python -m backend.manage create-admin you@example.com
"""
import argparse
import asyncio
import getpass
import os
import re
import sys
from sqlalchemy import select
from backend.database import Base, SessionLocal, engine
from backend.models import User
from backend.security import hash_password

EMAIL = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')

def _ask_password() -> str:
    from_env = os.environ.get('ADMIN_PASSWORD')
    if from_env:
        return from_env
    first = getpass.getpass('Password for the admin account (8+ characters): ')
    if getpass.getpass('Repeat password: ') != first:
        sys.exit('Passwords do not match.')
    return first

async def create_admin(email: str, name: str) -> None:
    email = email.strip().lower()
    if not EMAIL.match(email):
        sys.exit(f'Not a valid email address: {email}')
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with SessionLocal() as db:
        user = await db.scalar(select(User).where(User.email == email))
        if user is not None:
            user.is_admin, user.disabled = True, False
            await db.commit()
            print(f'{email} already had an account; it now has admin access. Its password is unchanged.')
            return
        password = _ask_password()
        if not 8 <= len(password) <= 128:
            sys.exit('Passwords need 8 to 128 characters.')
        db.add(User(email=email, password_hash=hash_password(password), display_name=name.strip()[:40], is_admin=True))
        await db.commit()
        print(f'Created admin account {email}. Sign in at /#/admin.')

async def list_admins() -> None:
    async with SessionLocal() as db:
        admins = list(await db.scalars(select(User).where(User.is_admin).order_by(User.email)))
    print('\n'.join(f"{u.email}{'  (disabled)' if u.disabled else ''}" for u in admins) or 'No admins yet.')

def print_vapid_keys() -> None:
    """Prints a new VAPID key pair. Put both in the server's environment; keep the private key secret."""
    import base64
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    key = ec.generate_private_key(ec.SECP256R1())
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()  # noqa: E731
    private = key.private_numbers().private_value.to_bytes(32, 'big')
    public = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    print(f'VAPID_PUBLIC_KEY={b64(public)}')
    print(f'VAPID_PRIVATE_KEY={b64(private)}')
    print('Set both (and VAPID_SUBJECT=mailto:you@example.com) in the server environment. Keep the private key secret.')

def main() -> None:
    parser = argparse.ArgumentParser(prog='python -m backend.manage')
    commands = parser.add_subparsers(dest='command', required=True)
    create = commands.add_parser('create-admin', help='create an admin account or promote an existing one')
    create.add_argument('email')
    create.add_argument('--name', default='')
    commands.add_parser('list-admins', help='list admin accounts')
    commands.add_parser('vapid-keys', help='generate a key pair for alert notifications (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)')
    args = parser.parse_args()
    if args.command == 'vapid-keys':
        print_vapid_keys()
        return

    async def run() -> None:
        try:
            await (create_admin(args.email, args.name) if args.command == 'create-admin' else list_admins())
        finally:
            await engine.dispose()

    asyncio.run(run())

if __name__ == '__main__':
    main()
