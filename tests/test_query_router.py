from unittest.mock import MagicMock, patch

import pytest

from backend import query_router as qr

HIST = [{"role": "user", "content": "What is a B-tree?"}, {"role": "assistant", "content": "A balanced tree..."}]
FILES = [
    {"id": "id-1", "name": "DBMS unit 1", "summary": "DBMS unit 1: ER model and relational algebra"},
    {"id": "id-3", "name": "DBMS unit 3", "summary": "DBMS unit 3: functional dependencies and normal forms"},
    {"id": "id-4", "name": "Notes.pdf", "summary": None},
]
LONG = "Explain how the two phase commit protocol handles a coordinator crash after prepare"


def _reply(skip=0.0, search=1.0, scoped=0.0, doc=None, route_type="choice"):
    """A Decisions API response body."""
    answers = {"route": {"type": route_type, "probabilities": {"skip": skip, "search": search, "scoped": scoped}}}
    if doc is not None:
        answers["document"] = {"type": "choice", "probabilities": doc}
    return {"answers": answers}


def _post(body=None, exc=None):
    """Patch httpx.post so no network is used."""
    resp = MagicMock()
    resp.json.return_value = body
    if exc:
        return patch("httpx.post", side_effect=exc)
    return patch("httpx.post", return_value=resp)


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(qr, "ROUTER_ENABLED", True)
    monkeypatch.setattr(qr, "ROUTER_SHADOW", False)
    monkeypatch.setattr(qr, "ROUTER_SKIP_BELOW", 0.15)
    monkeypatch.setattr(qr, "ROUTER_SCOPE_P", 0.6)
    monkeypatch.setattr(qr, "ROUTER_DOC_P", 0.5)


# ---- free rules ----------------------------------------------------------------------------------------------

def test_selection_always_searches():
    assert qr.route_query("explain this", HIST, {"quote": "x"}, files=FILES).route == qr.SEARCH


def test_small_talk_skips():
    assert qr.route_query("thanks!", HIST).route == qr.SKIP


def test_first_turn_searches_without_a_model_call():
    with _post(_reply(skip=1.0, search=0.0)) as m:
        d = qr.route_query("what is normalisation", None, files=FILES)
    assert d.route == qr.SEARCH and d.reason == "first_turn" and not m.called


def test_kill_switch(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_ENABLED", False)
    with _post(_reply(skip=1.0, search=0.0)) as m:
        d = qr.route_query("thanks", HIST, files=FILES)
    assert d.route == qr.SEARCH and d.reason == "disabled" and not m.called


# ---- the model's three routes and thresholds -----------------------------------------------------------------

def test_skip_needs_high_probability():
    with _post(_reply(skip=0.9, search=0.1)):
        assert qr.route_query("make it shorter please now", HIST, files=FILES).route == qr.SKIP
    with _post(_reply(skip=0.85, search=0.15)):   # exactly at the threshold: P(skip) >= 0.85 is a skip
        assert qr.route_query("make it shorter please now", HIST, files=FILES).route == qr.SKIP
    with _post(_reply(skip=0.8, search=0.2)):
        assert qr.route_query("make it shorter please now", HIST, files=FILES).route == qr.SEARCH


def test_skip_uses_the_message_alone_search_adds_the_previous_question():
    with _post(_reply(skip=0.95, search=0.05)):
        assert qr.route_query("shorter", HIST, files=FILES).query == "shorter"
    with _post(_reply()):
        d = qr.route_query("what about insertion in it", HIST, files=FILES)
    assert d.route == qr.SEARCH and "B-tree" in d.query and "insertion" in d.query


def test_scoped_with_a_known_file():
    doc = {"DBMS unit 1": 0.05, "DBMS unit 3": 0.9, "Notes.pdf": 0.05}
    with _post(_reply(skip=0.0, search=0.1, scoped=0.9, doc=doc)):
        d = qr.route_query("summarize unit 3", HIST, files=FILES)
    assert (d.route, d.resource_id, d.resource_name) == (qr.SCOPED, "id-3", "DBMS unit 3")
    assert d.probs["scoped"] == 0.9


def test_scoped_below_either_threshold_falls_back_to_search():
    doc = {"DBMS unit 1": 0.3, "DBMS unit 3": 0.4, "Notes.pdf": 0.3}
    with _post(_reply(search=0.5, scoped=0.5, doc={"DBMS unit 3": 1.0})):   # route p 0.5 < 0.6
        assert qr.route_query("summarize unit 3", HIST, files=FILES).route == qr.SEARCH
    with _post(_reply(search=0.1, scoped=0.9, doc=doc)):                      # document p 0.4 < 0.5
        d = qr.route_query("summarize unit 3", HIST, files=FILES)
    assert d.route == qr.SEARCH and d.resource_id is None


def test_scoped_to_a_file_not_in_the_class_searches():
    with _post(_reply(search=0.05, scoped=0.95, doc={"DBMS unit 9": 1.0})):
        d = qr.route_query("summarize unit 9", HIST, files=FILES)
    assert d.route == qr.SEARCH and d.reason == "unknown_file"


def test_scoped_without_a_document_answer_searches():
    with _post(_reply(search=0.05, scoped=0.95)):
        assert qr.route_query("summarize unit 3", HIST, files=FILES).route == qr.SEARCH


def test_no_files_means_no_scope_and_no_document_question():
    with _post(_reply(search=0.05, scoped=0.95, doc={"x": 1.0})) as m:
        d = qr.route_query("summarize unit 3", HIST, files=[])
    assert d.route == qr.SEARCH
    assert "document" not in m.call_args.kwargs["json"]["questions"]


# ---- failure handling ----------------------------------------------------------------------------------------

def test_refusal_unparseable_and_empty_answers_search():
    with _post(_reply(route_type="refusal")):
        assert qr.route_query("explain that again", HIST, files=FILES).route == qr.SEARCH
    with _post({"answers": {"route": {"type": "choice"}}}):
        assert qr.route_query("explain that again", HIST, files=FILES).reason == "unparsed"
    with _post({}):
        assert qr.route_query("explain that again", HIST, files=FILES).reason == "unparsed"


def test_http_error_and_timeout_search():
    import httpx
    for exc in (httpx.ReadTimeout("slow"), httpx.HTTPStatusError("402", request=MagicMock(), response=MagicMock()), KeyError("x")):
        with _post(exc=exc):
            d = qr.route_query("explain that again", HIST, files=FILES)
        assert d.route == qr.SEARCH and d.reason == "error"


def test_missing_api_key_searches(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY")
    assert qr.route_query("explain that again", HIST, files=FILES).reason == "error"


# ---- the request ---------------------------------------------------------------------------------------------

def test_request_is_pinned_timed_and_has_the_state():
    with _post(_reply()) as m:
        qr.route_query(LONG, HIST, files=FILES)
    kw = m.call_args.kwargs
    assert kw["json"]["model"] == "typesafe/jev-1.14" and qr.ROUTER_MODEL == "typesafe/jev-1.14"
    assert kw["timeout"] == 3.0
    state = kw["json"]["state"]
    assert "- DBMS unit 3: DBMS unit 3: functional dependencies" in state   # summary shown next to the name
    assert "- Notes.pdf" in state and "Notes.pdf:" not in state              # no summary: name alone
    assert "user: What is a B-tree?" in state and state.endswith(f"NEW message: {LONG}")
    q = kw["json"]["questions"]
    assert set(q) == {"route", "document"} and set(q["route"]["criteria"]) == {"skip", "search", "scoped"}
    assert list(q["document"]["criteria"]) == ["DBMS unit 1", "DBMS unit 3", "Notes.pdf"]
    assert kw["headers"]["Authorization"] == "Bearer test-key"


def test_only_the_last_four_turns_are_sent():
    long_history = [{"role": "user", "content": f"turn {i}"} for i in range(10)]
    state = qr._state("hi there friend", long_history, {})
    assert "turn 5" not in state and "turn 6" in state and "turn 9" in state


def test_duplicate_file_names_get_distinct_options():
    files = [{"id": "a", "name": "Notes.pdf"}, {"id": "b", "name": "Notes.pdf"}]
    listed = qr._listed(files)
    assert list(listed) == ["Notes.pdf", "Notes.pdf [2]"] and listed["Notes.pdf [2]"]["id"] == "b"


def test_files_beyond_the_cap_are_not_listed(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_MAX_FILES", 2)
    assert len(qr._listed([{"id": i, "name": f"f{i}"} for i in range(5)])) == 2


# ---- shadow mode ---------------------------------------------------------------------------------------------

def test_shadow_logs_the_decision_but_always_searches(monkeypatch, capsys):
    monkeypatch.setattr(qr, "ROUTER_SHADOW", True)
    doc = {"DBMS unit 1": 0.0, "DBMS unit 3": 1.0, "Notes.pdf": 0.0}
    with _post(_reply(search=0.05, scoped=0.95, doc=doc)):
        d = qr.route_query("summarize unit 3", HIST, files=FILES)
    assert d.route == qr.SEARCH and d.resource_id is None and d.reason == "shadow:scoped"
    line = capsys.readouterr().out
    assert "route=scoped" in line and "applied=search" in line and "file=DBMS unit 3" in line and "scoped:0.95" in line
    with _post(_reply(skip=0.99, search=0.01)):
        assert qr.route_query("make it shorter please now", HIST, files=FILES).route == qr.SEARCH


def test_shadow_keeps_the_free_rules(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_SHADOW", True)
    assert qr.route_query("thanks!", HIST).route == qr.SKIP


# ---- logging -------------------------------------------------------------------------------------------------

def test_log_line_has_no_message_text(capsys):
    secret = "my private question about zebras and algorithms in detail"
    with _post(_reply()):
        qr.route_query(secret, HIST, classroom_id="class-1", files=FILES)
    out = capsys.readouterr().out
    assert "[Router]" in out and "classroom=class-1" in out and "route=search" in out and "ms=" in out
    assert "zebras" not in out
    with _post(exc=TimeoutError("zebras")):
        qr.route_query(secret, HIST, files=FILES)
    assert "zebras" not in capsys.readouterr().out


def test_files_can_be_a_function_called_only_when_the_model_is_asked():
    calls = []
    def files():
        calls.append(1)
        return FILES
    with _post(_reply()):
        qr.route_query("thanks!", HIST, files=files)           # free rule: not called
        qr.route_query("a first message", None, files=files)   # free rule: not called
        assert not calls
        qr.route_query(LONG, HIST, files=files)
    assert calls == [1]
