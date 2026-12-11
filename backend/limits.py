"""Per-day upload cap per classroom, and GET /usage.

Tutor answers and AI quizzes are limited by cost, per person: see backend/budget.py. Uploads belong to a classroom,
so they keep a simple count here: one counter row per (scope, UTC day) in the app database, so the cap holds across
serverless instances and deleting a file does not give the use back.
"""
import os
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend import budget
from backend.auth import get_current_user
from backend.Database import get_db
from backend.demo import is_demo_user
from backend.models import Classroom, UsageCounter, Users

UPLOAD_LIMIT = int(os.getenv("DAILY_CLASSROOM_UPLOAD_LIMIT", "20"))           # per classroom

RESETS = "It resets at midnight UTC."

router = APIRouter(prefix="/usage", tags=["usage"])


def _today() -> str:
    return datetime.utcnow().strftime("%Y-%m-%d")


def _used(db: Session, scope: str) -> int:
    row = db.query(UsageCounter.used).filter(UsageCounter.scope == scope, UsageCounter.day == _today()).first()
    return row[0] if row else 0


def _consume(db: Session, scope: str, limit: int, message: str) -> None:
    """Count one use, or raise 429. A single statement, so parallel requests cannot get past the limit."""
    counted = None
    if limit > 0:
        counted = db.execute(
            text(
                "INSERT INTO usage_counters (scope, day, used) VALUES (:scope, :day, 1) "
                "ON CONFLICT (scope, day) DO UPDATE SET used = usage_counters.used + 1 "
                "WHERE usage_counters.used < :limit RETURNING used"
            ),
            {"scope": scope, "day": _today(), "limit": limit},
        ).first()
        db.commit()
    if counted is None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=message)


def _upload_message() -> str:
    return f"This classroom has reached its {UPLOAD_LIMIT} uploads for today. {RESETS}"


def check_upload(db: Session, classroom_id) -> None:
    """Fail before the browser sends the file. Does not count."""
    if _used(db, f"upload:{classroom_id}") >= UPLOAD_LIMIT:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=_upload_message())


def consume_upload(db: Session, classroom_id) -> None:
    _consume(db, f"upload:{classroom_id}", UPLOAD_LIMIT, _upload_message())


def _meter(db: Session, scope: str, limit: int) -> dict:
    used = min(_used(db, scope), limit)
    return {"limit": limit, "used": used, "remaining": limit - used}


@router.get("")
def my_usage(user: Users = Depends(get_current_user), db: Session = Depends(get_db)):
    """Percent of today's and this month's allowance left, plus upload meters for teachers (not demo accounts)."""
    classrooms = []
    if user.role == "teacher" and not is_demo_user(user):
        classrooms = db.query(Classroom).filter(Classroom.teacher_id == user.id).order_by(Classroom.created_at).all()
    return {
        **budget.status(db, user),
        "uploads": [
            {"classroom_id": str(c.id), "name": c.name, **_meter(db, f"upload:{c.id}", UPLOAD_LIMIT)}
            for c in classrooms
        ],
    }
