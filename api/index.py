# Vercel serverless entry point. vercel.json routes every /api/* request here, and the
# FastAPI app (whose routes already start with /api) handles it.
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.main import app  # noqa: E402,F401
