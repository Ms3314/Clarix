"""Daily usage caps, because tutor answers, quizzes and uploads all spend OpenRouter credits.

One counter row per (scope, UTC day) in the app database, so the caps hold across serverless instances and
deleting a chat, quiz or file does not give the use back. The shared demo accounts get their own smaller caps.
"""
import os
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.auth import get_current_user
from backend.Database import get_db
from backend.demo import is_demo_user
from backend.models import Classroom, UsageCounter, Users

TUTOR_LIMIT = int(os.getenv("DAILY_TUTOR_LIMIT", "40"))                       # per user
QUIZ_LIMIT = int(os.getenv("DAILY_QUIZ_LIMIT", "10"))                         # per user
UPLOAD_LIMIT = int(os.getenv("DAILY_CLASSROOM_UPLOAD_LIMIT", "20"))           # per classroom
DEMO_TUTOR_LIMIT = int(os.getenv("DEMO_DAILY_TUTOR_LIMIT", "15"))
DEMO_QUIZ_LIMIT = int(os.getenv("DEMO_DAILY_QUIZ_LIMIT", "3"))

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


def _tutor(user: Users) -> tuple[str, int]:
    return f"tutor:{user.id}", DEMO_TUTOR_LIMIT if is_demo_user(user) else TUTOR_LIMIT


def _quiz(user: Users) -> tuple[str, int]:
    return f"quiz:{user.id}", DEMO_QUIZ_LIMIT if is_demo_user(user) else QUIZ_LIMIT


def consume_tutor(db: Session, user: Users) -> None:
    scope, limit = _tutor(user)
    who = "The demo allows" if is_demo_user(user) else "You have used all"
    _consume(db, scope, limit, f"{who} {limit} tutor questions for today. {RESETS}")


def consume_quiz(db: Session, user: Users) -> None:
    scope, limit = _quiz(user)
    who = "The demo allows" if is_demo_user(user) else "You have used all"
    _consume(db, scope, limit, f"{who} {limit} AI quizzes for today. {RESETS}")


def refund_quiz(db: Session, user: Users) -> None:
    """Give a quiz back when no model was called."""
    db.execute(
        text("UPDATE usage_counters SET used = used - 1 WHERE scope = :scope AND day = :day AND used > 0"),
        {"scope": _quiz(user)[0], "day": _today()},
    )
    db.commit()


def _upload_message() -> str:
    return f"This classroom has reached its {UPLOAD_LIMIT} uploads for today. {RESETS}"


def check_upload(db: Session, classroom_id) -> None:
    """Fail before the browser sends the file. Does not count."""
    if _used(db, f"upload:{classroom_id}") >= UPLOAD_LIMIT:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=_upload_message())


def consume_upload(db: Session, classroom_id) -> None:
    _consume(db, f"upload:{classroom_id}", UPLOAD_LIMIT, _upload_message())


def tutor_usage(db: Session, user: Users) -> dict:
    scope, limit = _tutor(user)
    return {"limit": limit, "remaining": max(limit - _used(db, scope), 0)}


def _meter(db: Session, scope: str, limit: int) -> dict:
    used = min(_used(db, scope), limit)
    return {"limit": limit, "used": used, "remaining": limit - used}


@router.get("")
def my_usage(user: Users = Depends(get_current_user), db: Session = Depends(get_db)):
    """Today's meters for the signed-in user. Quizzes and uploads only for teachers; demo accounts cannot upload."""
    teacher = user.role == "teacher"
    classrooms = []
    if teacher and not is_demo_user(user):
        classrooms = db.query(Classroom).filter(Classroom.teacher_id == user.id).order_by(Classroom.created_at).all()
    return {
        "tutor": _meter(db, *_tutor(user)),
        "quiz": _meter(db, *_quiz(user)) if teacher else None,
        "uploads": [
            {"classroom_id": str(c.id), "name": c.name, **_meter(db, f"upload:{c.id}", UPLOAD_LIMIT)}
            for c in classrooms
        ],
    }
