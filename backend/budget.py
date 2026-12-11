"""Spending allowance per person: a daily and a monthly cap on the real cost of AI calls.

Every tutor answer and AI quiz writes what it actually cost (OpenRouter returns the cost with the usage) into the
`usage_ledger` table. Before a request starts, `check_budget` adds up the ledger for today and this month and answers
429 when either cap is reached. A request that is already running always finishes, so a balance can end slightly
below zero. Students see only percentages (`status`); the limits themselves are dollar amounts in `PLANS`.

Days and months follow India time (IST, no daylight saving), so "resets at midnight" is the same for everyone.
Uploads are not counted here: they belong to a classroom and keep their own per-day count cap in `limits.py`.
"""
import contextlib
import contextvars
import os
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status as http_status
from sqlalchemy import func
from sqlalchemy.orm import Session

IST = timezone(timedelta(hours=5, minutes=30))

# Dollars per person. Change a number here or set BUDGET_<PLAN>_MONTHLY_USD / BUDGET_<PLAN>_DAILY_USD.
# A tutor answer costs about $0.0007 and an AI quiz about $0.0025 (2026-12 prices), so $0.20 a month is roughly
# 280 answers. The demo accounts are shared by every visitor, so their pool is shared too.
PLANS = {
    "student": {"monthly": 0.20, "daily": 0.04},
    "teacher": {"monthly": 0.50, "daily": 0.10},
    "demo": {"monthly": 0.30, "daily": 0.02},
}

# USD per million tokens (input, output). Only a fallback for when a response carries no cost; OpenRouter's own
# cost figure is used whenever it is there.
PRICES = {
    "deepseek/deepseek-v4-flash": (0.09, 0.18),
    "openai/gpt-oss-120b": (0.09, 0.36),
}
DEFAULT_PRICE = (0.30, 1.00)


def plan_name(user) -> str:
    from backend.demo import is_demo_user
    if is_demo_user(user):
        return "demo"
    return "teacher" if user.role == "teacher" else "student"


def limits_for(plan: str) -> dict:
    base = PLANS[plan]
    return {
        window: float(os.getenv(f"BUDGET_{plan.upper()}_{window.upper()}_USD", base[window]))
        for window in ("daily", "monthly")
    }


def _utc_naive(moment: datetime) -> datetime:
    return moment.astimezone(timezone.utc).replace(tzinfo=None)


def windows(now: datetime | None = None) -> dict:
    """Start (naive UTC, as stored) and end (aware, for display) of today and this month in IST."""
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month = day.replace(day=1)
    next_month = (month + timedelta(days=32)).replace(day=1)
    return {
        "daily": (_utc_naive(day), day + timedelta(days=1)),
        "monthly": (_utc_naive(month), next_month),
    }


def spent(db: Session, user_id, since: datetime) -> float:
    from backend.models import UsageLedger
    total = db.query(func.coalesce(func.sum(UsageLedger.cost_usd), 0.0)).filter(
        UsageLedger.user_id == user_id, UsageLedger.created_at >= since
    ).scalar()
    return float(total or 0.0)


def status(db: Session, user) -> dict:
    """Percent left for today and this month, with when each resets. No dollar amounts."""
    limits, result = limits_for(plan_name(user)), {}
    for window, (since, resets) in windows().items():
        limit = limits[window]
        used = spent(db, user.id, since)
        left = 0.0 if limit <= 0 else max(0.0, min(100.0, (1 - used / limit) * 100))
        result[window] = {"percent_left": round(left, 1), "resets_at": resets.isoformat()}
    return result


def _clock(moment: datetime) -> str:
    return moment.strftime("%d %b, %I:%M %p IST").lstrip("0")


def check_budget(db: Session, user) -> None:
    """Raise 429 when today's or this month's allowance is used up. Does not count anything itself."""
    limits = limits_for(plan_name(user))
    who = "The demo has" if plan_name(user) == "demo" else "You have"
    for window, (since, resets) in windows().items():
        if spent(db, user.id, since) >= limits[window] > 0 or limits[window] <= 0:
            when = "today" if window == "daily" else "this month"
            raise HTTPException(
                status_code=http_status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"{who} used up {when}'s allowance. It resets at {_clock(resets)}.",
            )


def cost_of(usage, model: str | None) -> tuple[int, int, float]:
    """(prompt tokens, completion tokens, USD) of one response's usage block."""
    prompt = int(getattr(usage, "prompt_tokens", 0) or 0)
    completion = int(getattr(usage, "completion_tokens", 0) or 0)
    cost = getattr(usage, "cost", None)
    if cost is None:
        per_in, per_out = PRICES.get(model or "", DEFAULT_PRICE)
        cost = (prompt * per_in + completion * per_out) / 1e6
    return prompt, completion, float(cost)


_current: contextvars.ContextVar = contextvars.ContextVar("budget_meter", default=None)


@contextlib.contextmanager
def metering(user_id: uuid.UUID, kind: str):
    """Everything `note` sees inside this block is written to the ledger for `user_id`.

    Context variables are per thread, so a worker thread opens its own block.
    """
    token = _current.set((user_id, kind))
    try:
        yield
    finally:
        _current.reset(token)


def note(usage, model: str | None = None) -> None:
    """Record one model call's usage against the current `metering` block. Does nothing outside one (evals, scripts)."""
    meter = _current.get()
    if meter is None or usage is None:
        return
    user_id, kind = meter
    prompt, completion, cost = cost_of(usage, model)
    record(user_id, kind, model, prompt, completion, cost)


def record(user_id, kind: str, model: str | None, prompt_tokens: int, completion_tokens: int, cost_usd: float) -> None:
    """Write one ledger row on its own connection. Never raises: a failed write must not fail the answer."""
    try:
        from backend.Database import SessionLocal
        from backend.models import UsageLedger
        db = SessionLocal()
        try:
            db.add(UsageLedger(user_id=user_id, kind=kind, model=model, prompt_tokens=prompt_tokens,
                               completion_tokens=completion_tokens, cost_usd=cost_usd))
            db.commit()
        finally:
            db.close()
    except Exception as e:
        print(f"[Budget] could not record usage: {type(e).__name__}: {e}")
