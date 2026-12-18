"""Runs VANTIV's tests. Nothing here touches a real database or the internet: each run uses throwaway SQLite
files and the pretend market data in tests/server.py.

    python tests/run.py                  everything
    python tests/run.py api              the API suites only (fast)
    python tests/run.py browser          the browser suites only (needs Node, Chrome and `npm install`)
    python tests/run.py demo trading     suites by name

Suites run side by side, a few at a time; --jobs changes how many.

Set SCREENSHOTS to a folder to keep screenshots from the browser suites.
"""
import argparse
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = sorted(p.stem for p in (ROOT / 'tests/api').glob('*.py') if p.stem != 'common')
BROWSER = sorted(p.stem for p in (ROOT / 'tests/browser').glob('*.mjs') if p.stem != 'lib')
NEEDS_SERVER = {'accounts', 'coach'}  # API suites that go over HTTP instead of calling the app in-process
API_PORT, WEB_PORT = 8099, 5199
ADMIN = ('admin@example.com', 'admin password 1')


def environment(db: Path, port: int = API_PORT) -> dict[str, str]:
    """A clean environment. Anything that could reach a real service is blanked, whatever .env says."""
    blank = ('REDIS_URL', 'RESEND_API_KEY', 'SITE_URL', 'ADMIN_EMAILS', 'TWELVE_DATA_API_KEY', 'TIINGO_API_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'CRON_SECRET')
    return {**os.environ, **{k: '' for k in blank}, 'DATABASE_URL': f'sqlite+aiosqlite:///{db.as_posix()}', 'MARKET_PROVIDER': 'auto', 'YAHOO_ENABLED': 'true', 'COOKIE_SECURE': 'false',
            'TRUST_PROXY_HEADERS': 'false', 'SERVERLESS': 'false', 'API_URL': f'http://127.0.0.1:{port}', 'API_PROXY_TARGET': f'http://127.0.0.1:{port}',
            'BASE_URL': f'http://localhost:{WEB_PORT}', 'TEST_DB': str(db), 'TEST_PYTHON': sys.executable, 'ADMIN_PASSWORD': ADMIN[1], 'PYTHONIOENCODING': 'utf-8', 'PYTHONUTF8': '1'}


class Service:
    """A background program that is ready once its URL answers, and is stopped on the way out."""

    def __init__(self, name: str, command: list[str], url: str, env: dict[str, str], log: Path):
        self.name, self.command, self.url, self.env, self.log = name, command, url, env, log

    def __enter__(self):
        try:
            urllib.request.urlopen(self.url, timeout=2)
            raise SystemExit(f'Something is already running at {self.url}. Stop it first.')
        except OSError:
            pass
        self.out = self.log.open('w', encoding='utf-8')
        self.process = subprocess.Popen(self.command, cwd=ROOT, env=self.env, stdout=self.out, stderr=subprocess.STDOUT)
        for _ in range(120):
            try:
                urllib.request.urlopen(self.url, timeout=2)
                return self
            except OSError:
                if self.process.poll() is not None:
                    break
                time.sleep(0.5)
        self.__exit__()
        raise SystemExit(f'The {self.name} didn’t start:\n{self.log.read_text(encoding="utf-8")[-3000:]}')

    def __exit__(self, *_):
        self.process.terminate()
        try:
            self.process.wait(10)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.out.close()


def api_server(env: dict[str, str], folder: Path, port: int = API_PORT) -> Service:
    subprocess.run([sys.executable, '-m', 'backend.manage', 'create-admin', ADMIN[0], '--name', 'Admin'], cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL)
    command = [sys.executable, '-m', 'uvicorn', 'tests.server:app', '--port', str(port), '--log-level', 'warning']
    return Service('API server', command, f'http://127.0.0.1:{port}/api/health', env, folder / f'api-{port}.log')


def run(label: str, command: list[str], env: dict[str, str], timeout: int) -> bool:
    started = time.time()
    try:
        done = subprocess.run(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
        output, ok = done.stdout.decode('utf-8', 'replace'), done.returncode == 0
    except subprocess.TimeoutExpired as error:
        output, ok = (error.stdout or b'').decode('utf-8', 'replace') + f'\nStopped after {timeout} seconds.', False
    passed = len(re.findall(r'^PASS', output, re.M))
    print(f'{"ok  " if ok else "FAIL"}  {label:<24} {passed:>4} checks  {time.time() - started:>5.0f}s', flush=True)
    if not ok:
        failures = re.findall(r'^FAIL.*', output, re.M)
        tail = output.strip().splitlines()[-12:]
        print('\n'.join(f'      {line[:600]}' for line in [*failures, '...', *tail]), flush=True)
        if os.environ.get('GITHUB_ACTIONS'):  # shows the reason on the run's page, not only in the log
            print('\n'.join(f'::error title={label}::{line[:300]}' for line in (failures or tail[-3:])[:5]), flush=True)
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description='Run the VANTIV tests.')
    parser.add_argument('names', nargs='*', help='"api", "browser" or suite names; everything when left out')
    parser.add_argument('--jobs', type=int, default=max(1, min(4, (os.cpu_count() or 2) // 2)), help='how many suites run at once')
    args = parser.parse_args()
    names = args.names or ['api', 'browser']
    unknown = [n for n in names if n not in ('api', 'browser', *API, *BROWSER)]
    if unknown:
        parser.error(f'unknown suite: {", ".join(unknown)}. API: {", ".join(API)}. Browser: {", ".join(BROWSER)}.')
    api = [s for s in API if 'api' in names or s in names]
    browser = [s for s in BROWSER if 'browser' in names or s in names]

    def run_api(suite: str) -> str | None:
        port = API_PORT + 1 + api.index(suite)
        env = environment(folder / f'api-{suite}.db', port)
        command = [sys.executable, f'tests/api/{suite}.py']
        if suite in NEEDS_SERVER:
            with api_server(env, folder, port):
                ok = run(f'api/{suite}', command, env, 180)
        else:
            ok = run(f'api/{suite}', command, env, 180)
        return None if ok else f'api/{suite}'

    def run_browser(suite: str) -> str | None:
        command, own = ['node', f'tests/browser/{suite}.mjs'], {**web_env, 'CDP_PORT': str(9399 + browser.index(suite))}
        # Browser suites wait on real rendering, so a busy machine can miss a step. They get one more go, and a retry is always shown.
        ok = run(f'browser/{suite}', command, own, 900) or run(f'browser/{suite} (retry)', command, own, 900)
        return None if ok else f'browser/{suite}'

    results: list[str | None] = []
    with tempfile.TemporaryDirectory(prefix='vantiv-tests-', ignore_cleanup_errors=True) as temp, ThreadPoolExecutor(max(1, args.jobs)) as pool:
        folder = Path(temp)
        results += pool.map(run_api, api)
        if browser:
            web_env = environment(folder / 'browser.db')
            vite = ['node', 'node_modules/vite/bin/vite.js', '--port', str(WEB_PORT), '--strictPort']
            with api_server(web_env, folder), Service('web server', vite, f'http://localhost:{WEB_PORT}/', web_env, folder / 'web.log'):
                results += pool.map(run_browser, browser)
    failed = [name for name in results if name]
    print(f'\nFailed: {", ".join(failed)}' if failed else '\nAll suites passed.')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
