"""Two-step router eval on goldens/router_v3.jsonl (+ router_multi.jsonl): skip / search / scoped, and WHICH files when scoped.

The production router (backend/query_router.py) runs in two steps and this eval calls the same requests:
  call 1  `route` (skip / search / scoped), for every case;
  call 2  one yes/no (`noul`) question per class file in one request, only for cases where P(scoped) >= --stage2-min (0.3,
          below any threshold we sweep), so the sweep can still re-score what production would have asked.
The state, questions, parsing and decision rules are imported from the production module, so this measures the code that ships;
only the HTTP call differs (any --model, longer timeout, parallel). Stored per case: both sets of probabilities and timings.

Reported: route accuracy and confusion; WRONG SKIP rate (needed notes, answered from chat; the headline); skip recall; scoped
precision/recall; and for cases that are truly scoped and predicted scoped: exact file-set accuracy, WRONG FILE KEPT (a file
the student did not mean; hides notes) and MISSED FILE; WRONG SCOPE rate (a non-scoped message sent into files). `--sweep`
re-scores other thresholds (skip, scope, per-file yes) from the stored probabilities. Tune on dev; run test once.

  python3 -m evals.run_router3 --dry                     # no calls: prints one state and both question sets
  python3 -m evals.run_router3 --split dev --labels evals/goldens/router_v3_judged.json --sweep
  python3 -m evals.run_router3 --split dev --no-multi    # only the single-file cases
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

from backend import query_router as qr

ROOT = Path(__file__).resolve().parent.parent
G = Path(__file__).resolve().parent / "goldens"
GOLDENS = [G / "router_v3.jsonl", G / "router_multi.jsonl"]
RESULTS = Path(__file__).resolve().parent / "results"
URL = qr.ROUTER_URL
ROUTES = ("skip", "search", "scoped")
STAGE2_MIN = 0.3


def targets_of(case: dict) -> list:
    """The files a scoped case should select, as a list (older cases store one name)."""
    t = case.get("target")
    return [t] if isinstance(t, str) else list(t or [])


def listed_for(case: dict) -> dict:
    return qr._listed(case["documents"])


def state_for(case: dict) -> str:
    return qr._state(case["message"], case["history"], listed_for(case))


def post(a, key: str, state: str, questions: dict) -> dict:
    r = httpx.post(URL, timeout=a.timeout, headers={"Authorization": f"Bearer {key}"},
                   json={"model": a.model, "state": state, "questions": questions})
    r.raise_for_status()
    return r.json().get("answers") or {}


def decide(case: dict, a, key: str, prior: dict | None = None) -> dict:
    """prior: a stored row for this case (--resume): call 1's answer is reused and only a missing call 2 is made."""
    row = {"id": case["id"], "category": case["category"], "label": case["label"], "targets": targets_of(case),
           "route_p": None, "file_p": None, "ms1": 0, "ms2": 0, "error": None}
    listed, state = listed_for(case), state_for(case)
    try:
        if prior and prior.get("route_p") and not prior.get("error"):
            row["route_p"], row["ms1"], row["file_p"], row["ms2"] = prior["route_p"], prior["ms1"], prior.get("file_p") or None, prior.get("ms2", 0)
        else:
            t = time.monotonic()
            row["route_p"] = qr._probs(post(a, key, state, qr._route_questions()).get("route") or {})
            row["ms1"] = int((time.monotonic() - t) * 1000)
        if not row["route_p"]:
            row["error"] = "unparsed"
            return row
        if row["route_p"].get("scoped", 0) >= a.stage2_min and listed and not row["file_p"]:
            t = time.monotonic()
            row["file_p"] = qr._yes_probs(post(a, key, state, qr._file_questions(listed)), listed)
            row["ms2"] = int((time.monotonic() - t) * 1000)
    except Exception as e:  # timeout, rate limit, no credits
        row["error"] = str(e)[:120]
    return row


def route_of(row: dict, scope_p: float, file_p: float, skip_below: float, max_files: int = qr.ROUTER_SCOPE_MAX_FILES):
    """(route, [files]) exactly as production would decide from this row's stored probabilities."""
    route, _ = qr._decide_route(row["route_p"] or {}, skip_below=skip_below, scope_p=scope_p)
    if route != qr.SCOPED:
        return route, []
    names = qr._pick_files(row["file_p"] or {}, file_min=file_p, max_files=max_files)
    return (qr.SCOPED, names) if names else (qr.SEARCH, [])


def summarize(rows, scope_p, file_p, skip_below):
    pred = [(r, *route_of(r, scope_p, file_p, skip_below)) for r in rows]
    need = [x for x in pred if x[0]["label"] != "skip"]
    scoped = [x for x in pred if x[0]["label"] == "scoped"]
    pscoped = [x for x in pred if x[1] == "scoped"]
    both = [x for x in pscoped if x[0]["label"] == "scoped"]      # truly scoped and predicted scoped
    exact = [x for x in both if set(x[2]) == set(x[0]["targets"])]
    wrong_kept = [x for x in both if set(x[2]) - set(x[0]["targets"])]
    missed = sum(len(set(x[0]["targets"]) - set(x[2])) for x in both)
    wanted = sum(len(x[0]["targets"]) for x in both)

    def div(n, d):
        return round(n / max(d, 1), 3)
    return {
        "n": len(rows), "route_accuracy": div(sum(x[1] == x[0]["label"] for x in pred), len(pred)),
        "wrong_skip_rate": div(sum(x[1] == "skip" for x in need), len(need)),
        "skip_recall": div(sum(x[1] == "skip" for x in pred if x[0]["label"] == "skip"), sum(x[0]["label"] == "skip" for x in pred)),
        "scoped_recall": div(len(both), len(scoped)),
        "scoped_precision": div(len(both), len(pscoped)),
        "file_set_exact_when_scoped": div(len(exact), len(both)),
        "wrong_file_kept_rate": div(len(wrong_kept), len(both)),
        "missed_file_rate": div(missed, wanted),
        "wrong_scope_rate": div(sum(x[0]["label"] != "scoped" for x in pscoped), sum(x[0]["label"] != "scoped" for x in pred)),
        "confusion": dict(Counter(f'{x[0]["label"]}->{x[1]}' for x in pred)),
    }


def load_cases(a):
    cases = [json.loads(l) for p in GOLDENS if p.exists() and not (a.no_multi and p.name == "router_multi.jsonl")
             for l in p.read_text().splitlines() if l.strip()]
    if a.labels:   # reviewed or judged labels: {id: {label, target}}; ids not in the file keep their own labels
        rev = json.loads(Path(a.labels).read_text())
        for c in cases:
            if c["id"] in rev:
                c["label"], c["target"] = rev[c["id"]]["label"], rev[c["id"]].get("target")
        cases = [c for c in cases if c["label"] in ROUTES]
    cases = [c for c in cases if a.split == "all" or c["split"] == a.split]
    return cases[:a.limit] if a.limit else cases


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="dev", choices=["dev", "test", "all"])
    ap.add_argument("--model", default=qr.ROUTER_MODEL)
    ap.add_argument("--labels", help="JSON of reviewed/judged labels: {id: {label, target}}")
    ap.add_argument("--scope-p", type=float, default=qr.ROUTER_SCOPE_P)
    ap.add_argument("--file-p", type=float, default=qr.ROUTER_FILE_P)
    ap.add_argument("--skip-below", type=float, default=qr.ROUTER_SKIP_BELOW, help="skip needs P(skip) >= 1 - this")
    ap.add_argument("--stage2-min", type=float, default=STAGE2_MIN, help="ask the per-file questions when P(scoped) >= this")
    ap.add_argument("--timeout", type=float, default=15.0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--resume", help="a saved results JSON of the same split: reuse its call-1 answers, redo only missing call 2s")
    ap.add_argument("--no-multi", action="store_true", help="leave out goldens/router_multi.jsonl")
    ap.add_argument("--sweep", action="store_true")
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()

    cases = load_cases(a)
    if a.dry:
        c = next(x for x in cases if x["label"] == "scoped")
        print(state_for(c))
        print(json.dumps(qr._route_questions(), indent=1))
        print(json.dumps(qr._file_questions(listed_for(c)), indent=1)[:900])
        print("expected:", c["label"], targets_of(c))
        scoped = sum(1 for x in cases if x["label"] == "scoped")
        print(f"{len(cases)} cases: {len(cases)} call-1 requests, plus call-2 requests for the cases with P(scoped) >= {a.stage2_min} "
              f"(about {scoped} to {scoped + len(cases) // 10}: the scoped cases and a few near misses)")
        return

    load_dotenv(ROOT / "backend" / ".env"); load_dotenv(ROOT / ".env")
    key = os.environ["OPENROUTER_API_KEY"]
    prior = {r["id"]: r for r in json.loads(Path(a.resume).read_text())["rows"]} if a.resume else {}
    with ThreadPoolExecutor(a.workers) as pool:
        rows = list(pool.map(lambda c: decide(c, a, key, prior.get(c["id"])), cases))
    out = {"model": a.model, "split": a.split, "settings": {"scope_p": a.scope_p, "file_p": a.file_p, "skip_below": a.skip_below},
           "failures": sum(bool(r["error"]) for r in rows), "calls": {"call1": len(rows), "call2": sum(r["file_p"] is not None for r in rows)},
           "overall": summarize(rows, a.scope_p, a.file_p, a.skip_below)}
    ok = [r for r in rows if not r["error"]]
    if ok:
        def pct(xs, f):
            return int(sorted(xs)[int(f * (len(xs) - 1))])
        out["latency_ms"] = {"call1_p50": int(statistics.median(r["ms1"] for r in ok)), "call1_p95": pct([r["ms1"] for r in ok], 0.95)}
        two = [r["ms2"] for r in ok if r["ms2"]]
        if two:
            out["latency_ms"].update({"call2_p50": int(statistics.median(two)), "call2_p95": pct(two, 0.95)})
    by = defaultdict(list)
    for r in rows:
        by[r["category"]].append(r)
    out["by_category"] = {c: {k: v for k, v in summarize(v, a.scope_p, a.file_p, a.skip_below).items() if k in ("n", "route_accuracy", "file_set_exact_when_scoped", "confusion")} for c, v in sorted(by.items())}
    if a.sweep:
        keep = ("route_accuracy", "scoped_recall", "scoped_precision", "file_set_exact_when_scoped", "wrong_file_kept_rate", "missed_file_rate", "wrong_scope_rate")
        out["sweep"] = {f"scope>={s} file>={f}": {k: v for k, v in summarize(rows, s, f, a.skip_below).items() if k in keep}
                        for s in (0.4, 0.6, 0.8) for f in (0.3, 0.5, 0.7)}
        out["sweep_skip"] = {f"skip>={round(1 - k, 2)}": {m: v for m, v in summarize(rows, a.scope_p, a.file_p, k).items()
                                                          if m in ("route_accuracy", "wrong_skip_rate", "skip_recall")}
                             for k in (0.02, 0.05, 0.1, 0.15, 0.25, 0.4)}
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
