"""Fill `resources.summary` for files that were indexed before summaries existed. Idempotent: only files with no summary
are touched, so it is safe to rerun and a failed file is simply tried again next time.

Without --run it changes nothing and calls no model: it counts the files that need a summary and prints an estimated cost.
With --run it downloads each PDF, reads its first pages, asks SUMMARY_MODEL (backend/summaries.py) for at most 30 words,
writes the result, and prints the cost it actually used (tokens x the assumed prices). Run from the repo root.

  python3 -m backend.backfill_summaries                                  # count + estimate only
  python3 -m backend.backfill_summaries --classroom <classroom-uuid>     # estimate for one classroom
  python3 -m backend.backfill_summaries --run [--classroom <uuid>] [--limit N]
"""
import argparse
import tempfile
import uuid

import httpx

from backend import summaries
from backend.Database import SessionLocal
from backend.models import Resource

CHARS_PER_TOKEN = 4
PROMPT_OVERHEAD_TOKENS = 150
EXPECTED_OUTPUT_TOKENS = 400   # a 30-word answer plus reasoning (a live call used 387)


def estimate(n: int) -> tuple[float, float]:
    """(tokens, USD) for n files, assuming each has the full SUMMARY_INPUT_CHARS of text: an upper bound."""
    per_in = summaries.SUMMARY_INPUT_CHARS / CHARS_PER_TOKEN + PROMPT_OVERHEAD_TOKENS
    usd = n * (per_in * summaries.USD_PER_M_IN + EXPECTED_OUTPUT_TOKENS * summaries.USD_PER_M_OUT) / 1e6
    return n * (per_in + EXPECTED_OUTPUT_TOKENS), usd


def pages_of(url: str) -> list[dict]:
    """The first pages of a PDF, with OCR when it is scanned, the way indexing reads it."""
    from backend.rag_pipeline.indexing.detector import is_handwritten
    from backend.rag_pipeline.indexing.extractors import extract_text
    response = httpx.get(url, timeout=60.0)
    response.raise_for_status()
    with tempfile.NamedTemporaryFile(suffix=".pdf") as tmp:
        tmp.write(response.content)
        tmp.flush()
        return extract_text(tmp.name, is_handwritten=is_handwritten(tmp.name))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--classroom", type=uuid.UUID, help="only this classroom id (UUID)")
    ap.add_argument("--run", action="store_true", help="actually call the model and write; without it, only estimate")
    ap.add_argument("--limit", type=int, default=0, help="with --run, stop after this many files")
    a = ap.parse_args()

    db = SessionLocal()
    try:
        query = db.query(Resource).filter(Resource.personal_copy_of.is_(None), Resource.indexed.is_(True),
                                          (Resource.summary.is_(None)) | (Resource.summary == ""))
        if a.classroom:
            query = query.filter(Resource.classroom_id == a.classroom)
        todo = query.order_by(Resource.classroom_id, Resource.created_at).all()
        if a.limit:
            todo = todo[:a.limit]

        tokens, usd = estimate(len(todo))
        print(f"{len(todo)} files need a summary (model {summaries.SUMMARY_MODEL}). "
              f"Estimated at most {tokens:.0f} tokens, about ${usd:.4f} at the assumed prices "
              f"(${summaries.USD_PER_M_IN}/M in, ${summaries.USD_PER_M_OUT}/M out).")
        if not a.run:
            print("Nothing was changed. Rerun with --run to write them.")
            return

        done = failed = used_in = used_out = 0
        for r in todo:
            try:
                pages = pages_of(r.file_path)
                summary, usage = summaries.summarize_text(summaries.first_pages_text(pages), r.filename)
            except Exception as e:
                print(f"resource {r.id}  {r.filename}: could not read ({type(e).__name__})", flush=True)
                failed += 1
                continue
            used_in += usage.get("in", 0)
            used_out += usage.get("out", 0)
            if summary:
                r.summary = summary
                db.commit()
                done += 1
                print(f"resource {r.id}  {r.filename}: {summary}", flush=True)
            else:
                failed += 1
                print(f"resource {r.id}  {r.filename}: no summary (left empty)", flush=True)
        cost = (used_in * summaries.USD_PER_M_IN + used_out * summaries.USD_PER_M_OUT) / 1e6
        print(f"\n{done} written, {failed} left empty. Used {used_in} in / {used_out} out tokens, about ${cost:.4f}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
