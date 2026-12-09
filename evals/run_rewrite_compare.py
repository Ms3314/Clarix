"""Does query rewriting improve retrieval? Compare pipelines on conversational cases (goldens/followups_v1.jsonl).

Arms, all searching the same local index with the app's embedding (qwen3-8b) and scored by the same relevance rule as
run_retrieval.py (a chunk is relevant when it holds the gold evidence quote):
  oracle   the original clear golden question (an upper bound: what a perfect rewrite would give)
  A        production today: the student's message, plus the question before it when the message is short (_search_query)
  B        the rewritten query alone (backend/query_rewriter.py)
  C        A and B searched separately and merged by reciprocal rank fusion (what production does with QUERY_REWRITE=on)
"Two-step router" vs "two-step router + rewrite" is A vs C: the router never sees the rewrite, so retrieval is the only place
the two pipelines differ. Reported: hit@5, recall@5 and MRR per arm and per kind (followup / messy), the paired difference
C - A with a bootstrap 95% interval, and wins / losses / ties. Improvement is called significant only when the interval is
above zero. Rewrites and ranks are saved so single cases can be read.

  python3 -m evals.run_rewrite_compare --split dev --dry   # counts only, no calls
  python3 -m evals.run_rewrite_compare --split dev
Needs goldens/followups_v1.jsonl (make_followups.py) and the local index (retrieval_index.py --embedding qwen3-8b --chunk-size 1000 --overlap 100 --clean).
"""
import argparse
import json
import os
import random
import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
G = Path(__file__).resolve().parent / "goldens"
RESULTS = Path(__file__).resolve().parent / "results"
ARMS = ("oracle", "A", "B", "C")
METRICS = ("hit@5", "recall@5", "mrr")


def bootstrap_ci(diffs, n=2000, seed=7):
    """95% interval of the mean of paired differences."""
    rnd = random.Random(seed)
    means = sorted(sum(rnd.choice(diffs) for _ in diffs) / len(diffs) for _ in range(n))
    return round(means[int(0.025 * n)], 3), round(means[int(0.975 * n) - 1], 3)


def compare(rows, arm_new="C", arm_old="A", metric="recall@5"):
    d = [r[arm_new][metric] - r[arm_old][metric] for r in rows]
    if not d:
        return {}
    lo, hi = bootstrap_ci(d)
    return {"mean_diff": round(sum(d) / len(d), 3), "ci95": [lo, hi], "wins": sum(x > 0 for x in d), "losses": sum(x < 0 for x in d),
            "ties": sum(x == 0 for x in d), "significant_improvement": lo > 0, "significant_drop": hi < 0}


def mean_metrics(rows):
    return {arm: {m: round(sum(r[arm][m] for r in rows) / max(len(rows), 1), 3) for m in METRICS} for arm in ARMS}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="dev", choices=["dev", "test"])
    ap.add_argument("--embedding", default="qwen3-8b")
    ap.add_argument("--chunk-size", type=int, default=1000)
    ap.add_argument("--overlap", type=int, default=100)
    ap.add_argument("--k", type=int, default=5)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--rewrite-model", help="default: backend.query_rewriter.REWRITE_MODEL")
    ap.add_argument("--rewrite-timeout", type=float, help="seconds; use a long one (15) to judge quality apart from speed")
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()

    path = G / "followups_v1.jsonl"
    if not path.exists():
        raise SystemExit("goldens/followups_v1.jsonl is missing: run python3 -m evals.make_followups first")
    cases = [json.loads(l) for l in path.read_text().splitlines() if l.strip()]
    cases = [c for c in cases if c["split"] == a.split]
    if a.limit:
        cases = cases[:a.limit]
    if a.dry:
        print(f"{len(cases)} cases -> {len(cases)} rewrite calls and {3 * len(cases)} query embeddings "
              f"(oracle, A, B; C reuses A and B). Nothing was called.")
        return

    load_dotenv(ROOT / "backend" / ".env"); load_dotenv(ROOT / ".env")
    from backend import query_rewriter
    if a.rewrite_model:
        query_rewriter.REWRITE_MODEL = a.rewrite_model
    if a.rewrite_timeout:
        query_rewriter.REWRITE_TIMEOUT = a.rewrite_timeout
    from backend.query_router import _search_query
    from backend.scoped_search import fuse_results
    from evals.retrieval_index import get_vectorstore
    from evals.run_retrieval import make_retriever, score_golden
    from evals.validate_goldens import normalize

    store = get_vectorstore(a.embedding, a.chunk_size, a.overlap, clean=True)
    if store._collection.count() == 0:
        raise SystemExit("the local index is empty: python3 -m evals.retrieval_index --embedding qwen3-8b --chunk-size 1000 --overlap 100 --clean")
    search = make_retriever(store, "dense")

    def run(case):
        rewritten, ms = query_rewriter.rewrite_query(case["message"], case["history"])
        queries = {"oracle": case["input"], "A": _search_query(case["message"], case["history"]), "B": rewritten or _search_query(case["message"], case["history"])}
        hits = {arm: search(q, 10) for arm, q in queries.items()}
        wrap = lambda arm: [SimpleNamespace(page_content=t, metadata={"page": p}) for t, p, _ in hits[arm]]
        fused = fuse_results([wrap("A"), wrap("B")], a.k) if rewritten else wrap("A")[:a.k]
        golden = {"evidence": case["evidence"]}
        row = {"id": case["id"], "kind": case["kind"], "message": case["message"], "rewrite": rewritten, "rewrite_ms": ms,
               "rewrite_failed": rewritten is None, "queries": queries}
        for arm in ("oracle", "A", "B"):
            row[arm] = score_golden(golden, [(normalize(t), p) for t, p, _ in hits[arm]])
        row["C"] = score_golden(golden, [(normalize(c.page_content), c.metadata["page"]) for c in fused])
        return row

    with ThreadPoolExecutor(a.workers) as pool:
        rows = list(pool.map(run, cases))
    ok = [r for r in rows if not r["rewrite_failed"]]
    out = {"split": a.split, "n": len(rows), "rewrite_model": query_rewriter.REWRITE_MODEL, "rewrite_failures": len(rows) - len(ok), "rewrite_timeout_s": query_rewriter.REWRITE_TIMEOUT,
           "rewrite_ms": {"p50": int(statistics.median(r["rewrite_ms"] for r in ok)) if ok else None,
                          "p95": sorted(r["rewrite_ms"] for r in ok)[int(0.95 * (len(ok) - 1))] if ok else None},
           "overall": mean_metrics(rows), "by_kind": {k: mean_metrics([r for r in rows if r["kind"] == k]) for k in ("followup", "messy")},
           "C_minus_A": {m: compare(rows, "C", "A", m) for m in ("recall@5", "hit@5")},
           "B_minus_A": {m: compare(rows, "B", "A", m) for m in ("recall@5", "hit@5")},
           "C_minus_A_by_kind": {k: compare([r for r in rows if r["kind"] == k], "C", "A") for k in ("followup", "messy")}}
    if len(ok) < 0.8 * len(rows):
        print(f"WARNING: {len(rows) - len(ok)} of {len(rows)} rewrites failed or timed out; those cases fall back to A, so this comparison is NOT valid")
    print(json.dumps(out, indent=1))
    RESULTS.mkdir(exist_ok=True)
    name = f"rewrite_compare_{a.split}_{datetime.now():%Y%m%dT%H%M%S}.json"
    (RESULTS / name).write_text(json.dumps({**out, "rows": rows}, indent=1, ensure_ascii=False))
    print("saved", RESULTS / name)


if __name__ == "__main__":
    main()
