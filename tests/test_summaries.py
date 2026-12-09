from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from backend import summaries as s


def test_first_pages_text_uses_only_the_first_pages_in_order():
    pages = [{"page": n, "text": f"page {n} text"} for n in (4, 2, 1, 3)]
    text = s.first_pages_text(pages)
    assert text.index("page 1") < text.index("page 2") < text.index("page 3") and "page 4" not in text


def test_first_pages_text_is_capped():
    assert len(s.first_pages_text([{"page": 1, "text": "x" * 50_000}])) == s.SUMMARY_INPUT_CHARS


def test_clean_trims_to_30_words_one_line_no_quotes_or_label():
    assert s.clean('"DBMS unit 3: functional dependencies"\nextra line') == "DBMS unit 3: functional dependencies"
    assert s.clean("Summary: OS unit 1") == "OS unit 1"
    assert len(s.clean(" ".join(["word"] * 80)).split()) == 30
    assert s.clean("<think>hmm</think>Networks unit 2: TCP") == "Networks unit 2: TCP"
    assert s.clean("") is None and s.clean(None) is None and s.clean("   ") is None


def _client(content=None, exc=None):
    client = MagicMock()
    if exc:
        client.chat.completions.create.side_effect = exc
    else:
        client.chat.completions.create.return_value = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=content))],
            usage=SimpleNamespace(prompt_tokens=900, completion_tokens=40))
    return patch("openai.OpenAI", return_value=client)


def test_summarize_text_returns_summary_and_usage(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    with _client("DBMS unit 3: normal forms 1NF to BCNF"):
        summary, usage = s.summarize_text("some notes", "unit3.pdf")
    assert summary == "DBMS unit 3: normal forms 1NF to BCNF" and usage == {"in": 900, "out": 40}


def test_summarize_text_failure_or_empty_text_is_none(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    with _client(exc=TimeoutError("slow")):
        assert s.summarize_text("some notes", "a.pdf") == (None, {})
    assert s.summarize_text("   ", "a.pdf") == (None, {})
    with _client(""):   # reasoning used the whole limit: blank answer
        assert s.summarize_text("some notes", "a.pdf")[0] is None
