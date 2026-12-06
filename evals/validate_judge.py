"""Check that an LLM judge can be trusted before it grades the generator.

Agreement between two judges proves little (both can be lenient the same way), so this scores answers
whose quality we already know, built from the goldens:

  good       the golden's own reference answer          -> must score high
  off_topic  the reference answer of an unrelated golden -> must score low on relevancy and correctness
  corrupted  the reference answer rewritten with one factual error -> must score lower on faithfulness
             and correctness than the good version
  real       answers the tutor model actually wrote (existing answers file) -> compared across judges

Controls use the golden's evidence quotes as retrieval context. Faithfulness (DeepEval) penalises only
contradictions, so off_topic answers are NOT expected to score low on it; corrupted ones are.

Steps (run from the repo root with the project venv):
  venv/bin/python -m evals.validate_judge --build-controls            # needs OPENROUTER_API_KEY, ~Rs 0.5
  venv/bin/python -m evals.validate_judge --judge openai/gpt-oss-120b
  venv/bin/python -m evals.validate_judge --judge anthropic/claude-haiku-5.5
  venv/bin/python -m evals.validate_judge --compare openai/gpt-oss-120b anthropic/claude-haiku-5.5

Read evals/results/judge_validation/controls.jsonl after building: confirm each corrupted answer really
contains an error, and edit or delete the ones that do not.
"""
import argparse
import asyncio
import json
import os
import statistics
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault("DEEPEVAL_TELEMETRY_OPT_OUT", "YES")

from deepeval.test_case import LLMTestCase  # noqa: E402

from evals.batch_judge import BatchJudge  # noqa: E402
from evals.run_generation_judged import make_metrics, stratified_sample  # noqa: E402
from evals.run_retrieval import GOLDENS, RESULTS  # noqa: E402

OUT = RESULTS / "judge_validation"
CONTROLS = OUT / "controls.jsonl"
REAL = RESULTS / "answers_dev_qwen3.5-4b__ostep_openai_large_c1000_o100_clean_k5.jsonl"
CORRUPTOR = "meta-llama/llama-3.3-70b-instruct"   # not a judge candidate, so no self-grading overlap
METRICS = ["faithfulness", "answer_relevancy", "correctness"]

CORRUPT_PROMPT = """Rewrite the ANSWER so it contains exactly one clear factual error that contradicts the EVIDENCE: change a key number, reverse a cause and effect, or swap one technical term for a wrong one. Keep the length, tone and structure. Do not mention that there is an error. Output only the rewritten answer.

QUESTION: {question}

EVIDENCE:
{evidence}

ANSWER:
{answer}"""


def load_goldens():
    return {g["id"]: g for g in map(json.loads, open(GOLDENS))}


def evidence_ctx(g):
    return [e["quote"] for e in g["evidence"]]


def build_controls(n):
    from dotenv import load_dotenv
    from openai import OpenAI
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise SystemExit("OPENROUTER_API_KEY is not set (put it in the root .env)")
    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=key)

    dev = [g for g in load_goldens().values() if g["split"] == "dev" and g["evidence"]]
    sample = stratified_sample(dev, n)

    def corrupt(g):
        r = client.chat.completions.create(
            model=CORRUPTOR, temperature=0.3, max_tokens=800,
            messages=[{"role": "user", "content": CORRUPT_PROMPT.format(
                question=g["input"], evidence="\n".join(f"- {q}" for q in evidence_ctx(g)), answer=g["expected_output"])}])
        return r.choices[0].message.content.strip()

    with ThreadPoolExecutor(max_workers=4) as pool:
        corrupted = list(pool.map(corrupt, sample))

    rows = []
    for i, g in enumerate(sample):
        other = next(o for o in (sample[(i + k) % len(sample)] for k in range(1, len(sample)))
                     if str(o["chapter"]) != str(g["chapter"]))
        base = {"id": g["id"], "input": g["input"], "expected_output": g["expected_output"], "context": evidence_ctx(g)}
        rows += [{**base, "kind": "good", "answer": g["expected_output"]},
                 {**base, "kind": "off_topic", "answer": other["expected_output"], "answer_from": other["id"]},
                 {**base, "kind": "corrupted", "answer": corrupted[i]}]
    OUT.mkdir(exist_ok=True)
    CONTROLS.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n")
    print(f"wrote {len(rows)} controls for {len(sample)} goldens -> {CONTROLS}")
    print("NOW READ the corrupted answers and confirm each has a real error.")


def load_cases(real_path):
    cases = []
    for r in map(json.loads, open(CONTROLS)):
        cases.append((r["id"], r["kind"], LLMTestCase(input=r["input"], actual_output=r["answer"],
                                                      expected_output=r["expected_output"], retrieval_context=r["context"])))
    goldens = load_goldens()
    for r in map(json.loads, open(real_path)):
        g = goldens[r["id"]]
        if g["evidence"]:
            cases.append((r["id"], "real", LLMTestCase(input=g["input"], actual_output=r["answer"],
                                                       expected_output=g["expected_output"], retrieval_context=r["contexts"])))
    return cases


def mean(vals):
    vals = [v for v in vals if v is not None]
    return round(statistics.mean(vals), 3) if vals else None


def run_checks(summary, fail_rate):
    """Pass criteria, fixed before any scores were seen. A missing score fails the check (0.0 is a real score)."""
    g, o, c = summary["good"], summary["off_topic"], summary["corrupted"]
    def val(x):
        return float("nan") if x is None else x
    return {
        "good_scores_high (relevancy, correctness >= 0.8)": min(val(g["answer_relevancy"]), val(g["correctness"])) >= 0.8,
        "off_topic_scores_low (relevancy, correctness <= 0.4)": max(val(o["answer_relevancy"]), val(o["correctness"])) <= 0.4,
        "corrupted_correctness_below_good_by_0.2": val(g["correctness"]) - val(c["correctness"]) >= 0.2,
        "corrupted_faithfulness_below_good_by_0.2": val(g["faithfulness"]) - val(c["faithfulness"]) >= 0.2,
        "failed_calls_under_5_percent": fail_rate < 0.05,
    }


def recheck(judge):
    path = OUT / f"validation_{judge.replace('/', '__')}.json"
    r = json.loads(path.read_text())
    r["checks"] = run_checks(r["summary"], r["fail_rate"])
    path.write_text(json.dumps(r, indent=2))
    for name, ok in r["checks"].items():
        print(f"  {'PASS' if ok else 'FAIL'}  {name}")


def judge_run(a):
    cases = load_cases(a.real)
    judge = BatchJudge(model=a.judge, budget_usd=a.budget, total_budget_usd=a.total_budget, effort=a.effort)
    jobs, coros = [], []
    for cid, kind, tc in cases:
        for name, metric in make_metrics(judge).items():
            jobs.append((cid, kind, name))
            coros.append(metric.a_measure(tc, _show_indicator=False))
    print(f"judging {len(cases)} answers x 3 metrics = {len(coros)} measurements with {a.judge}", flush=True)
    results = asyncio.run(judge.drive(coros))

    items = {}
    for (cid, kind, name), res in zip(jobs, results):
        row = items.setdefault((cid, kind), {"id": cid, "kind": kind})
        if isinstance(res, BaseException):
            row[name], row[f"{name}_error"] = None, f"{type(res).__name__}: {res}"[:200]
        else:
            row[name] = res
    rows = list(items.values())
    summary = {k: {m: mean([r[m] for r in rows if r["kind"] == k]) for m in METRICS}
               for k in ("good", "off_topic", "corrupted", "real")}
    failed = sum(r[m] is None for r in rows for m in METRICS)
    fail_rate = round(failed / (len(rows) * len(METRICS)), 3)
    checks = run_checks(summary, fail_rate)
    report = {"judge": a.judge, "effort": a.effort, "n_answers": len(rows), "summary": summary, "fail_rate": fail_rate,
              "checks": checks, "cost_usd": round(judge.spent_usd, 4), "rounds": judge.rounds, "items": rows}
    path = OUT / f"validation_{a.judge.replace('/', '__')}.json"
    path.write_text(json.dumps(report, indent=2))
    print(f"\n{a.judge}: cost ${judge.spent_usd:.4f}, failed-call rate {fail_rate}")
    print(f"{'kind':<10}" + "".join(f"{m:>18}" for m in METRICS))
    for k, s in summary.items():
        print(f"{k:<10}" + "".join(f"{str(s[m]):>18}" for m in METRICS))
    for name, ok in checks.items():
        print(f"  {'PASS' if ok else 'FAIL'}  {name}")
    print(f"wrote {path}")


def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def spearman(x, y):
    if len(x) < 3:
        return None
    rx, ry = ranks(x), ranks(y)
    mx, my = statistics.mean(rx), statistics.mean(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = (sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry)) ** 0.5
    return round(num / den, 3) if den else None


def compare(j1, j2):
    load = lambda j: json.loads((OUT / f"validation_{j.replace('/', '__')}.json").read_text())  # noqa: E731
    a, b = load(j1), load(j2)
    ia = {(r["id"], r["kind"]): r for r in a["items"]}
    ib = {(r["id"], r["kind"]): r for r in b["items"]}
    print(f"agreement between {j1} and {j2} (Spearman rank correlation, mean absolute score difference)")
    for kinds, label in ((("real",), "real answers"), (("good", "off_topic", "corrupted", "real"), "all answers")):
        for m in METRICS:
            keys = [k for k in ia if k in ib and k[1] in kinds and ia[k][m] is not None and ib[k][m] is not None]
            x, y = [ia[k][m] for k in keys], [ib[k][m] for k in keys]
            mad = round(statistics.mean(abs(p - q) for p, q in zip(x, y)), 3) if keys else None
            print(f"  {label:<13} {m:<17} n={len(keys):<3} spearman={spearman(x, y)}  mean|diff|={mad}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--build-controls", action="store_true")
    ap.add_argument("--n", type=int, default=12, help="goldens per control kind")
    ap.add_argument("--judge")
    ap.add_argument("--compare", nargs=2, metavar="JUDGE")
    ap.add_argument("--recheck", metavar="JUDGE", help="recompute the pass/fail checks from a saved result")
    ap.add_argument("--real", default=str(REAL))
    ap.add_argument("--effort", default="low", choices=["low", "medium", "high"])
    ap.add_argument("--budget", type=float, default=0.15, help="hard cap in USD for this run")
    ap.add_argument("--total-budget", type=float, default=0.30, help="hard cap in USD across all runs of this judge model")
    a = ap.parse_args()
    if a.build_controls:
        build_controls(a.n)
    elif a.judge:
        judge_run(a)
    elif a.compare:
        compare(*a.compare)
    elif a.recheck:
        recheck(a.recheck)
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
