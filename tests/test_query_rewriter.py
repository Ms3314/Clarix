from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from backend import query_rewriter as rw


def _client(content=None, exc=None):
    client = MagicMock()
    if exc:
        client.chat.completions.create.side_effect = exc
    else:
        client.chat.completions.create.return_value = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])
    return patch("openai.OpenAI", return_value=client), client


def test_off_by_default(monkeypatch):
    monkeypatch.setattr(rw, "REWRITE_ENABLED", False)
    assert rw.worth_rewriting("what about insertion in it") is False


def test_worth_rewriting_skips_selection_small_talk_and_whole_file_requests(monkeypatch):
    monkeypatch.setattr(rw, "REWRITE_ENABLED", True)
    assert rw.worth_rewriting("what about insertion in it") is True
    assert rw.worth_rewriting("explain this", {"quote": "x"}) is False
    assert rw.worth_rewriting("thanks!") is False
    assert rw.worth_rewriting("summarize unit 3") is False


def test_clean_one_line_no_quotes_or_label_capped():
    assert rw.clean('"insertion in a B-tree"\nextra') == "insertion in a B-tree"
    assert rw.clean("Search query: BCNF vs 3NF") == "BCNF vs 3NF"
    assert rw.clean("<think>x</think>TLB miss handling") == "TLB miss handling"
    assert len(rw.clean(" ".join(["w"] * 100)).split()) == rw.REWRITE_MAX_WORDS
    assert rw.clean("") is None and rw.clean(None) is None


def test_rewrite_sends_the_chat_and_returns_the_query(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    p, client = _client("insertion in a B-tree")
    hist = [{"role": "user", "content": "What is a B-tree?"}, {"role": "assistant", "content": "A balanced tree"}]
    with p:
        out, ms = rw.rewrite_query("what about insertion in it", hist)
    assert out == "insertion in a B-tree" and ms >= 0
    prompt = client.chat.completions.create.call_args.kwargs["messages"][0]["content"]
    assert "user: What is a B-tree?" in prompt and "Latest message: what about insertion in it" in prompt


def test_any_failure_is_no_rewrite(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    p, _ = _client(exc=TimeoutError("slow"))
    with p:
        assert rw.rewrite_query("q", None)[0] is None
    p, _ = _client("")
    with p:
        assert rw.rewrite_query("q", None)[0] is None
