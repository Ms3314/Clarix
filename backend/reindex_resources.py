"""Re-index classroom resources into the current vector collections (see rag_service.CHROMA_COLLECTION_PREFIX).

Needed once after an embedding or chunking change. Without --run it only downloads each PDF, counts its
text and prints the estimated embedding cost: nothing is embedded or written. Scanned PDFs have no text
layer, so OCR text is not in the estimate. Run from the repo root.

Usage:
  python3 -m backend.reindex_resources                  # dry run, all classrooms
  python3 -m backend.reindex_resources --classroom <classroom-uuid>    # dry run, one classroom
  python3 -m backend.reindex_resources --classroom <classroom-uuid> --run
"""
import argparse
import uuid
import tempfile
from datetime import datetime

import httpx

from backend.rag_service import delete_resource_from_vectorstore, index_resource_from_url
from backend.Database import SessionLocal
from backend.models import Resource

USD_PER_MILLION_TOKENS = 0.01   # qwen/qwen3-embedding-8b on OpenRouter
CHARS_PER_TOKEN = 4


def count_chars(url: str) -> int:
    from backend.rag_pipeline.indexing.extractors import extract_text_from_pdf
    response = httpx.get(url, timeout=60.0)
    response.raise_for_status()
    with tempfile.NamedTemporaryFile(suffix=".pdf") as tmp:
        tmp.write(response.content)
        tmp.flush()
        return sum(len(p["text"]) for p in extract_text_from_pdf(tmp.name))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--classroom", type=uuid.UUID, help="only this classroom id (UUID)")
    ap.add_argument("--run", action="store_true", help="actually embed and write; without it, only estimate")
    a = ap.parse_args()

    db = SessionLocal()
    try:
        query = db.query(Resource).filter(Resource.personal_copy_of.is_(None))
        if a.classroom:
            query = query.filter(Resource.classroom_id == a.classroom)
        resources = query.order_by(Resource.classroom_id, Resource.id).all()

        if not a.run:
            total = 0
            for r in resources:
                try:
                    chars = count_chars(r.file_path)
                except Exception as e:
                    print(f"classroom {r.classroom_id}  resource {r.id}  {r.filename}: could not read ({e})")
                    continue
                total += chars
                print(f"classroom {r.classroom_id}  resource {r.id}  {r.resource_type}  {r.filename}: {chars} chars")
            tokens = total / CHARS_PER_TOKEN
            print(f"\n{len(resources)} resources, about {tokens:.0f} tokens, "
                  f"about ${tokens / 1e6 * USD_PER_MILLION_TOKENS:.4f} to embed. Nothing was changed. Rerun with --run.")
            return

        failed = 0
        for r in resources:
            delete_resource_from_vectorstore(r.classroom_id, r.id)   # so rerunning can't duplicate chunks
            ok = index_resource_from_url(r.file_path, r.classroom_id, r.id, r.resource_type, r.filename)
            r.indexed = ok
            r.indexed_at = datetime.utcnow() if ok else None
            db.commit()
            failed += not ok
            print(f"classroom {r.classroom_id}  resource {r.id}  {r.filename}: {'indexed' if ok else 'FAILED'}", flush=True)
        print(f"\n{len(resources) - failed} indexed, {failed} failed")
    finally:
        db.close()


if __name__ == "__main__":
    main()
