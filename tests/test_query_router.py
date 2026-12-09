from unittest.mock import patch

from backend import query_router as qr

HIST = [{"role": "user", "content": "What is a B-tree?"}, {"role": "assistant", "content": "A balanced tree..."}]


def test_selection_always_retrieves():
    assert qr.route_query("explain this", HIST, {"quote": "x"}).route == qr.RETRIEVE


def test_small_talk_skips():
    assert qr.route_query("thanks!", HIST).route == qr.SKIP


def test_first_turn_and_standalone_retrieve():
    assert qr.route_query("what is normalisation", None).reason == "first_turn"
    long_q = "Explain how the two phase commit protocol handles a coordinator crash after the prepare phase"
    assert qr.route_query(long_q, HIST).reason == "standalone"


def test_ambiguous_follow_up_uses_llm_skip_and_rewrite():
    with patch.object(qr, "_ask_llm", return_value=qr.Route(qr.SKIP, "llm", "")) as m:
        assert qr.route_query("explain that simpler", HIST).route == qr.SKIP
        assert m.called
    with patch.object(qr, "_ask_llm", return_value=qr.Route(qr.RETRIEVE, "llm", "B-tree insertion")):
        d = qr.route_query("what about insertion in it", HIST)
        assert (d.route, d.query) == (qr.RETRIEVE, "B-tree insertion")


def test_llm_failure_or_garbage_falls_back_to_retrieve():
    with patch.object(qr, "_ask_llm", side_effect=TimeoutError("slow")):
        assert qr.route_query("explain that again", HIST).route == qr.RETRIEVE
    assert qr._parse("sure!", "q") is None
    assert qr._parse('{"route": "maybe"}', "q") is None
    with patch.object(qr, "_ask_llm", return_value=None):
        assert qr.route_query("explain that again", HIST).reason == "unparsed"


def test_kill_switch(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_ENABLED", False)
    assert qr.route_query("thanks", HIST).route == qr.RETRIEVE
