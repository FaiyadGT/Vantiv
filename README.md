# VANTIV

Follow the market. Learn how it works.

VANTIV is a market dashboard and investing course in one app: a watchlist and charts with real market data, next to 29 lessons and 11 section tests that go from what a share is to how options are priced, plus paper trading and a trade journal to practice with. It's a React + TypeScript frontend with a FastAPI backend, PostgreSQL for accounts and watchlists, and it runs locally with Docker Compose or on Vercel.

VANTIV is for learning. Prices can be delayed and nothing in the app is investment advice.

**Live site: <https://vantiv.vercel.app>** (choose "Try the demo" to look around without an account). API docs: <https://vantiv.vercel.app/api/docs>.

## Run it locally

With Docker Desktop running:

```sh
docker compose up --build
```

Then open <http://localhost:5173> on your own machine and create an account. The local API is at <http://localhost:8000>, with docs at <http://localhost:8000/api/docs>. (These addresses only work on the computer running the project; the public site is <https://vantiv.vercel.app>.)

For frontend work without Docker, run `npm install` then `npm run dev`, and start the API separately (`pip install -r requirements.txt`, then `uvicorn backend.main:app --port 8000`). The Vite dev server proxies `/api` to `http://localhost:8000`; set `API_PROXY_TARGET` to point it elsewhere.

## Features

- **One-click demo:** "Try the demo" on the sign-in screen opens a sample account with paper trades, journal entries, a watchlist, notes and quiz scores. The trades are picked from real past prices. Each visitor gets their own copy, which is deleted when they leave or within about a day. Demos can't use classes, practice reports or notifications.
- **Sign-in required.** Signed-out visitors only see the sign-in screen, which has working samples of a chart, a lesson question and a position-size calculator. Any deep link they opened (a lesson, say) is kept and shown after they sign in.
- **Overview:** a countdown to the market's next open or close, a ticker of the latest prices (with a pause button), your practice account's value and mix, S&P 500, Nasdaq, Dow and VIX, a price chart for any index or ticker with 1D / 1W / 1M / 3M / 1Y / 5Y ranges, your watchlist, and the day's biggest moves among 14 large caps.
- **Watchlist:** add any US-listed stock or ETF ticker, see price, today's change and a one-month trend, then sort, filter, or undo a removal. Saved to your account.
- **Real market data** from Yahoo Finance, Twelve Data or Tiingo, switchable per server and per user (see [Market data](#market-data)).
- **Paper trading:** practice with a simulated account (start with $10k, $25k, $100k or $1M of virtual cash) at real market prices. Market, limit and stop orders (stop-loss and buy stop, which become market orders when touched and can fill past the stop on a gap), an option to place a stop-loss automatically after a buy, buy and sell, positions with average cost and unrealized P&L, open orders you can cancel, order history and a reset that starts over. Fills use the server's latest price, limit orders fill once the price reaches them, and there's no short selling or margin.
- **Trade journal:** every ticket has an optional trade plan (setup, why you're trading, stop, target, confidence) with a live reward:risk readout. The Journal page shows win rate, realized P&L, average win and loss, profit factor, expectancy, a cumulative P&L curve, results by setup, how often each mistake happens and what it cost, and plain-language insights. You can review any trade afterwards: what happened, which mistakes you made, and how well you followed the plan. Trades from before an account reset stay in the journal.
- **Trading coach:** after every closed paper trade, a post-mortem checks it against your trade plan and flags habits such as trading without a plan or stop, moving or ignoring the stop, holding a loser, risking more than 2% of the account (or putting over 25% in one position), revenge trading within 30 minutes of a loss, cutting winners early and overtrading. It also notes what went well. The Journal page lists the habits the coach found and what each one cost.
- **Cool-down prompts:** before an order is placed, VANTIV checks for revenge trading after a recent loss, rapid-fire orders, chasing a stock that just spiked, sizing up after a loss, oversized risk and hitting a daily loss limit. If one applies, a prompt explains why and keeps "Place anyway" locked for 15–30 seconds. You can back out or carry on; the choice is recorded.
- **Lessons picked from your trading:** Learn and Journal recommend lessons based on the mistakes in your trades, for example the position sizing lesson after an oversized loss or the stop-loss lesson after holding past your stop.
- **Charts:** 20- and 50-period moving averages and RSI(14) on the paper trading chart and in the technical analysis lessons.
- **Real-world costs:** the Journal estimates what your paper trades would have kept after commissions, spread and short- or long-term capital gains tax, with assumptions you can edit.
- **Market context:** each lesson ends with "On a real chart", which shows two or three real tickers that illustrate the idea, with a note on what to look for, a live chart, recent headlines and a link to practice the idea in paper trading. The Overview and paper trading pages also show recent headlines for the selected ticker.
- **Getting started guide:** new accounts get a four-step guide (add a ticker, read a chart, place a paper trade, review it in the journal) with tips on each page. It can be dismissed and brought back from Help.
- **Portfolio and risk view:** on the Paper trading page, allocation by ticker, sector and asset type; concentration (largest position, top three, effective number of positions, largest sector); the loss if every stop is hit; and a "what if prices fall" scenario for the whole account, the largest position or one sector, with and without your stop orders.
- **Trade replay:** open any trade in the Journal to see the chart around it with buy and sell markers, the stop and target, and notes on the best and worst prices while the position was held.
- **Price alerts:** alerts on watchlist symbols for a price level, a percentage move today, RSI(14) crossing a level, or price crossing the 50-day average. They're checked while VANTIV is open and announced in the app.
- **Data freshness:** every quote shows when its price is from and whether it's live, delayed, from the last close or sample data. Settings shows each provider's recent status.
- **Benchmark comparison:** the paper account since its last reset next to the same cash in SPY, QQQ, VTI or DIA, with returns, the difference, the worst drop from a high and a plain explanation of the assumptions (price return only, no dividends or interest).
- **Practice challenges:** four guided scenarios (fix a concentrated portfolio, risk 1% per trade, build a long-term core, plan every trade). Each one starts from a set portfolio, tracks its goals as you trade and ends with a review of every choice.
- **Explainable coach:** each observation shows the rule behind it and the trade details that triggered it. Mark one as not right, with a reason and a note, and it stops counting toward habits and recommendations.
- **Your data:** download everything as JSON or your trades and journal as CSV, and import an export file. Backups of the paper account and journal are saved automatically before resets, restores, imports and challenges (up to 20 kept), and can be restored at any time.
- **Learning paths:** long-term investing, swing trading, options and company research, each a short ordered set of lessons with progress and a "next lesson" link.
- **Lesson review dates:** every lesson shows when it was last updated. Lessons on taxes, trading rules and fees say what can change and are due for review every six months; the admin dashboard lists each lesson's review date.
- **Site tour:** new accounts get a full-screen welcome and a short tour that highlights each part of the app. It can be skipped and taken again from Help or the command palette.
- **Watchlist notes and tags:** note why each symbol is on your list and tag it by strategy or topic, then filter or group the watchlist by tag.
- **Earnings and dividends:** the paper trading chart shows the next earnings date (marked when it's an estimate), ex-dividend date and dividend, with the source and fetch time. The order ticket warns when earnings are within two weeks, and positions show a badge.
- **Chart layouts:** save the chart range, moving averages, RSI and chart size as your default or as named layouts (up to six). The default also applies to the Overview chart.
- **Lesson bookmarks and notes:** bookmark lessons and select any passage to save it with your own note. Saved notes are listed on Learn, in each lesson, and next to the order ticket on Paper trading.
- **Trade calendar:** a month view on the Journal with your entries, exits and reviews, and the earnings and ex-dividend dates for symbols you hold or watch.
- **Practice reports:** create a private, read-only link to a journal period or a finished challenge to review with a teacher or mentor. You choose whether to include your written notes and name, and how long the link works (1 to 90 days). The email address is never shown, and reports can be deleted at any time.
- **What-if simulator:** see how a hypothetical buy would have done on past prices, with an optional stop and target. It's clearly labelled as a simulation, checks closes only and doesn't touch the paper account.
- **Milestones:** awarded for lessons, section tests, learning paths, journaling and habits such as always setting a stop. None are for trade count or profit.
- **Market replay:** trade a real stock's past prices one day at a time without knowing what comes next. Blind mode hides the ticker and dates until the end; future prices stay on the server. The result compares you with buying and holding, and shows the 20 days after you finished.
- **Review missed questions:** quiz questions you get wrong come back on a spaced-repetition schedule (1, 3, 7, 16 and 35 days) until they stick.
- **Glossary:** about 80 terms in plain language. Underlined terms in lessons, the Journal, Research and Options show the definition on hover, focus or tap, with links to the lesson and the full glossary.
- **Research:** key numbers for any stock or ETF (valuation, growth, margins, debt, cash flow, dividends; expense ratio for funds), each with a one-line explanation, plus an eight-question research checklist and a verdict saved per ticker.
- **Classes:** teachers create a class and share a join code, set lessons, section tests and challenges with due dates, and see a roster of each student's progress. Students' email, trades, notes and balances are never shown.
- **Options practice:** buy calls and puts with a separate practice balance. Prices are Black-Scholes estimates from past-year volatility, clearly labelled. Each contract shows a payoff diagram (at expiry and before), breakeven, maximum loss and the Greeks in plain words. Writing options isn't offered, and expired contracts settle automatically.
- **Goal planner:** a 1,000-run Monte Carlo of long-term investing with your starting amount, monthly contribution, stock/bond mix, fees, inflation and dividend reinvestment. It shows the range of outcomes, the chance of reaching a goal and what fees cost.
- **Installable app and alert notifications:** VANTIV can be installed from the browser (it's a PWA) and can send a notification when a price alert is triggered while the app is closed (see [Notifications](#notifications)).
- **Accessibility:** keyboard navigation with a skip link and focus management, labelled controls, charts with a text summary, arrow-key reading and a data table, and colour contrast checked in both themes.
- **Learn:** 29 lessons in 11 topics: investing basics; ETFs; taxes and costs (commissions, spreads, slippage, capital gains, losses and the wash-sale rule); market mechanics and orders (exchanges, indices, intraday/swing/long-term styles, market, limit, stop-loss, stop-limit and trailing stops); risk and psychology (position sizing, risk-to-reward, margin traps, writing and following a plan); fundamental analysis; technical analysis (candlesticks, trends, support and resistance, moving averages, RSI and MACD); valuation; portfolio risk; bonds; options. Each lesson has a 30-question bank; quizzes draw 5 questions (pass with 4). Each topic also has a 30-question section test (pass with 24).
- **Everything is saved to your account**, so it follows you to any device: watchlist, display name, completed lessons, every lesson quiz and section test score (best, latest and number of attempts), and preferences (theme, chart range, Learn level filter, market data source). Changes made while the server can't be reached are kept in the browser and sent when it's back. Progress from before accounts stored it is merged in on first sign-in.
- **Accounts:** sign up, sign in, sign out everywhere, change password, **reset a forgotten password** (by email, or with a link from an admin), delete account, and a list of your recent sign-ins.
- **Admin dashboard:** every account that has signed up, with filters, search and each user's sessions, watchlist size and lessons completed; sign-in activity; password reset links; disabling accounts and granting admin access.
- Light and dark themes, a command palette (Ctrl K) and a mobile layout with a quick Buy/Sell bar on Paper trading and the trade list first in the Journal.

## Market data

Prices and charts come from the backend's `/api/market/series` endpoint, which fetches from one of three providers, converts the result to a single format and caches it in memory (1 minute for 1D, longer for longer ranges). API keys stay on the server.

| Provider | Key | Notes |
|---|---|---|
| **Yahoo Finance** | None | Works out of the box and covers the real indexes, intraday and 5-year history. Unofficial: it can rate-limit or block, especially from cloud hosts. Turn it off with `YAHOO_ENABLED=false`. |
| **Twelve Data** | `TWELVE_DATA_API_KEY` | Free key at twelvedata.com. The free plan allows about 800 requests a day and 8 a minute; the Overview asks for about 20 symbols at once, so the first load can hit the per-minute limit until the cache warms up. |
| **Tiingo** | `TIINGO_API_KEY` | Free key at tiingo.com. Daily history for stocks and ETFs; intraday prices come from IEX. |

Twelve Data and Tiingo don't include index levels on their free plans, so with those providers the indexes are shown through the ETF that tracks them, and the app says so ("via SPY"): SPY for the S&P 500, QQQ for the Nasdaq, DIA for the Dow and VIXY for the VIX.

**Choosing a provider:**

- `MARKET_PROVIDER` sets the server default: `auto` (default), `yahoo`, `twelvedata` or `tiingo`. `auto` tries Yahoo first, then each provider that has a key, symbol by symbol, until one returns data. Setting a provider here puts it first in the `auto` order.
- Each user can override it in **Settings → Market data source**: Automatic, Yahoo Finance, Twelve Data, Tiingo (only those set up on the server can be picked), or Sample data.
- If no live source returns data for a symbol, the app falls back to built-in sample prices where it has them and labels them "Sample data". The sign-in page preview always uses sample data.

To add a key locally, put it in a `.env` file in the project root (it's git-ignored) or in `docker-compose.yml` under the `api` service:

```sh
TWELVE_DATA_API_KEY=your-key
TIINGO_API_KEY=your-key
MARKET_PROVIDER=auto
```

## API

Interactive docs: <https://vantiv.vercel.app/api/docs> (or `/api/docs` on a local copy). All paths below are relative to <https://vantiv.vercel.app>.

- `GET /api/health`
- `POST /api/auth/register` with `{ "email", "password", "display_name" }` (password 8–128 characters)
- `POST /api/auth/login` with `{ "email", "password" }`
- `POST /api/auth/logout`
- `GET /api/auth/me`, `PATCH /api/auth/me` with `{ "display_name" }`
- `POST /api/auth/password` with `{ "current_password", "new_password" }` (signs out other sessions)
- `POST /api/auth/delete-account` with `{ "password" }` (also deletes the account's watchlist, progress, settings, paper account, journal, alerts, backups, challenge history, watchlist notes, lesson notes and practice reports)
- `POST /api/auth/forgot` with `{ "email" }`: emails a reset link if email is set up (same answer whether or not the account exists; 3 per email per hour)
- `GET /api/auth/reset/{token}`: whether a reset link is still valid; `POST /api/auth/reset` with `{ "token", "password" }`: sets the new password, signs out every other session and signs in
- `GET /api/progress`: completed lessons, quiz results and settings
- `PUT /api/progress/lessons/{lesson_id}`, `POST /api/progress/results` with `{ "quiz_id", "kind": "lesson" | "section", "score", "total" }`, `PATCH /api/progress/settings` with any of `{ "theme", "range", "learn_level", "market_source", "guide", "learn_path", "tour" }`, `POST /api/progress/import`, `DELETE /api/progress` (resets lessons and scores)
- `GET /api/auth/activity`: your own recent sign-ins
- `GET /api/watchlist`, `POST /api/watchlist` with `{ "symbol": "NVDA", "company_name": "NVIDIA Corporation" }`, `DELETE /api/watchlist/{symbol}`
- `GET /api/market/series?symbols=AAPL,SPX&range=1D&provider=auto`: price history for up to 30 symbols. `range` is `1D`, `1W`, `1M`, `3M`, `1Y` or `5Y`; `provider` is `auto`, `yahoo`, `twelvedata` or `tiingo`. Returns `{ series: { SYMBOL: { source, proxy, name, prev_close, points: [[unix_seconds, price], …] } }, errors: { SYMBOL: message } }`.
- `GET /api/market/providers`: which providers are set up on the server
- `GET /api/market/news?symbol=AAPL&count=6`: recent headlines from Yahoo Finance (`{ items: [{ title, publisher, url, published_at, tickers }] }`), cached for 10 minutes
- `GET /api/paper`: the paper account (cash, equity, total and today's P&L), positions, this account's orders, and the allowed setups, mistakes and starting balances. Open limit orders that the price has reached fill when this is loaded.
- `POST /api/paper/orders` with `{ "symbol", "side": "buy" | "sell", "qty", "order_type": "market" | "limit" | "stop", "limit_price" (the limit, or the stop trigger), "setup", "thesis", "stop_price", "target_price", "confidence" }`, `POST /api/paper/orders/{id}/cancel`
- `PATCH /api/paper/orders/{id}/journal` with any of `{ "setup", "thesis", "stop_price", "target_price", "confidence", "review", "mistakes", "grade" }`
- `GET /api/paper/journal`: every filled trade, including those from before a reset (`current_account: false`)
- `GET /api/coach`: post-mortems for every closed trade, the habits found across trades with their cost, recommended lessons and how often cool-down prompts were heeded
- `POST /api/coach/check` with `{ "symbol", "side", "qty", "order_type", "limit_price", "stop_price" }`: cool-down prompts for an order before it's placed (`{ nudges: [{ code, title, message, cooldown, lesson }] }`)
- `POST /api/coach/events` with `{ "codes", "symbol", "action": "proceeded" | "cancelled" }`: records what happened after a prompt
- `POST /api/paper/reset` with `{ "starting_cash" }` (10000, 25000, 100000 or 1000000); a backup is saved first
- `GET /api/paper/performance?benchmark=SPY`: daily account value since the last reset next to `SPY`, `QQQ`, `VTI` or `DIA` bought with the same cash, with returns, difference and maximum drawdown (price return only)
- `POST /api/coach/corrections` with `{ "order_id", "code", "reason": "wrong-data" | "had-plan" | "intended" | "not-applicable" | "other", "note" }`: marks one observation on a trade as wrong; `DELETE /api/coach/corrections/{order_id}/{code}` undoes it
- `GET /api/alerts`: your alerts, checked against current prices (each fires once), with unseen count; `POST /api/alerts` with `{ "symbol", "kind", "value" }` where `kind` is `price_above`, `price_below`, `move_up`, `move_down`, `rsi_above`, `rsi_below`, `above_sma50` or `below_sma50`; `DELETE /api/alerts/{id}`, `POST /api/alerts/{id}/rearm`, `POST /api/alerts/seen`
- `GET /api/challenges`: the practice challenges, the one in progress with its goals, and past attempts; `POST /api/challenges/start` with `{ "challenge_id" }` (backs up and resets the paper account), `POST /api/challenges/finish` (returns the review), `POST /api/challenges/abandon`, `GET /api/challenges/runs/{id}`
- `GET /api/data/export`: everything stored for your account as a JSON download; `GET /api/data/trades.csv`: filled trades with journal entries
- `GET /api/data/backups`, `POST /api/data/backups` with `{ "label" }`, `POST /api/data/backups/{id}/restore` (backs up the current state first), `DELETE /api/data/backups/{id}`
- `GET /api/watchlist/notes`: `{ notes: { SYMBOL: { note, tags, updated_at } }, tags }`; `PUT /api/watchlist/notes/{symbol}` with `{ "note", "tags" }` (up to 8 tags; an empty note with no tags removes the entry)
- `GET /api/notes`, `POST /api/notes` with `{ "lesson_id", "kind": "bookmark" | "snippet", "quote", "note" }`, `PATCH /api/notes/{id}` with `{ "note" }`, `DELETE /api/notes/{id}`: lesson bookmarks and saved passages
- `GET /api/market/events?symbols=AAPL,MSFT`: next earnings date (and whether it's estimated), ex-dividend and payment dates, dividend rate and yield, and the last dividend, from Yahoo Finance, for up to 20 symbols, with `fetched_at`
- `PUT /api/progress/chart-layouts` with `{ "default": layout | null, "saved": [{ "name", …layout }] }` where a layout is `{ "range", "sma20", "sma50", "rsi", "size": "compact" | "standard" | "tall" }`
- `GET /api/reports`, `POST /api/reports` with `{ "kind": "journal" | "challenge", "start", "end", "run_id", "title", "include_notes", "include_name", "days_valid" }` (returns the link token once; only its hash is stored), `DELETE /api/reports/{id}`; `GET /api/reports/shared/{token}`: the report, no sign-in needed (404 once expired or deleted)
- `POST /api/data/import` with a JSON export: replaces the paper account and journal, and adds the file's watchlist symbols and completed lessons

- `GET /api/replay`: the active replay, past results and choices; `POST /api/replay` with `{ "symbol" (optional), "blind", "cash" }` starts one; `GET /api/replay/{id}`; `POST /api/replay/{id}/step` with `{ "count" }` (1–20); `POST /api/replay/{id}/trade` with `{ "side", "qty", "note" }`; `POST /api/replay/{id}/finish`
- `GET /api/review`: due and upcoming quiz review items with counts; `POST /api/review/missed` with `{ "items": [{ "question_id" }] }`; `POST /api/review/{question_id}` with `{ "correct" }`; `DELETE /api/review/{question_id}`
- `GET /api/market/fundamentals?symbol=AAPL`: valuation, growth, margins, balance sheet, dividend and fund figures from Yahoo Finance (cached 6 hours)
- `GET /api/research`, `GET /api/research/{symbol}`, `PUT /api/research/{symbol}` with `{ "answers": { "business": "…" }, "verdict": "" | "research" | "watch" | "own" | "pass" }` (an empty note is deleted)
- `GET /api/classes`: classes you teach and have joined; `POST /api/classes` with `{ "name" }`; `POST /api/classes/join` with `{ "code" }`; `GET /api/classes/{id}` (roster for the teacher, your assignments for a student); `PATCH /api/classes/{id}`, `DELETE /api/classes/{id}`, `POST /api/classes/{id}/code` (new code), `POST /api/classes/{id}/leave`, `DELETE /api/classes/{id}/members/{user_id}`, `POST /api/classes/{id}/assignments` with `{ "kind": "lesson" | "test" | "challenge", "ref", "note", "due" }`, `DELETE /api/classes/{id}/assignments/{assignment_id}`
- `GET /api/options`: the options practice account, positions with estimated quotes, history and anything settled at expiry; `GET /api/options/chain?symbol=SPY&expiry=2027-01-15`; `POST /api/options/orders` with `{ "symbol", "kind": "call" | "put", "strike", "expiry", "side": "buy" | "sell", "qty", "thesis" }`; `POST /api/options/reset` with `{ "starting_cash" }` (10000 or 25000)
- `GET /api/push/config`; `POST /api/push/subscribe` with a browser `PushSubscription` (`{ "endpoint", "keys": { "p256dh", "auth" } }`); `POST /api/push/unsubscribe` with `{ "endpoint" }`; `POST /api/push/test`
- `GET /api/cron/alerts` with `Authorization: Bearer $CRON_SECRET`: checks active alerts for everyone with notifications on and sends them (for the scheduler, not browsers)

Everything except health, register, login and the cron endpoint requires a signed-in session.

Admin API (admin session required): `GET /api/admin/stats`, `GET /api/admin/users?q=`, `GET /api/admin/events?user_id=&failed=true&limit=`, `PATCH /api/admin/users/{id}` with `{ "is_admin", "disabled" }`, `POST /api/admin/users/{id}/sign-out`, `POST /api/admin/users/{id}/reset-link` (a one-time password reset link, valid 24 hours).

## Signing in

- **Users** create an account at `/#/signup` and sign in at `/#/signin`. Settings → Account shows their recent sign-ins (time, device, IP) and lets them change their password, sign out, or delete the account.
- **Admins** sign in at `/#/admin`. Admin accounts can't be created from the website. Create the first one from the server:

  ```sh
  docker compose exec api python -m backend.manage create-admin you@example.com --name "Your Name"
  # without Docker: python -m backend.manage create-admin you@example.com
  python -m backend.manage list-admins
  ```

  On Vercel, where the database password can't be downloaded, use `ADMIN_EMAILS` instead: register the account on the site, add its email to `ADMIN_EMAILS` (comma-separated) in the project's environment variables, redeploy, and sign in. The account becomes an admin on that sign-in. The list never creates accounts, and a wrong password never promotes anyone; you can remove the variable once the admin exists.

  The command asks for a password (or reads `ADMIN_PASSWORD`). If the email already has an account, it is given admin access and keeps its password. After that, admins can promote other users from the dashboard.
- **Forgot password:** "Forgot password?" on the sign-in screen emails a one-time link (valid 1 hour) when `RESEND_API_KEY` is set. Without it, the screen tells people to ask an admin, who can create a reset link (valid 24 hours) from the dashboard and send it to them. Either way, setting a new password signs the account out everywhere else, and a new link cancels older ones. Only a hash of each reset token is stored.
- The admin dashboard shows totals (users, sign-ups, sign-ins, failed sign-ins, active sessions), **every account that has signed up** (newest first, filter by admins or disabled, search by email or name) with last sign-in, sessions, watchlist size and lessons completed, and a sign-in activity log with device and IP, including password resets. Admins can sign a user out everywhere, disable or re-enable an account, and grant or remove admin access. Admins can't disable or demote themselves, and the last admin can't delete their own account.

### Authentication

- Passwords are hashed with salted scrypt (Python standard library); plain-text passwords are never stored or returned.
- Signing in sets a `vantiv_session` cookie that is `HttpOnly` and `SameSite=Lax`. The database stores only a SHA-256 hash of the session token. Sessions last `SESSION_DAYS` (default 30).
- Failed sign-ins are rate limited: 10 per email or 20 per client address in 15 minutes. The limiter is in memory, so it applies per API process.
- Set `COOKIE_SECURE=true` when serving over HTTPS. Set `TRUST_PROXY_HEADERS=true` only when the API sits behind a proxy that sets `X-Real-IP` (the Docker Compose nginx does). Both are on automatically on Vercel.
- Data lives in the `users`, `auth_sessions`, `login_events`, `user_watchlist_items`, `lesson_completions`, `quiz_results`, `user_settings` and `password_resets` tables, created automatically on startup or on the first request. The old shared `watchlist_items` table is no longer used and is not migrated.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` (or `POSTGRES_URL`) | local Postgres | Any Postgres URL, including `postgres://…?sslmode=require` from Neon, Vercel or Supabase. SQLite (`sqlite+aiosqlite:///…`) works for testing. |
| `MARKET_PROVIDER` | `auto` | Default market data source. |
| `YAHOO_ENABLED` | `true` | Set to `false` to never call Yahoo Finance. |
| `TWELVE_DATA_API_KEY` | empty | Enables Twelve Data. |
| `TIINGO_API_KEY` | empty | Enables Tiingo. |
| `ADMIN_EMAILS` | empty | Emails promoted to admin when they next sign in with their password. |
| `RESEND_API_KEY` | empty | Enables "Forgot password?" emails through [Resend](https://resend.com) (free tier available). |
| `EMAIL_FROM` | `VANTIV <onboarding@resend.dev>` | Sender for reset emails. Resend's test sender only delivers to your own Resend address; verify a domain to email anyone. |
| `SITE_URL` | the request's address | Public address used in emailed reset links, e.g. `https://vantiv.vercel.app`. |
| `SESSION_DAYS` | `30` | How long a sign-in lasts. |
| `COOKIE_SECURE` | `false` (`true` on Vercel) | Only send the session cookie over HTTPS. |
| `TRUST_PROXY_HEADERS` | `false` (`true` on Vercel) | Use `X-Real-IP` for rate limiting. |
| `REDIS_URL` | empty | Optional; only the health check uses it. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | empty | Turn on alert notifications. Generate a pair with `python -m backend.manage vapid-keys`. |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | Contact address sent to push services, e.g. `mailto:you@example.com`. |
| `CRON_SECRET` | empty | Protects `/api/cron/alerts`. Any long random string; Vercel Cron sends it automatically. |
| `CORS_ORIGINS` | `http://localhost:5173` | Only needed if the frontend is served from a different origin than the API. |

## Notifications

Price alerts always show in the app. To also send them as notifications while VANTIV is closed:

1. Generate keys on your own machine: `python -m backend.manage vapid-keys`. It prints `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
2. In Vercel → Settings → Environment Variables, add those two, `VAPID_SUBJECT` (`mailto:` and your email) and `CRON_SECRET` (a long random string, e.g. from `python -c "import secrets; print(secrets.token_urlsafe(32))"`). Redeploy.
3. Users turn notifications on in Settings → Alert notifications. On iPhone and iPad, the app has to be added to the Home Screen first.

Alerts are checked by a scheduled call to `/api/cron/alerts`. `vercel.json` runs it once each weekday after the close, which is all Vercel's free plan allows. For checks every 15 minutes during market hours, turn on the GitHub Actions workflow in `.github/workflows/alerts-cron.yml`: add `CRON_SECRET` as a repository secret and a repository variable `ALERTS_CRON` set to `on` (and `APP_URL` if the site isn't at vantiv.vercel.app). Keep the keys and secret out of the repository.

## Tests

The suites in `tests/` cover the API (`tests/api`) and the app in a real browser (`tests/browser`, headless Chrome). They use throwaway databases and made-up market data, so they need no keys and never touch your own data.

```sh
pip install -r requirements-dev.txt
npm install
npm test                          # everything
python tests/run.py api           # API only
python tests/run.py browser       # browser only
python tests/run.py demo tour     # suites by name
```

Ports 5199 and 8099 and up need to be free. Set `CHROME_PATH` if Chrome isn't in a usual place, and `SCREENSHOTS` to a folder to save screenshots.

GitHub Actions runs the type check, the production build and every suite on each push and pull request ([tests.yml](.github/workflows/tests.yml)). Vercel deploys `main` on its own schedule, so a failing run doesn't stop a deployment unless you require the checks to pass first.

## Deploy to Vercel

The live deployment is <https://vantiv.vercel.app>. The repo is ready to import into Vercel as-is: the Vite frontend is built to static files, and the FastAPI backend runs as a single Python function (`api/index.py`) that `vercel.json` routes every `/api/*` request to. Both are served from the same domain, so no CORS setup is needed.

1. **Import the repo** at vercel.com → Add New → Project, and pick this GitHub repository. The settings in `vercel.json` are picked up automatically; don't override the build command or output directory.
2. **Add a Postgres database.** In the project, open Storage → Create → **Neon** (Postgres) and connect it to the project. This sets `DATABASE_URL` (or `POSTGRES_URL`) for you. Any hosted Postgres works; set `DATABASE_URL` to its connection string yourself.
3. **Add market data keys (recommended).** Yahoo Finance often rate-limits Vercel's servers, so add `TWELVE_DATA_API_KEY` and/or `TIINGO_API_KEY` under Settings → Environment Variables. With `MARKET_PROVIDER=auto`, they're used whenever Yahoo fails. Redeploy after adding variables.
4. **Deploy.** The tables are created on the first request.
5. **Create your admin account** from your own machine, pointed at the same database (copy the connection string from the Neon dashboard):

   ```bash
   pip install -r requirements.txt
   DATABASE_URL="postgres://…" python -m backend.manage create-admin you@example.com --name "Your name"
   ```

**If the site says "Can't reach VANTIV":** the sign-in screen now shows the reason underneath. "No database is connected" means step 2 is missing. If <https://vantiv.vercel.app/api/health> shows Vercel's own "NOT_FOUND" page, the deployment is from a commit without the API: check under Settings → Git that the project is connected to this repository's `main` branch, then redeploy the latest commit.

On Vercel the API automatically sends the session cookie only over HTTPS, trusts Vercel's `X-Real-IP` header for rate limiting, and opens a fresh database connection per request. Redis isn't needed there. Because functions run as separate short-lived instances, the sign-in rate limit and the market data cache are per instance, so they're weaker than on a single server.

## Stack

React 18, TypeScript, Vite, Python, FastAPI, SQLAlchemy, PostgreSQL, and Docker. Market data from Yahoo Finance, Twelve Data or Tiingo.
