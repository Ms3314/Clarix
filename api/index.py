# Vercel entrypoint: exposes the FastAPI app (imports are absolute from the repo root).
from backend.main import app  # noqa: F401
