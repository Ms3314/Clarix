"""Retrieval-router eval: does backend.query_router send each tutor message the right way?

Each golden in goldens/router_v2.jsonl has a label, "retrieve" (needs the class notes) or "skip" (the chat is enough).
The costly error is a WRONG SKIP: a message that needs the notes but is answered without them. A wrong retrieve only
costs one search. So the headline numbers are wrong-skip rate (want ~0) and skip recall (the saving).

Usage (from the repo root):
  python3 -m evals.run_router --split dev --dry                 # rules only, no network: shows what the model would have to decide
  python3 -m evals.run_router --split dev                       # live, default ROUTER_MODEL (needs OPENROUTER_API_KEY)
  python3 -m evals.run_router --split dev --model typesafe/jev-1.14
Tune the threshold on `dev` (the p values are saved, so --sweep needs no new calls); run `test` once for a reported number.
"""
import argparse
import json
import statistics
import time
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from backend import query_router as qr

GOLDENS = Path(__file__).resolve().parent / "goldens" / "router_v2.jsonl"
RESULTS = Path(__file__).resolve().parent / "results"


def load(split: str, labels: str | None = None) -> list[dict]:
    rows = [json.loads(line) for line in GOLDENS.read_text().splitlines() if line.strip()]
    if labels:  # {id: "retrieve"|"skip"|"unsure"} from the review page; "unsure" cases are left out
        reviewed = json.loads(Path(labels).read_text())
        rows = [{**r, "label": reviewed.get(r["id"], r["label"])} for r in rows]
        rows = [r for r in rows if r["label"] != "unsure"]
    return [r for r in rows if split == "all" or r["split"] == split]


def decide(case: dict, dry: bool) -> dict:
    selection = {"quote": "x"} if case["selection"] else None
    if dry:
        rule = qr._rules(case["message"], case["history"], selection)
        route, reason, p, ms = (qr.SKIP if rule.route == qr.SKIP else "retrieve", rule.reason, None, 0) if rule else (None, "needs_model", None, 0)
    else:
        start = time.monotonic()
        d = qr.route_query(case["message"], case["history"], selection)
        # The two-way score is P(needs notes) = 1 - P(skip) from the three-way router; a skip needs P(skip) >= 1 - threshold.
        p = round(1 - d.probs[qr.SKIP], 4) if d.probs and qr.SKIP in d.probs else None
        route, reason, ms = (qr.SKIP if d.route == qr.SKIP else "retrieve"), d.reason, int((time.monotonic() - start) * 1000)   # goldens say retrieve
    return {"id": case["id"], "category": case["category"], "label": case["label"], "route": route, "reason": reason, "p": p, "ms": ms}


def summarize(rows: list[dict], threshold: float | None = None) -> dict:
    """threshold re-decides the model's rows from their stored p; rule rows keep their route."""
    def route_of(r):
        if threshold is not None and r["p"] is not None:
            return qr.SKIP if r["p"] < threshold else "retrieve"
        return r["route"]
    decided = [(r, route_of(r)) for r in rows if route_of(r)]
    need = [(r, x) for r, x in decided if r["label"] == "retrieve"]
    skip = [(r, x) for r, x in decided if r["label"] == "skip"]
    wrong_skip = [r["id"] for r, x in need if x == qr.SKIP]
    return {
        "n": len(rows), "undecided": len(rows) - len(decided),
        "accuracy": round(sum(x == r["label"] for r, x in decided) / max(len(decided), 1), 3),
        "wrong_skip_rate": round(len(wrong_skip) / max(len(need), 1), 3), "wrong_skips": wrong_skip,
        "skip_recall": round(sum(x == qr.SKIP for r, x in skip) / max(len(skip), 1), 3),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="dev", choices=["dev", "test", "all"])
    ap.add_argument("--model", help="override ROUTER_MODEL")
    ap.add_argument("--threshold", type=float, help="override ROUTER_SKIP_BELOW")
    ap.add_argument("--labels", help="JSON of reviewed labels copied from the review page; overrides the proposed ones")
    ap.add_argument("--dry", action="store_true", help="rules only, no model calls")
    ap.add_argument("--sweep", action="store_true", help="also show metrics at other thresholds, from the stored p values")
    args = ap.parse_args()
    if args.model:
        qr.ROUTER_MODEL = args.model
    if args.threshold is not None:
        qr.ROUTER_SKIP_BELOW = args.threshold

    rows = [decide(c, args.dry) for c in load(args.split, args.labels)]
    out = {"split": args.split, "model": None if args.dry else qr.ROUTER_MODEL, "threshold": qr.ROUTER_SKIP_BELOW,
           "dry": args.dry, "overall": summarize(rows)}
    errors = sum(r["reason"] in ("error", "unparsed") for r in rows)
    out["model_failures"] = errors
    lat = [r["ms"] for r in rows if r["p"] is not None]
    if lat:
        out["model_latency_ms"] = {"p50": int(statistics.median(lat)), "p95": int(sorted(lat)[int(0.95 * (len(lat) - 1))])}
    by_cat = defaultdict(list)
    for r in rows:
        by_cat[r["category"]].append(r)
    out["by_category"] = {c: summarize(v) for c, v in sorted(by_cat.items())}
    if args.sweep and any(r["p"] is not None for r in rows):
        out["sweep"] = {str(t): summarize(rows, t) for t in (0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5)}
    out["rows"] = rows

    print(json.dumps({k: v for k, v in out.items() if k != "rows"}, indent=1))
    if not args.dry:
        RESULTS.mkdir(exist_ok=True)
        name = f"router_{args.split}_{(args.model or qr.ROUTER_MODEL).replace('/', '_')}_{datetime.now():%Y%m%dT%H%M%S}.json"
        (RESULTS / name).write_text(json.dumps(out, indent=1))
        print("saved", RESULTS / name)


if __name__ == "__main__":
    main()
