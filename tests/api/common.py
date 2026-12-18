"""Shared by the API suites: puts the repository on the import path and counts checks."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
BASE = os.environ.get('API_URL', 'http://127.0.0.1:8099')  # for the suites that talk to a running server
DB = os.environ.get('TEST_DB', '')
failed: list[str] = []


def check(name, ok, detail=''):
    print(f'{"PASS" if ok else "FAIL"}  {name}' + (f'  — {detail}' if detail != '' and not ok else ''))
    if not ok:
        failed.append(name)


def finish():
    print(f'{len(failed)} failed' if failed else 'All checks passed')
    sys.exit(1 if failed else 0)
