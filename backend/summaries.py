"""One-line summaries of class files ("DBMS unit 3: functional dependencies and normal forms 1NF to BCNF").

The tutor's router shows the class's file list with these so it can tell which file a student means. A summary is made
once, when a file is indexed (rag_service.index_resource), from the text of its first pages by a cheap model. Any failure
leaves the summary empty and the router falls back to the file name alone. backend/backfill_summaries.py fills old files.
"""
import os
import re
import uuid

SUMMARY_MODEL = os.getenv("SUMMARY_MODEL", "deepseek/deepseek-v4-flash")
SUMMARY_PAGES = 3          # the first pages are enough to say what a file covers
SUMMARY_INPUT_CHARS = 6000
SUMMARY_MAX_WORDS = 30
SUMMARY_TIMEOUT = 25.0
# Assumed prices in USD per million tokens, only for the cost estimate the backfill prints. Check OpenRouter's page for
# SUMMARY_MODEL and override with SUMMARY_USD_PER_M_IN / SUMMARY_USD_PER_M_OUT; the estimate is deliberately on the high side.
USD_PER_M_IN = float(os.getenv("SUMMARY_USD_PER_M_IN", "0.30"))
USD_PER_M_OUT = float(os.getenv("SUMMARY_USD_PER_M_OUT", "1.00"))

PROMPT = """Write a one-line description of this teaching file so a tutor can tell it apart from the class's other files.
Say what it covers: its unit or chapter number if it has one, the subject, and the main topics. At most {words} words.
Example: DBMS unit 3: functional dependencies and normal forms 1NF to BCNF
Reply with the description only, no quotes and no extra text.

File name: {filename}

Text of its first pages:
{text}"""


def first_pages_text(pages: list[dict]) -> str:
    """The text of the first SUMMARY_PAGES pages that have any, cut to SUMMARY_INPUT_CHARS."""
    text = "\n\n".join(p["text"] for p in sorted(pages, key=lambda p: p.get("page", 0))[:SUMMARY_PAGES])
    return text[:SUMMARY_INPUT_CHARS]


def clean(raw: str, max_words: int = SUMMARY_MAX_WORDS) -> str | None:
    """One line of at most max_words words, without wrapping quotes or a label; None when nothing usable is left."""
    text = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.DOTALL).strip()
    text = re.sub(r"^(summary|description)\s*:\s*", "", text.splitlines()[0] if text else "", flags=re.I).strip(" \"'`*")
    words = text.split()
    if not words:
        return None
    return " ".join(words[:max_words])


def summarize_text(text: str, filename: str) -> tuple[str | None, dict]:
    """(summary or None, usage). Never raises: a failure is a missing summary."""
    if not text.strip():
        return None, {}
    try:
        from openai import OpenAI
        from backend.rag_service import OPENROUTER_BASE_URL
        client = OpenAI(base_url=OPENROUTER_BASE_URL, api_key=os.environ["OPENROUTER_API_KEY"], timeout=SUMMARY_TIMEOUT, max_retries=0)
        r = client.chat.completions.create(
            model=SUMMARY_MODEL, temperature=0, max_tokens=1000,   # includes reasoning tokens (a live call used 387 for a 30-word answer)
            messages=[{"role": "user", "content": PROMPT.format(words=SUMMARY_MAX_WORDS, filename=filename, text=text)}],
            extra_body={"reasoning": {"effort": "low"}})
        usage = {"in": getattr(r.usage, "prompt_tokens", 0) or 0, "out": getattr(r.usage, "completion_tokens", 0) or 0}
        return clean(r.choices[0].message.content), usage
    except Exception as e:
        print(f"[Summary] could not summarize {filename}: {type(e).__name__}")
        return None, {}


def summarize_pages(pages: list[dict], filename: str) -> str | None:
    return summarize_text(first_pages_text(pages), filename)[0]


def save_summary(resource_id: uuid.UUID, summary: str | None) -> bool:
    """Store a summary on the resource row. A None summary is not written, so an existing one is never erased."""
    if not summary:
        return False
    from backend.Database import SessionLocal
    from backend.models import Resource
    db = SessionLocal()
    try:
        row = db.query(Resource).filter(Resource.id == resource_id).first()
        if not row:
            return False
        row.summary = summary
        db.commit()
        return True
    except Exception as e:
        db.rollback()
        print(f"[Summary] could not save for {resource_id}: {type(e).__name__}")
        return False
    finally:
        db.close()


def ensure_summary(resource_id: uuid.UUID, pages: list[dict], filename: str) -> str | None:
    """Make and store a summary from the file's first pages unless the resource already has one. Never raises."""
    try:
        from backend.Database import SessionLocal
        from backend.models import Resource
        db = SessionLocal()
        try:
            row = db.query(Resource.summary).filter(Resource.id == resource_id).first()
        finally:
            db.close()
        if row is None or row[0]:
            return row[0] if row else None
        summary = summarize_pages(pages, filename)
        save_summary(resource_id, summary)
        return summary
    except Exception as e:
        print(f"[Summary] skipped for {resource_id}: {type(e).__name__}")
        return None


def class_files(classroom_id: uuid.UUID) -> list[dict]:
    """The class's indexed files as the router wants them: [{"id", "name", "summary"}]. [] on any database trouble."""
    from backend.Database import SessionLocal
    from backend.models import Resource
    db = SessionLocal()
    try:
        rows = (db.query(Resource)
                .filter(Resource.classroom_id == classroom_id, Resource.personal_copy_of.is_(None), Resource.indexed.is_(True))
                .order_by(Resource.created_at, Resource.filename).all())
        return [{"id": str(r.id), "name": r.filename, "summary": r.summary} for r in rows]
    except Exception as e:
        print(f"[Summary] could not list class files: {type(e).__name__}")
        return []
    finally:
        db.close()
