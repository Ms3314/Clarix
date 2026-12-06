"""Email-gated demo access.

A visitor gives their email, gets a short-lived link, and the link signs them in as one of two shared demo
accounts. The demo accounts have no usable password. Their usage is capped per day because every tutor
answer and quiz spends real credits.
"""
import os
import uuid
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from backend.Database import get_db
from backend.auth import ALGORITHM, FRONTEND_URL, SECRET_KEY, _send_via_smtp, create_access_token
from backend.models import ChatMessage, ChatSession, DemoLead, Quiz, Users

router = APIRouter(prefix="/demo", tags=["demo"])

DEMO_USERNAMES = {"teacher": "demo-teacher", "student": "demo-student"}
DEMO_EMAIL_DOMAIN = "demo.example.com"
LINK_MINUTES = 30
SESSION_HOURS = 2
MAX_LINKS_PER_HOUR = 3

TUTOR_LIMIT = int(os.getenv("DEMO_DAILY_TUTOR_LIMIT", "15"))
QUIZ_LIMIT = int(os.getenv("DEMO_DAILY_QUIZ_LIMIT", "3"))


def is_demo_user(user: Users) -> bool:
    return bool(user and user.username in DEMO_USERNAMES.values())


def _today_start() -> datetime:
    now = datetime.utcnow()
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def block_for_demo(user: Users, what: str) -> None:
    """Features the shared demo accounts must not use at all (they would spend credits or storage)."""
    if is_demo_user(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"{what} is turned off in the demo.")


def enforce_tutor_limit(db: Session, user: Users) -> None:
    if not is_demo_user(user):
        return
    used = (
        db.query(ChatMessage)
        .join(ChatSession, ChatMessage.session_id == ChatSession.id)
        .filter(ChatSession.user_id == user.id, ChatMessage.role == "user", ChatMessage.created_at >= _today_start())
        .count()
    )
    if used >= TUTOR_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"The demo allows {TUTOR_LIMIT} tutor questions a day. It resets at midnight UTC.",
        )


def enforce_quiz_limit(db: Session, user: Users) -> None:
    if not is_demo_user(user):
        return
    used = db.query(Quiz).filter(
        Quiz.created_by == user.id, Quiz.is_ai_generated.is_(True), Quiz.created_at >= _today_start()
    ).count()
    if used >= QUIZ_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"The demo allows {QUIZ_LIMIT} generated quizzes a day. It resets at midnight UTC.",
        )


class DemoRequest(BaseModel):
    email: EmailStr
    name: str | None = Field(default=None, max_length=120)
    company: str | None = Field(default=None, max_length=120)


class DemoEnter(BaseModel):
    token: str
    role: str


def _link_token(lead: DemoLead) -> str:
    claims = {
        "sub": str(lead.id),
        "purpose": "demo_access",
        "exp": datetime.utcnow() + timedelta(minutes=LINK_MINUTES),
    }
    return jwt.encode(claims, SECRET_KEY, algorithm=ALGORITHM)


def _send_link(to_email: str, link: str) -> None:
    body = (
        "Thanks for your interest in Clarix.\n\n"
        f"Use this link to open the demo (it works for {LINK_MINUTES} minutes). "
        "You choose whether to look around as a teacher or as a student.\n\n"
        f"{link}\n\n"
        "The demo uses sample data and resets every night. If you did not ask for this, ignore this email."
    )
    if os.getenv("SMTP_USER"):
        try:
            _send_via_smtp(to_email, "Your Clarix demo link", body)
        except Exception as e:
            print(f"[Demo] Could not send the demo email over SMTP: {e}")
        return
    api_key = os.getenv("RESEND_API_KEY")
    if api_key:
        import httpx
        try:
            r = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {api_key}"},
                json={"from": os.getenv("EMAIL_FROM", "Clarix <onboarding@resend.dev>"), "to": [to_email],
                      "subject": "Your Clarix demo link", "text": body},
                timeout=15.0,
            )
            if r.status_code >= 400:
                print(f"[Demo] Resend refused the demo email ({r.status_code}): {r.text}")
        except Exception as e:
            print(f"[Demo] Could not send the demo email: {e}")
        return
    if not os.getenv("VERCEL"):
        print(f"[Demo] Demo link for {to_email}: {link}")
    else:
        print("[Demo] No email provider is configured; demo link not sent")


@router.post("/request")
async def request_access(data: DemoRequest, db: Session = Depends(get_db)):
    """Always answers the same way. Limits how often one email can ask, so it cannot be used to spam someone."""
    email = data.email.strip().lower()
    lead = db.query(DemoLead).filter(DemoLead.email == email).first()
    now = datetime.utcnow()
    if not lead:
        lead = DemoLead(email=email, requests=0)
        db.add(lead)
    if data.name:
        lead.name = data.name.strip()
    if data.company:
        lead.company = data.company.strip()

    # One link per 20 minutes per email (3 an hour).
    too_soon = bool(lead.last_requested_at) and now - lead.last_requested_at < timedelta(hours=1) / MAX_LINKS_PER_HOUR
    if not too_soon:
        lead.requests = (lead.requests or 0) + 1
        lead.last_requested_at = now
        db.commit()
        db.refresh(lead)
        _send_link(email, f"{FRONTEND_URL}/demo/enter?token={_link_token(lead)}")
    else:
        db.commit()
    return {"message": "If that address is valid, a demo link is on its way. It works for 30 minutes."}


@router.post("/enter")
async def enter(data: DemoEnter, response: Response, db: Session = Depends(get_db)):
    invalid = HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This demo link is invalid or has expired.")
    if data.role not in DEMO_USERNAMES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose teacher or student.")
    try:
        claims = jwt.decode(data.token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise invalid
    if claims.get("purpose") != "demo_access":
        raise invalid
    try:
        lead_id = uuid.UUID(str(claims.get("sub")))
    except ValueError:
        raise invalid
    lead = db.query(DemoLead).filter(DemoLead.id == lead_id).first()
    user = db.query(Users).filter(Users.username == DEMO_USERNAMES[data.role]).first()
    if not lead or not user:
        raise invalid

    lead.entries = (lead.entries or 0) + 1
    lead.last_entered_at = datetime.utcnow()
    db.commit()

    token = create_access_token(user.username, user.id, user.role, timedelta(hours=SESSION_HOURS))
    response.set_cookie(key="clarix_token", value=token, httponly=True, max_age=SESSION_HOURS * 3600, samesite="lax")
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "username": user.username, "email": user.email, "role": user.role,
                 "unique_id": user.unique_id, "is_active": user.is_active},
    }


@router.post("/reset")
async def reset(request: Request, db: Session = Depends(get_db)):
    """Nightly reset, called by Vercel Cron, which sends `Authorization: Bearer $CRON_SECRET`."""
    secret = os.getenv("CRON_SECRET")
    if not secret or request.headers.get("authorization") != f"Bearer {secret}":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not allowed")
    from backend.demo_seed import reset_demo
    return reset_demo(db)


# Vercel Cron issues GET requests.
router.add_api_route("/reset", reset, methods=["GET"], include_in_schema=False)
