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


def route_body(skip=0.0, search=1.0, scoped=0.0, route_type="choice"):
    """Call 1's Decisions API response."""
    return {"answers": {"route": {"type": route_type, "probabilities": {"skip": skip, "search": search, "scoped": scoped}}}}


def files_body(**yes):
    """Call 2's response: {file name: P(yes)} -> one noul answer per file key (f0, f1, ... in FILES order)."""
    names = [f["name"] for f in FILES]
    return {"answers": {f"f{names.index(n)}": {"type": "noul", "noul": p} for n, p in yes.items()}}   # Jev's real shape


class Net:
    """Fake httpx.post: returns the queued bodies in order and records every request."""

    def __init__(self, *bodies):
        self.bodies, self.requests = list(bodies), []

    def __call__(self, url, **kw):
        self.requests.append(kw)
        item = self.bodies.pop(0)
        if isinstance(item, Exception):
            raise item
        resp = MagicMock()
        resp.json.return_value = item
        return resp


def net(*bodies):
    n = Net(*bodies)
    return patch("httpx.post", side_effect=n), n


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(qr, "ROUTER_ENABLED", True)
    monkeypatch.setattr(qr, "ROUTER_SHADOW", False)
    monkeypatch.setattr(qr, "ROUTER_SKIP_BELOW", 0.10)
    monkeypatch.setattr(qr, "ROUTER_SCOPE_P", 0.6)
    monkeypatch.setattr(qr, "ROUTER_FILE_P", 0.5)
    monkeypatch.setattr(qr, "ROUTER_SCOPE_MAX_FILES", 3)


def run(message, *bodies, history=HIST, files=FILES, **kw):
    p, n = net(*bodies)
    with p:
        d = qr.route_query(message, history, files=files, **kw)
    return d, n


# ---- free rules ----------------------------------------------------------------------------------------------

def test_selection_always_searches():
    d, n = run("explain this", route_body(skip=1.0), selection={"quote": "x"})
    assert d.route == qr.SEARCH and d.reason == "selection" and not n.requests


def test_small_talk_skips_and_first_turn_searches_without_a_call():
    d, n = run("thanks!")
    assert d.route == qr.SKIP and d.calls == 0 and not n.requests
    d, n = run("what is normalisation", route_body(skip=1.0), history=None)
    assert d.route == qr.SEARCH and d.reason == "first_turn" and not n.requests


def test_kill_switch(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_ENABLED", False)
    d, n = run("thanks", route_body(skip=1.0))
    assert d.route == qr.SEARCH and d.reason == "disabled" and not n.requests


# ---- step 1: skip / search / scoped --------------------------------------------------------------------------

def test_skip_needs_high_probability():
    assert run("make it shorter please now", route_body(skip=0.9, search=0.1))[0].route == qr.SKIP
    assert run("make it shorter please now", route_body(skip=0.85, search=0.15))[0].route == qr.SEARCH   # 0.85 < 0.90
    assert run("make it shorter please now", route_body(skip=0.8, search=0.2))[0].route == qr.SEARCH


def test_skip_and_search_make_exactly_one_call_and_never_ask_about_files():
    d, n = run("make it shorter please now", route_body(skip=0.95, search=0.05))
    assert d.route == qr.SKIP and d.calls == 1 and len(n.requests) == 1
    d, n = run(LONG, route_body())
    assert d.route == qr.SEARCH and d.calls == 1 and len(n.requests) == 1
    assert set(n.requests[0]["json"]["questions"]) == {"route"}


def test_skip_uses_the_message_alone_search_adds_the_previous_question():
    assert run("shorter", route_body(skip=0.95, search=0.05))[0].query == "shorter"
    d, _ = run("what about insertion in it", route_body())
    assert d.route == qr.SEARCH and "B-tree" in d.query and "insertion" in d.query


# ---- step 2: one yes/no per file -----------------------------------------------------------------------------

def test_scoped_asks_one_question_per_file_in_a_single_second_call():
    d, n = run("summarize unit 3", route_body(search=0.1, scoped=0.9), files_body(**{"DBMS unit 1": 0.03, "DBMS unit 3": 0.93, "Notes.pdf": 0.02}))
    assert d.route == qr.SCOPED and d.calls == 2 and len(n.requests) == 2
    assert [f["id"] for f in d.files] == ["id-3"] and d.files[0]["name"] == "DBMS unit 3"
    qs = n.requests[1]["json"]["questions"]
    assert set(qs) == {"f0", "f1", "f2"} and all(q["type"] == "noul" for q in qs.values())
    assert "DBMS unit 3 (DBMS unit 3: functional dependencies" in qs["f1"]["instructions"]
    assert "Notes.pdf?" in qs["f2"]["instructions"]   # no summary: the name alone


def test_two_files_can_both_be_chosen_best_first():
    d, _ = run("compare unit 1 with the Notes.pdf file", route_body(scoped=0.9, search=0.1),
               files_body(**{"DBMS unit 1": 0.7, "DBMS unit 3": 0.1, "Notes.pdf": 0.95}))
    assert d.route == qr.SCOPED and [f["name"] for f in d.files] == ["Notes.pdf", "DBMS unit 1"]


def test_at_most_max_files_are_kept(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_SCOPE_MAX_FILES", 2)
    d, _ = run("use all of them", route_body(scoped=0.9, search=0.1), files_body(**{"DBMS unit 1": 0.9, "DBMS unit 3": 0.8, "Notes.pdf": 0.7}))
    assert [f["name"] for f in d.files] == ["DBMS unit 1", "DBMS unit 3"]


def test_file_threshold_is_inclusive_and_no_file_means_search():
    d, _ = run("x y z", route_body(scoped=0.9, search=0.1), files_body(**{"DBMS unit 1": 0.5, "DBMS unit 3": 0.49}))
    assert [f["name"] for f in d.files] == ["DBMS unit 1"]
    d, _ = run("x y z", route_body(scoped=0.9, search=0.1), files_body(**{"DBMS unit 1": 0.3, "DBMS unit 3": 0.2, "Notes.pdf": 0.1}))
    assert d.route == qr.SEARCH and d.reason == "no_file" and d.files == [] and d.calls == 2


def test_scoped_below_threshold_stays_search_without_a_second_call():
    d, n = run("summarize unit 3", route_body(search=0.5, scoped=0.5))
    assert d.route == qr.SEARCH and d.calls == 1 and len(n.requests) == 1


def test_second_call_failures_search():
    import httpx
    for second in (httpx.ReadTimeout("slow"), {"answers": {}}, {"answers": {"f0": {"type": "refusal"}}}):
        d, _ = run("summarize unit 3", route_body(scoped=0.9, search=0.1), second)
        assert d.route == qr.SEARCH and d.files == []
    d, _ = run("summarize unit 3", route_body(scoped=0.9, search=0.1), httpx.ReadTimeout("slow"))
    assert d.reason == "error"


def test_a_refused_file_answer_counts_as_no_for_that_file_only():
    body = files_body(**{"DBMS unit 3": 0.9})
    body["answers"]["f0"] = {"type": "refusal"}
    d, _ = run("summarize unit 3", route_body(scoped=0.9, search=0.1), body)
    assert [f["name"] for f in d.files] == ["DBMS unit 3"]


def test_no_files_means_no_second_call():
    d, n = run("summarize unit 3", route_body(scoped=0.9, search=0.1), files=[])
    assert d.route == qr.SEARCH and d.reason == "no_files" and len(n.requests) == 1


# ---- failure handling ----------------------------------------------------------------------------------------

def test_refusal_unparseable_and_empty_answers_search():
    assert run("explain that again", route_body(route_type="refusal"))[0].route == qr.SEARCH
    assert run("explain that again", {"answers": {"route": {"type": "choice"}}})[0].reason == "unparsed"
    assert run("explain that again", {})[0].reason == "unparsed"


def test_http_error_and_timeout_search():
    import httpx
    for exc in (httpx.ReadTimeout("slow"), httpx.HTTPStatusError("402", request=MagicMock(), response=MagicMock()), KeyError("x")):
        d, _ = run("explain that again", exc)
        assert d.route == qr.SEARCH and d.reason == "error"


def test_missing_api_key_searches(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY")
    assert qr.route_query("explain that again", HIST, files=FILES).reason == "error"


def test_a_file_list_that_fails_to_load_searches():
    def broken():
        raise RuntimeError("db down")
    assert run("explain that again", route_body(), files=broken)[0].reason == "error"


# ---- the requests --------------------------------------------------------------------------------------------

def test_requests_are_pinned_timed_and_carry_the_state():
    _, n = run(LONG, route_body(scoped=0.9, search=0.1), files_body(**{"DBMS unit 3": 0.9}))
    assert qr.ROUTER_MODEL == "typesafe/jev-1.14"
    for kw in n.requests:
        assert kw["json"]["model"] == "typesafe/jev-1.14" and kw["timeout"] == 3.0 and kw["headers"]["Authorization"] == "Bearer test-key"
        state = kw["json"]["state"]
        assert "- DBMS unit 3: DBMS unit 3: functional dependencies" in state
        assert "- Notes.pdf" in state and "Notes.pdf:" not in state
        assert "user: What is a B-tree?" in state and state.endswith(f"NEW message: {LONG}")
    q1 = n.requests[0]["json"]["questions"]["route"]
    assert set(q1["criteria"]) == {"skip", "search", "scoped"}


def test_only_the_last_four_turns_are_sent():
    long_history = [{"role": "user", "content": f"turn {i}"} for i in range(10)]
    state = qr._state("hi there friend", long_history, {})
    assert "turn 5" not in state and "turn 6" in state and "turn 9" in state


def test_duplicate_file_names_get_distinct_options():
    files = [{"id": "a", "name": "Notes.pdf"}, {"id": "b", "name": "Notes.pdf"}]
    listed = qr._listed(files)
    assert list(listed) == ["Notes.pdf", "Notes.pdf [2]"] and listed["Notes.pdf [2]"]["id"] == "b"
    assert set(qr._file_questions(listed)) == {"f0", "f1"}


def test_files_beyond_the_cap_are_not_listed(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_MAX_FILES", 2)
    assert len(qr._listed([{"id": i, "name": f"f{i}"} for i in range(5)])) == 2


def test_files_can_be_a_function_called_only_when_the_model_is_asked():
    calls = []

    def files():
        calls.append(1)
        return FILES
    assert run("thanks!", route_body(), files=files)[0].route == qr.SKIP
    assert run("a first message", route_body(), history=None, files=files)[0].reason == "first_turn"
    assert not calls
    run(LONG, route_body(), files=files)
    assert calls == [1]


# ---- shadow mode ---------------------------------------------------------------------------------------------

def test_shadow_logs_the_decision_but_always_searches(monkeypatch, capsys):
    monkeypatch.setattr(qr, "ROUTER_SHADOW", True)
    d, n = run("summarize unit 3", route_body(search=0.05, scoped=0.95), files_body(**{"DBMS unit 3": 1.0}))
    assert d.route == qr.SEARCH and d.files == [] and d.reason == "shadow:scoped" and len(n.requests) == 2
    line = capsys.readouterr().out
    assert "route=scoped" in line and "applied=search" in line and "files=DBMS unit 3:1.00" in line and "scoped:0.95" in line and "calls=2" in line
    assert run("make it shorter please now", route_body(skip=0.99, search=0.01))[0].route == qr.SEARCH


def test_shadow_keeps_the_free_rules(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_SHADOW", True)
    assert qr.route_query("thanks!", HIST).route == qr.SKIP


# ---- logging -------------------------------------------------------------------------------------------------

def test_log_line_has_no_message_text(capsys):
    secret = "my private question about zebras and algorithms in detail"
    run(secret, route_body(), classroom_id="class-1")
    out = capsys.readouterr().out
    assert "[Router]" in out and "classroom=class-1" in out and "route=search" in out and "calls=1" in out and "ms=" in out
    assert "zebras" not in out
    run(secret, TimeoutError("zebras"))
    assert "zebras" not in capsys.readouterr().out


def test_yes_answers_read_both_the_jev_and_the_older_field_names():
    listed = qr._listed(FILES)
    got = qr._yes_probs({"f0": {"type": "noul", "noul": 0.9}, "f1": {"type": "noul", "probability": 0.7},
                         "f2": {"type": "noul", "noul": True}}, listed)
    assert got == {"DBMS unit 1": 0.9, "DBMS unit 3": 0.7, "Notes.pdf": 0.0}   # a bool is not a probability
    assert qr._yes_probs({"f0": {"type": "refusal"}}, listed) == {}
