"""Query rewriting: a small model turns the student's message into one standalone search query ("what about insertion in it"
-> "insertion in a B-tree"), so retrieval finds better passages. OFF by default (QUERY_REWRITE=on turns it on).

Where it sits: AFTER the router, never before it. The router must read the student's own words ("make it shorter" must stay
"make it shorter"; "unit 3 notes" must keep its file clue). It is started at the same time as the router's first call and
thrown away when the router says skip, so it adds no waiting time. The tutor then searches with BOTH the original and the
rewritten query and merges the results (rag_service.stream_rag_response), so a wrong rewrite cannot hide the right notes.
A failure or a timeout means no rewrite: the original query is used, as before.
"""
import os
import re

REWRITE_ENABLED = os.getenv("QUERY_REWRITE", "off").lower() == "on"
REWRITE_MODEL = os.getenv("REWRITE_MODEL", "deepseek/deepseek-v4-flash")
REWRITE_TIMEOUT = float(os.getenv("QUERY_REWRITE_TIMEOUT", "3.0"))   # seconds, no retry
REWRITE_HISTORY_TURNS = 4
REWRITE_TURN_CHARS = 300
REWRITE_MAX_WORDS = 40

PROMPT = """Rewrite the student's latest message into ONE standalone search query for finding passages in class notes.
- Use the chat to resolve words like "it", "that", "the second one" and "what about X".
- Fix typos, expand abbreviations, and translate into English if needed.
- Keep technical terms exactly as they are. Do not answer the question. Do not add facts, terms or topics the student did not mean.
- Do not mention file names or numbers of files. At most 25 words.
- If the message is already a clear standalone query, repeat it unchanged.
Reply with the query only.

Chat so far:
{chat}

Latest message: {message}"""


def worth_rewriting(message: str, selection: dict | None = None) -> bool:
    """False where a rewrite only adds risk: a PDF selection (the passage is the best query), pure small talk, or a request
    for the whole of a file ("summarize unit 3", which needs the file's pages spread out, not a narrower query)."""
    from backend.query_router import _SMALL_TALK
    from backend.scoped_search import wants_whole_file
    return REWRITE_ENABLED and not selection and not _SMALL_TALK.match(message) and not wants_whole_file(message)


def clean(raw: str | None) -> str | None:
    """One line, no quotes, no label, at most REWRITE_MAX_WORDS words; None when nothing usable is left."""
    text = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.DOTALL).strip()
    line = text.splitlines()[0] if text else ""
    line = re.sub(r"^(search query|query|rewritten( query)?)\s*:\s*", "", line, flags=re.I).strip(" \"'`*")
    words = line.split()
    return " ".join(words[:REWRITE_MAX_WORDS]) or None


def rewrite_query(message: str, history: list | None) -> tuple[str | None, int]:
    """(rewritten query or None, milliseconds). Never raises: any failure or timeout is None."""
    import time
    start = time.monotonic()
    try:
        from openai import OpenAI
        from backend.rag_service import OPENROUTER_BASE_URL
        chat = "\n".join(f'{m["role"]}: {m["content"][:REWRITE_TURN_CHARS]}' for m in (history or [])[-REWRITE_HISTORY_TURNS:]) or "(no earlier messages)"
        client = OpenAI(base_url=OPENROUTER_BASE_URL, api_key=os.environ["OPENROUTER_API_KEY"], timeout=REWRITE_TIMEOUT, max_retries=0)
        r = client.chat.completions.create(
            model=REWRITE_MODEL, temperature=0, max_tokens=120,
            messages=[{"role": "user", "content": PROMPT.format(chat=chat, message=message)}],
            extra_body={"reasoning": {"enabled": False}})   # thinking used all 600 tokens on half the messages and returned nothing
        out = clean(r.choices[0].message.content)
    except Exception as e:
        print(f"[Rewrite] failed: {type(e).__name__}")
        out = None
    return out, int((time.monotonic() - start) * 1000)
