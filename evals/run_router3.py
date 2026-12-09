"""Three-way router eval on goldens/router_v3.jsonl: skip / search / scoped (search inside one named document).

One OpenRouter Decisions API call per case with two `choice` questions: `route` (skip, search or scoped) and `document`
(which of the class's files, only used when route is scoped). What happens after the route is not tested here.

Reported: route accuracy and confusion; WRONG SKIP rate (needed notes, answered from chat); scoped precision/recall;
document accuracy on truly scoped cases; WRONG SCOPE rate (a search or hard-negative message sent into a single
document, which hides the rest of the notes). Scoped is accepted only if P(scoped) >= --scope-p and P(document) >= --doc-p,
otherwise it falls back to search. --sweep re-scores other settings from the stored probabilities.

  python3 -m evals.run_router3 --split dev --sweep
  python3 -m evals.run_router3 --split dev --model typesafe/jev-1.14 --sweep
  python3 -m evals.run_router3 --dry     # no calls: prints the state and questions for one case
"""
import argparse
import json
import os
import statistics
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = Path(__file__).resolve().parent / "goldens" / "router_v3.jsonl"
RESULTS = Path(__file__).resolve().parent / "results"
URL = "https://openrouter.ai/api/alpha/decisions"
ROUTES = ("skip", "search", "scoped")
HISTORY_TURNS, TURN_CHARS = 4, 300

ROUTE_Q = {
    "type": "choice",
    "instructions": ("A student sent a new message to a classroom tutor that can search the teacher's uploaded files. "
                     "Pick the one action the tutor should take first."),
    "criteria": {
        "skip": "The chat above is enough: thanks, chit-chat, or only shortening, reformatting or translating the previous answer.",
        "search": "Search all of the class notes: a course question, a request to re-explain a topic, or any message that does not name one specific file.",
        "scoped": "The student names ONE specific file from the list (by its name, number or description) and wants it used, so search only inside that file. A number or word that is part of the topic, not a file reference, does not count.",
    },
}


def state_for(case: dict) -> str:
    files = "\n".join(f'- {d["name"]}: {d["summary"]}' for d in case["documents"])
    chat = "\n".join(f'{m["role"]}: {m["content"][:TURN_CHARS]}' for m in case["history"][-HISTORY_TURNS:]) or "(no earlier messages)"
    return f"Files in this class:\n{files}\n\nChat so far:\n{chat}\n\nNEW message: {case['message']}"


def questions_for(case: dict) -> dict:
    doc_q = {"type": "choice",
             "instructions": "Which one file from the list does the student's NEW message refer to? If it refers to none, pick the closest topic match.",
             "criteria": {d["name"]: d["summary"] for d in case["documents"]}}
    return {"route": ROUTE_Q, "document": doc_q}


def probs(answer: dict) -> dict:
    """{option: probability} from a choice answer, whatever the winner field is called."""
    p = answer.get("probabilities")
    if isinstance(p, dict) and p:
        return {k: float(v) for k, v in p.items()}
    if isinstance(p, list) and p and isinstance(p[0], dict):
        return {x.get("key") or x.get("name"): float(x.get("probability", 0)) for x in p}
    return {}


def decide(case: dict, a, key: str) -> dict:
    row = {"id": case["id"], "category": case["category"], "label": case["label"], "target": case["target"],
           "route_p": None, "doc_p": None, "ms": 0, "error": None}
    try:
        t = time.monotonic()
        r = httpx.post(URL, timeout=a.timeout, headers={"Authorization": f"Bearer {key}"},
                       json={"model": a.model, "state": state_for(case), "questions": questions_for(case)})
        r.raise_for_status()
        answers = r.json().get("answers") or {}
        row["ms"] = int((time.monotonic() - t) * 1000)
        row["route_p"], row["doc_p"] = probs(answers.get("route", {})), probs(answers.get("document", {}))
        if not row["route_p"]:
            row["error"] = "unparsed"
    except Exception as e:  # timeout, rate limit, no credits
        row["error"] = str(e)[:120]
    return row


def route_of(row: dict, scope_p: float, doc_p: float, skip_below: float):
    """(route, document). Anything unclear becomes search: the safe choice."""
    rp = row["route_p"]
    if not rp:
        return "search", None
    if rp.get("skip", 0) >= max(1 - skip_below, 0.5) and rp.get("skip", 0) == max(rp.values()):
        return "skip", None
    if rp.get("scoped", 0) >= scope_p and row["doc_p"]:
        doc, p = max(row["doc_p"].items(), key=lambda kv: kv[1])
        if p >= doc_p:
            return "scoped", doc
    return "search", None


def summarize(rows, scope_p, doc_p, skip_below):
    pred = [(r, *route_of(r, scope_p, doc_p, skip_below)) for r in rows]
    need = [x for x in pred if x[0]["label"] != "skip"]
    scoped = [x for x in pred if x[0]["label"] == "scoped"]
    predicted_scoped = [x for x in pred if x[1] == "scoped"]
    ok_doc = [x for x in scoped if x[1] == "scoped" and x[2] == x[0]["target"]]
    return {
        "n": len(rows), "route_accuracy": round(sum(x[1] == x[0]["label"] for x in pred) / max(len(pred), 1), 3),
        "wrong_skip_rate": round(sum(x[1] == "skip" for x in need) / max(len(need), 1), 3),
        "skip_recall": round(sum(x[1] == "skip" for x in pred if x[0]["label"] == "skip") / max(sum(x[0]["label"] == "skip" for x in pred), 1), 3),
        "scoped_recall": round(sum(x[1] == "scoped" for x in scoped) / max(len(scoped), 1), 3),
        "scoped_precision": round(sum(x[0]["label"] == "scoped" for x in predicted_scoped) / max(len(predicted_scoped), 1), 3),
        "document_accuracy_on_scoped": round(len(ok_doc) / max(len(scoped), 1), 3),
        "wrong_scope_rate": round(sum(x[0]["label"] != "scoped" for x in predicted_scoped) / max(sum(x[0]["label"] != "scoped" for x in pred), 1), 3),
        "wrong_document_rate_when_scoped": round(sum(x[0]["label"] == "scoped" and x[2] != x[0]["target"] for x in predicted_scoped) / max(len(predicted_scoped), 1), 3),
        "confusion": dict(Counter(f'{x[0]["label"]}->{x[1]}' for x in pred)),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="dev", choices=["dev", "test", "all"])
    ap.add_argument("--model", default=os.getenv("ROUTER_MODEL", "cloudflare/clef-flash"))
    ap.add_argument("--labels", help="JSON of reviewed labels from the review page: {id: {label, target}}")
    ap.add_argument("--scope-p", type=float, default=0.6)
    ap.add_argument("--doc-p", type=float, default=0.5)
    ap.add_argument("--skip-below", type=float, default=0.15, help="skip needs P(skip) >= 1 - this")
    ap.add_argument("--timeout", type=float, default=15.0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--sweep", action="store_true")
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()

    cases = [json.loads(l) for l in GOLDENS.read_text().splitlines() if l.strip()]
    if a.labels:
        rev = json.loads(Path(a.labels).read_text())
        for c in cases:
            if c["id"] in rev:
                c["label"], c["target"] = rev[c["id"]]["label"], rev[c["id"]].get("target")
        cases = [c for c in cases if c["label"] in ROUTES]
    cases = [c for c in cases if a.split == "all" or c["split"] == a.split]
    if a.limit:
        cases = cases[:a.limit]
    if a.dry:
        c = next(x for x in cases if x["label"] == "scoped")
        print(state_for(c)); print(json.dumps(questions_for(c), indent=1)); print("expected:", c["label"], c["target"]); return

    load_dotenv(ROOT / "backend" / ".env"); load_dotenv(ROOT / ".env")
    key = os.environ["OPENROUTER_API_KEY"]
    with ThreadPoolExecutor(a.workers) as pool:
        rows = list(pool.map(lambda c: decide(c, a, key), cases))
    out = {"model": a.model, "split": a.split, "settings": {"scope_p": a.scope_p, "doc_p": a.doc_p, "skip_below": a.skip_below},
           "failures": sum(bool(r["error"]) for r in rows), "overall": summarize(rows, a.scope_p, a.doc_p, a.skip_below)}
    lat = [r["ms"] for r in rows if not r["error"]]
    if lat:
        out["latency_ms"] = {"p50": int(statistics.median(lat)), "p95": int(sorted(lat)[int(0.95 * (len(lat) - 1))])}
    by = defaultdict(list)
    for r in rows:
        by[r["category"]].append(r)
    out["by_category"] = {c: {k: v for k, v in summarize(v, a.scope_p, a.doc_p, a.skip_below).items() if k in ("n", "route_accuracy", "confusion")} for c, v in sorted(by.items())}
    if a.sweep:
        out["sweep"] = {f"scope>={s} doc>={d}": {k: v for k, v in summarize(rows, s, d, a.skip_below).items() if k != "confusion"}
                        for s in (0.4, 0.6, 0.8) for d in (0.3, 0.5, 0.7)}
    errs = [r["error"] for r in rows if r["error"]]
    if errs:
        out["first_errors"] = errs[:3]
    print(json.dumps(out, indent=1))
    RESULTS.mkdir(exist_ok=True)
    name = f"router3_{a.split}_{a.model.replace('/', '_')}_{datetime.now():%Y%m%dT%H%M%S}.json"
    (RESULTS / name).write_text(json.dumps({**out, "rows": rows}, indent=1))
    print("saved", RESULTS / name)


if __name__ == "__main__":
    main()
