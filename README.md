# VANTIV

AI-powered market intelligence, working for you.

VANTIV is being built as an AI research and monitoring agent for stocks, markets, company news, and financial events. This repository is the Phase 1 foundation: a React + TypeScript dashboard, FastAPI service, PostgreSQL watchlist storage, Redis service, and Docker Compose environment.

## View the platform

With Docker Desktop running:

```sh
docker compose up --build
```

Open <http://localhost:5173>. The API is available at <http://localhost:8000> and its interactive documentation at <http://localhost:8000/docs>.

For frontend-only work, run `npm install` then `npm run dev`. Start the API and its PostgreSQL/Redis services separately for health and watchlist persistence. The Vite development server proxies `/api` to `http://localhost:8000` by default; set `API_PROXY_TARGET` to override it.

## Current foundation

- Responsive market intelligence dashboard with overview, watchlist, market pulse, insight, and agent activity panels.
- Learn area with beginner lessons and two-question interactive quizzes on stocks, ETFs, trading mechanics, risk, company filings, and financial statements. Answers include explanations, and passing unlocks lesson completion. Progress is saved in the current browser; lessons link to SEC/Investor.gov and FINRA primary resources.
- Appearance settings default to Light mode and let each browser choose Dark mode independently; the preference does not follow the operating-system theme or affect other users.
- User accounts: sign up, sign in, sign out, change password and delete account. The whole app sits behind sign-in: signed-out visitors only see the sign-in screen, and any deep link they opened (a lesson, say) is kept and shown after they sign in. The watchlist and display name are saved to the account.
- Watchlist create, list, and delete API backed by PostgreSQL, scoped to the signed-in user.
- Health endpoint reports API, database, and Redis availability.
- Docker Compose provisions the web app, FastAPI, PostgreSQL, and Redis.
- The visible market prices, chart, market signal, and agent activity are illustrative sample data. Live financial data, LLM research, background monitoring, alerts, and notifications are later roadmap phases.

## API

- `GET /api/health`
- `POST /api/auth/register` with `{ "email", "password", "display_name" }` (password 8–128 characters)
- `POST /api/auth/login` with `{ "email", "password" }`
- `POST /api/auth/logout`
- `GET /api/auth/me`, `PATCH /api/auth/me` with `{ "display_name" }`
- `POST /api/auth/password` with `{ "current_password", "new_password" }` (signs out other sessions)
- `POST /api/auth/delete-account` with `{ "password" }`
- `GET /api/watchlist` (signed in)
- `POST /api/watchlist` with `{ "symbol": "NVDA", "company_name": "NVIDIA Corporation" }` (signed in)
- `DELETE /api/watchlist/{symbol}` (signed in)

### Signing in

- **Users** create an account at `/#/signup` and sign in at `/#/signin` with their email and password; opening any other page while signed out shows the same sign-in screen. Settings → Account shows their recent sign-ins (time, device, IP) and lets them change their password, sign out, or delete the account.
- **Admins** sign in at `/#/admin`. Admin accounts can't be created from the website. Create the first one from the server:

  ```sh
  docker compose exec api python -m backend.manage create-admin you@example.com --name "Your Name"
  # without Docker: python -m backend.manage create-admin you@example.com
  python -m backend.manage list-admins
  ```

  The command asks for a password (or reads `ADMIN_PASSWORD`). If the email already has an account, it is given admin access and keeps its password. After that, admins can promote other users from the dashboard.
- The admin dashboard shows totals (users, sign-ups, sign-ins, failed sign-ins, active sessions), every user with their last sign-in, sessions and watchlist size, and a sign-in activity log (sign-ups, successful and failed sign-ins with the reason, sign-outs, password changes, with device and IP). Admins can sign a user out everywhere, disable or re-enable an account, and grant or remove admin access. Admins can't disable or demote themselves, and the last admin can't delete their own account.

Admin API (admin session required): `GET /api/admin/stats`, `GET /api/admin/users?q=`, `GET /api/admin/events?user_id=&failed=true&limit=`, `PATCH /api/admin/users/{id}` with `{ "is_admin", "disabled" }`, `POST /api/admin/users/{id}/sign-out`. Users can read their own history at `GET /api/auth/activity`.

### Authentication

- Passwords are hashed with salted scrypt (Python standard library); plain-text passwords are never stored or returned.
- Signing in sets a `vantiv_session` cookie that is `HttpOnly` and `SameSite=Lax`. The database stores only a SHA-256 hash of the session token. Sessions last `SESSION_DAYS` (default 30).
- Failed sign-ins are rate limited: 10 per email or 20 per client address in 15 minutes. The limiter is in memory, so it applies per API process.
- Settings: set `COOKIE_SECURE=true` when serving over HTTPS. Set `TRUST_PROXY_HEADERS=true` only when the API sits behind a proxy that sets `X-Real-IP` (the Docker Compose nginx does).
- Account events are stored in `login_events`. Deleting an account deletes its events too.
- Accounts and watchlists use the new `users`, `auth_sessions`, `login_events` and `user_watchlist_items` tables, created automatically on startup (or on the first request). The old shared `watchlist_items` table is no longer used and is not migrated.

## Deploy to Vercel

The repo is ready to import into Vercel as-is: the Vite frontend is built to static files, and the FastAPI backend runs as a single Python function (`api/index.py`) that `vercel.json` routes every `/api/*` request to. Both are served from the same domain, so no CORS setup is needed.

1. **Import the repo** at vercel.com → Add New → Project, and pick this GitHub repository. The settings in `vercel.json` are picked up automatically; don't override the build command or output directory.
2. **Add a Postgres database.** In the project, open Storage → Create → **Neon** (Postgres) and connect it to the project. This sets `DATABASE_URL` (or `POSTGRES_URL`) for you. Any hosted Postgres works; set `DATABASE_URL` to its connection string yourself. Plain `postgres://…?sslmode=require` URLs are fine.
3. **Deploy.** The tables are created on the first request.
4. **Create your admin account** from your own machine, pointed at the same database (copy the connection string from the Neon dashboard):

   ```bash
   pip install -r requirements.txt
   DATABASE_URL="postgres://…" python -m backend.manage create-admin you@example.com --name "Your name"
   ```

On Vercel the API automatically sends the session cookie only over HTTPS (`COOKIE_SECURE`), trusts Vercel's `X-Real-IP` header for rate limiting (`TRUST_PROXY_HEADERS`), and opens a fresh database connection per request. Redis isn't needed there; set `REDIS_URL` only if you want the health check to include it. Because functions run as separate short-lived instances, the sign-in rate limit is enforced per instance, which is weaker than on a single server.

## Stack

React, TypeScript, Tailwind CSS, Python, FastAPI, PostgreSQL, Redis, and Docker.
