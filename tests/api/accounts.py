"""Sign-up, sessions, passwords, rate limits, the admin API and account deletion, against a running server."""
import sqlite3
import time
import httpx
from common import BASE, DB, check, finish

for _ in range(60):
    try:
        httpx.get(f'{BASE}/api/health', timeout=2); break
    except httpx.HTTPError:
        time.sleep(0.5)

a = httpx.Client(base_url=BASE)
check('me without cookie is 401', a.get('/api/auth/me').status_code == 401)
check('watchlist requires sign-in', a.get('/api/watchlist').status_code == 401)
check('bad email rejected', a.post('/api/auth/register', json={'email': 'nope', 'password': 'longenough'}).status_code == 422)
check('short password rejected', a.post('/api/auth/register', json={'email': 'a@example.com', 'password': 'short'}).status_code == 422)

r = a.post('/api/auth/register', json={'email': '  Alice@Example.com ', 'password': 'correct horse', 'display_name': 'Alice'})
check('register', r.status_code == 201 and r.json()['email'] == 'alice@example.com', r.text)
cookie = r.headers.get('set-cookie', '')
check('cookie is HttpOnly + SameSite=Lax', 'httponly' in cookie.lower() and 'samesite=lax' in cookie.lower(), cookie)
check('password hash never returned', 'password' not in r.text)
check('me after register', a.get('/api/auth/me').json().get('display_name') == 'Alice')
check('duplicate email (any case) is 409', httpx.post(f'{BASE}/api/auth/register', json={'email': 'ALICE@example.com', 'password': 'whatever123'}).status_code == 409)

token = a.cookies.get('vantiv_session')
rows = sqlite3.connect(DB).execute('select token_hash from auth_sessions').fetchall()
check('raw session token not stored', token and all(token not in row[0] for row in rows) and len(rows) == 1, rows)
stored = sqlite3.connect(DB).execute("select password_hash from users where email='alice@example.com'").fetchone()[0]
check('password stored as scrypt hash', stored.startswith('scrypt$') and 'correct horse' not in stored)

check('add NVDA', a.post('/api/watchlist', json={'symbol': 'nvda', 'company_name': 'NVIDIA'}).status_code == 201)
check('duplicate symbol is 409', a.post('/api/watchlist', json={'symbol': 'NVDA'}).status_code == 409)
a.post('/api/watchlist', json={'symbol': 'AAPL'})
check('list own watchlist', [i['symbol'] for i in a.get('/api/watchlist').json()] == ['AAPL', 'NVDA'])

b = httpx.Client(base_url=BASE)
b.post('/api/auth/register', json={'email': 'bob@example.com', 'password': 'bobs password'})
check('second user has empty watchlist', b.get('/api/watchlist').json() == [])
check('cannot delete another user\'s symbol', b.delete('/api/watchlist/NVDA').status_code == 404)
check('same symbol allowed for a different user', b.post('/api/watchlist', json={'symbol': 'NVDA'}).status_code == 201)
check('first user still has NVDA', 'NVDA' in [i['symbol'] for i in a.get('/api/watchlist').json()])

check('logout', a.post('/api/auth/logout').status_code == 204)
check('me after logout is 401', a.get('/api/auth/me').status_code == 401)
check('wrong password is 401', a.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'wrong one'}).status_code == 401)
r = a.post('/api/auth/login', json={'email': 'ALICE@example.com', 'password': 'correct horse'})
check('login (case-insensitive email)', r.status_code == 200, r.text)
check('unknown email gives same error', httpx.post(f'{BASE}/api/auth/login', json={'email': 'ghost@example.com', 'password': 'x'}).json()['detail'] == 'Email or password is incorrect.')

check('update display name', a.patch('/api/auth/me', json={'display_name': ' Al '}).json()['display_name'] == 'Al')

other = httpx.Client(base_url=BASE)
other.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'correct horse'})
check('second browser signed in', other.get('/api/auth/me').status_code == 200)
check('password change needs current password', a.post('/api/auth/password', json={'current_password': 'nope', 'new_password': 'new password 1'}).status_code == 400)
check('change password', a.post('/api/auth/password', json={'current_password': 'correct horse', 'new_password': 'new password 1'}).status_code == 204)
check('this browser stays signed in', a.get('/api/auth/me').status_code == 200)
check('other browsers signed out', other.get('/api/auth/me').status_code == 401)
check('old password no longer works', httpx.post(f'{BASE}/api/auth/login', json={'email': 'alice@example.com', 'password': 'correct horse'}).status_code == 401)

c = httpx.Client(base_url=BASE)
codes = [c.post('/api/auth/login', json={'email': 'bob@example.com', 'password': f'guess {i}'}).status_code for i in range(11)]
check('rate limit after 10 failures', codes == [401] * 10 + [429], codes)
check('rate limit also blocks correct password', c.post('/api/auth/login', json={'email': 'bob@example.com', 'password': 'bobs password'}).status_code == 429)
check('spoofed X-Real-IP does not bypass', httpx.post(f'{BASE}/api/auth/login', headers={'X-Real-IP': '203.0.113.9'}, json={'email': 'bob@example.com', 'password': 'bobs password'}).status_code == 429)
check('other accounts unaffected', httpx.post(f'{BASE}/api/auth/login', json={'email': 'alice@example.com', 'password': 'new password 1'}).status_code == 200)

# ---- Admin ----
check('non-admin gets 403 from admin API', a.get('/api/admin/users').status_code == 403)
check('signed-out gets 401 from admin API', httpx.get(f'{BASE}/api/admin/stats').status_code == 401)
check('me reports is_admin false', a.get('/api/auth/me').json()['is_admin'] is False)
adm = httpx.Client(base_url=BASE)
r = adm.post('/api/auth/login', json={'email': 'admin@example.com', 'password': 'admin password 1'})
check('admin created by CLI can sign in', r.status_code == 200 and r.json()['is_admin'] is True, r.text)
st = adm.get('/api/admin/stats').json()
check('stats', st['users'] == 3 and st['admins'] == 1 and st['failed_logins_24h'] >= 12, st)
users = adm.get('/api/admin/users').json()
alice = next(u for u in users if u['email'] == 'alice@example.com')
check('user list has sessions + watchlist counts', alice['active_sessions'] >= 1 and alice['watchlist_count'] == 2 and alice['last_login_at'], alice)
check('user search', [u['email'] for u in adm.get('/api/admin/users', params={'q': 'BOB'}).json()] == ['bob@example.com'])
ev = adm.get('/api/admin/events', params={'user_id': alice['id']}).json()
kinds = {(e['kind'], e['success']) for e in ev}
check('alice events recorded', {('signup', True), ('login', True), ('login', False), ('logout', True), ('password_change', True)} <= kinds, kinds)
check('events store IP + user agent', all(e['ip'] and e['user_agent'].startswith('python-httpx') for e in ev))
failed = adm.get('/api/admin/events', params={'failed': 'true'}).json()
check('failed filter', failed and all(not e['success'] for e in failed) and any(e['detail'] == 'unknown_email' and e['email'] == 'ghost@example.com' for e in failed))
check('admin cannot demote self', adm.patch(f"/api/admin/users/{r.json()['id']}", json={'is_admin': False}).status_code == 400)
check('admin cannot disable self', adm.patch(f"/api/admin/users/{r.json()['id']}", json={'disabled': True}).status_code == 400)
check('sign user out everywhere', adm.post(f"/api/admin/users/{alice['id']}/sign-out").json()['active_sessions'] == 0)
check('alice signed out', a.get('/api/auth/me').status_code == 401)
a.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'new password 1'})
check('disable user', adm.patch(f"/api/admin/users/{alice['id']}", json={'disabled': True}).json()['disabled'] is True)
check('disabled user loses session', a.get('/api/auth/me').status_code == 401)
r = a.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'new password 1'})
check('disabled user cannot sign in', r.status_code == 403 and 'disabled' in r.json()['detail'], r.text)
check('disabled + wrong password gives generic error', a.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'nope nope'}).status_code == 401)
adm.patch(f"/api/admin/users/{alice['id']}", json={'disabled': False})
check('re-enabled user can sign in', a.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'new password 1'}).status_code == 200)
check('promote to admin', adm.patch(f"/api/admin/users/{alice['id']}", json={'is_admin': True}).json()['is_admin'] is True)
check('promoted user can use admin API', a.get('/api/admin/stats').status_code == 200)
adm.patch(f"/api/admin/users/{alice['id']}", json={'is_admin': False})
check('demoted user loses admin API', a.get('/api/admin/stats').status_code == 403)
own = a.get('/api/auth/activity').json()
check('user sees own activity only', own and all(e['user_id'] == alice['id'] for e in own))

check('delete account needs password', b.post('/api/auth/delete-account', json={'password': 'nope'}).status_code == 400)
check('delete account', b.post('/api/auth/delete-account', json={'password': 'bobs password'}).status_code == 204)
check('deleted user signed out', b.get('/api/auth/me').status_code == 401)
left = sqlite3.connect(DB).execute("select count(*) from user_watchlist_items w join users u on u.id = w.user_id where u.email = 'bob@example.com'").fetchone()[0]
orphans = sqlite3.connect(DB).execute('select count(*) from user_watchlist_items where user_id not in (select id from users)').fetchone()[0]
check('deleted user data removed', left == 0 and orphans == 0, (left, orphans))

finish()
