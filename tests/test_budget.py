"""Spending allowance: windows, cost of a response, the cap check and the percentages (SQLite in memory)."""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend import budget
from backend.models import Base, UsageLedger


@pytest.fixture()
def db():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine, tables=[UsageLedger.__table__])
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def user(role="student", username="alice"):
    return SimpleNamespace(id=uuid.uuid4(), role=role, username=username)


def spend(db, who, usd, when=None):
    db.add(UsageLedger(user_id=who.id, kind="tutor", cost_usd=usd, created_at=when or datetime.utcnow()))
    db.commit()


def test_windows_follow_india_time():
    # 20:00 UTC on 31 Dec is 01:30 IST on 1 Jan: a new day and a new month already.
    now = datetime(2026, 12, 31, 20, 0, tzinfo=timezone.utc)
    (day_start, day_end), (month_start, month_end) = budget.windows(now).values()
    assert day_start == datetime(2026, 12, 31, 18, 30)         # 00:00 IST on 1 Jan, in naive UTC
    assert month_start == datetime(2026, 12, 31, 18, 30)
    assert day_end.isoformat() == "2027-01-02T00:00:00+05:30"
    assert month_end.isoformat() == "2027-02-01T00:00:00+05:30"


def test_cost_uses_the_reported_cost_then_falls_back_to_prices():
    reported = SimpleNamespace(prompt_tokens=1000, completion_tokens=500, cost=0.123)
    assert budget.cost_of(reported, "deepseek/deepseek-v4-flash") == (1000, 500, 0.123)
    bare = SimpleNamespace(prompt_tokens=1_000_000, completion_tokens=1_000_000, cost=None)
    assert budget.cost_of(bare, "deepseek/deepseek-v4-flash")[2] == pytest.approx(0.27)


def test_fresh_user_has_everything_left(db):
    left = budget.status(db, user())
    assert left["daily"]["percent_left"] == 100 and left["monthly"]["percent_left"] == 100
    budget.check_budget(db, user())   # does not raise


def test_percent_left_drops_with_spend(db):
    who = user()
    spend(db, who, budget.limits_for("student")["daily"] / 4)
    assert budget.status(db, who)["daily"]["percent_left"] == 75.0


def test_daily_cap_blocks_but_monthly_still_has_room(db):
    who = user()
    spend(db, who, budget.limits_for("student")["daily"])
    with pytest.raises(HTTPException) as err:
        budget.check_budget(db, who)
    assert err.value.status_code == 429 and "today" in err.value.detail and "IST" in err.value.detail
    assert budget.status(db, who)["monthly"]["percent_left"] > 0


def test_monthly_cap_blocks_even_on_a_new_day(db):
    who = user()
    earlier = budget.windows()["daily"][0] - timedelta(hours=1)   # yesterday, if still this month
    if earlier < budget.windows()["monthly"][0]:
        pytest.skip("first day of the month: yesterday is last month")
    spend(db, who, budget.limits_for("student")["monthly"], when=earlier)
    with pytest.raises(HTTPException) as err:
        budget.check_budget(db, who)
    assert "this month" in err.value.detail


def test_spending_by_others_does_not_count(db):
    spend(db, user(), 10.0)
    budget.check_budget(db, user())


def test_plans_by_role():
    assert budget.plan_name(user("teacher")) == "teacher"
    assert budget.plan_name(user("student")) == "student"
    assert budget.plan_name(user("student", "demo-student")) == "demo"


def test_note_does_nothing_outside_a_metering_block(monkeypatch):
    calls = []
    monkeypatch.setattr(budget, "record", lambda *a: calls.append(a))
    budget.note(SimpleNamespace(prompt_tokens=1, completion_tokens=1, cost=0.01), "m")
    assert calls == []
    who = uuid.uuid4()
    with budget.metering(who, "quiz"):
        budget.note(SimpleNamespace(prompt_tokens=10, completion_tokens=5, cost=0.01), "m")
    assert calls == [(who, "quiz", "m", 10, 5, 0.01)]
