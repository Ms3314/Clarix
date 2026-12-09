from unittest.mock import patch

from backend import query_router as qr

HIST = [{"role": "user", "content": "What is a B-tree?"}, {"role": "assistant", "content": "A balanced tree..."}]


def test_selection_always_retrieves():
    assert qr.route_query("explain this", HIST, {"quote": "x"}).route == qr.RETRIEVE


def test_small_talk_skips():
    assert qr.route_query("thanks!", HIST).route == qr.SKIP


def _answer(p):
    return {"answers": {"needs_notes": {"type": "noul", "probability": p, "confidence": 0.9}}}


def test_first_turn_retrieves_and_history_goes_to_model():
    assert qr.route_query("what is normalisation", None).reason == "first_turn"
    with patch.object(qr, "_ask_model", return_value=qr.Route(qr.RETRIEVE, "model", "q")) as m:
        qr.route_query("Explain how the two phase commit protocol handles a coordinator crash after prepare", HIST)
        assert m.called


def test_parse_threshold_and_refusal():
    assert qr._parse(_answer(0.05), "m", "q").route == qr.SKIP
    assert qr._parse(_answer(0.5), "m", "q").route == qr.RETRIEVE
    assert qr._parse(_answer(0.15), "m", "q").route == qr.RETRIEVE   # at the threshold: search
    assert qr._parse({"answers": {"needs_notes": {"type": "refusal"}}}, "m", "q") is None
    assert qr._parse({}, "m", "q") is None


def test_follow_up_search_includes_previous_question():
    with patch.object(qr, "_ask_model", side_effect=lambda m, h, q: qr._parse(_answer(0.9), m, q)):
        d = qr.route_query("what about insertion in it", HIST)
    assert d.route == qr.RETRIEVE and "B-tree" in d.query and "insertion" in d.query


def test_failure_or_garbage_falls_back_to_retrieve():
    with patch.object(qr, "_ask_model", side_effect=TimeoutError("slow")):
        assert qr.route_query("explain that again", HIST).route == qr.RETRIEVE
    with patch.object(qr, "_ask_model", return_value=None):
        assert qr.route_query("explain that again", HIST).reason == "unparsed"


def test_kill_switch(monkeypatch):
    monkeypatch.setattr(qr, "ROUTER_ENABLED", False)
    assert qr.route_query("thanks", HIST).route == qr.RETRIEVE
