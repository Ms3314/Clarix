"""The RAG triad for one set of answers, with every leg scored by one judge on the same retrieved chunks.

  context relevance   are the retrieved chunks about the question? (ContextualRelevancyMetric, new here)
  groundedness        are the answer's claims consistent with the chunks? (faithfulness)
  answer relevance    does the answer address the question? (answer_relevancy)

Groundedness and answer relevance come from the run_generation_judged result file, so run that first;
only context relevance is new. Correctness and refusals are carried over from the same file. Unanswerable
questions are left out of the triad: they have no right chunks, and they are scored as refusals.

Controls check the judge on this metric, since judge validation did not cover it: a golden's own evidence
quote should score high, and a chunk retrieved for a different question should score low.

Usage:
  python3 -m evals.run_rag_triad --answers evals/results/answers_dev50_....jsonl           # dry run: prints the count
  python3 -m evals.run_rag_triad --answers evals/results/answers_dev50_....jsonl --submit
Without --submit nothing is sent. Rerunning is free for anything already judged. Run one at a time.
"""
import argparse
import asyncio
import json
import os
import statistics
from datetime import datetime
from pathlib import Path

os.environ.setdefault("DEEPEVAL_TELEMETRY_OPT_OUT", "YES")

from deepeval.metrics import ContextualRelevancyMetric  # noqa: E402
from deepeval.test_case import LLMTestCase  # noqa: E402

from evals.batch_judge import BatchJudge  # noqa: E402
from evals.run_retrieval import GOLDENS, RESULTS  # noqa: E402

LEGS = ["context_relevance", "groundedness", "answer_relevance"]
WEAK = 0.5   # a leg under this counts as failing for that question


def avg(rows, name):
    vals = [r[name] for r in rows if r.get(name) is not None]
    return round(statistics.mean(vals), 3) if vals else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--answers", required=True)
    ap.add_argument("--judge", default="openai/gpt-oss-120b")
    ap.add_argument("--budget", type=float, default=0.05, help="hard cap in USD for this run")
    ap.add_argument("--total-budget", type=float, default=0.30, help="hard cap in USD across all runs of this judge model")
    ap.add_argument("--controls", type=int, default=10, help="questions used for each judge control")
    ap.add_argument("--submit", action="store_true", help="actually submit; without it, print the batch's size and cost and stop")
    a = ap.parse_args()

    stem = Path(a.answers).stem
    judged_path = RESULTS / f"generation_judged_{stem}__by_{a.judge.replace('/', '__')}.json"
    if not judged_path.exists():
        raise SystemExit(f"{judged_path.name} not found: run evals.run_generation_judged on these answers first")
    judged = json.loads(judged_path.read_text())
    per = {r["id"]: r for r in judged["per_golden"]}

    goldens = {g["id"]: g for g in map(json.loads, open(GOLDENS))}
    answers = {r["id"]: r for r in map(json.loads, open(a.answers))}
    ids = sorted(i for i in answers if goldens[i]["evidence"])
    n_controls = min(a.controls, len(ids))
    picked = ids[:: max(len(ids) // n_controls, 1)][:n_controls]

    def case(gid, contexts):
        return LLMTestCase(input=goldens[gid]["input"], actual_output=answers[gid]["answer"], retrieval_context=contexts)

    judge = BatchJudge(model=a.judge, budget_usd=a.budget, total_budget_usd=a.total_budget,
                       allow_submit=a.submit, max_rounds=1)
    cases = [("triad", g, case(g, answers[g]["contexts"])) for g in ids]
    cases += [("gold", g, case(g, [" ".join(e["quote"] for e in goldens[g]["evidence"])])) for g in picked]
    # The other question comes from the far side of the sorted list, so it is usually another chapter.
    cases += [("mismatch", g, case(g, [answers[ids[(ids.index(g) + len(ids) // 2) % len(ids)]]["contexts"][0]])) for g in picked]

    coros = [ContextualRelevancyMetric(model=judge, include_reason=False, async_mode=True).a_measure(tc, _show_indicator=False)
             for _, _, tc in cases]
    print(f"context relevance for {len(ids)} answers plus {2 * n_controls} control cases with {a.judge} (budget ${a.budget:.2f})")
    scores = asyncio.run(judge.drive(coros))
    if judge.refused:
        n = sum(r[0] for r in judge.refused)
        print(f"\nnothing written: {n} requests still need a batch (projected ${sum(r[1] for r in judge.refused):.4f}). "
              "Rerun with --submit to send them.")
        return

    controls = {"gold": [], "mismatch": []}
    relevance, errors = {}, {}
    for (kind, gid, _), score in zip(cases, scores):
        failed = isinstance(score, BaseException) or score is None
        if failed:
            errors[f"{kind}:{gid}"] = f"{type(score).__name__}: {score}"[:300]
        elif kind == "triad":
            relevance[gid] = score
        else:
            controls[kind].append(score)

    rows = [{"id": g, "query_type": goldens[g]["query_type"], "context_relevance": relevance.get(g),
             "groundedness": per[g].get("faithfulness"), "answer_relevance": per[g].get("answer_relevancy"),
             "correctness": per[g].get("correctness")} for g in ids]
    types = sorted({r["query_type"] for r in rows})
    report = {
        "config": {"answers": Path(a.answers).name, "judge": a.judge, "run_at": datetime.now().isoformat(timespec="seconds")},
        "n": len(rows),
        "overall": {m: avg(rows, m) for m in LEGS + ["correctness"]},
        "by_query_type": {t: {"n": len(s), **{m: avg(s, m) for m in LEGS + ["correctness"]}}
                          for t in types for s in [[r for r in rows if r["query_type"] == t]]},
        "weak_legs": {m: [r["id"] for r in rows if r.get(m) is not None and r[m] < WEAK] for m in LEGS},
        "controls": {k: {"n": len(v), "mean": round(statistics.mean(v), 3) if v else None} for k, v in controls.items()},
        "refusal": {k: v for k, v in judged["refusal"].items() if k != "per_unanswerable"},
        "judge_cost_usd": round(judge.spent_usd, 4),
        "errors": errors,
        "per_golden": rows,
    }
    out = RESULTS / f"rag_triad_{stem}__by_{a.judge.replace('/', '__')}.json"
    out.write_text(json.dumps(report, indent=2))

    print(f"\nRAG triad on {len(rows)} answers, judge cost ${judge.spent_usd:.4f}")
    for m, v in report["overall"].items():
        print(f"  {m:<18} {v}")
    print("by query_type (context / grounded / answer / correct):")
    for t, s in report["by_query_type"].items():
        print(f"  {t:<15} n={s['n']:<3} {s['context_relevance']} / {s['groundedness']} / {s['answer_relevance']} / {s['correctness']}")
    print("under", WEAK, report["weak_legs"])
    print("controls:", report["controls"])
    print("refusal:", report["refusal"])
    if errors:
        print("errors:", errors)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
