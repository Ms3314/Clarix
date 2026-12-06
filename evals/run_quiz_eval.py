"""Run the app's quiz pipeline over the frozen topics and report the checks that need no judge.

Each topic goes through the same steps as the app (backend/quiz_ai.py): retrieve, write_questions,
check_answers. Retrieval uses the local eval index, the same settings as the app, so OSTEP stands in
for a classroom's notes. Questions from before and after the answer check are both saved, so later
layers can score what the check removed.

Reported per split: how many of the requested questions survive, what each validation rule dropped,
what the answer check dropped, whether off-notes topics are declined, whether chunks and quotes come
from the topic's chapter, where the correct option lands, and measured cost and time per quiz.

Without --run nothing is sent: it prints the exact calls and an estimated cost. With no calls left to
make, it only rebuilds the report from the saved quizzes, which is free. Finished topics are saved
one per line, so rerunning never pays for them twice.

Usage:
  python3 -m evals.run_quiz_eval --split dev              # dry run: counts only
  python3 -m evals.run_quiz_eval --split dev --run
Tune on dev; run test once for a reported number.
"""
import argparse
import json
import statistics
import time
from collections import Counter
from datetime import datetime
from pathlib import Path

from langchain_core.documents import Document

from backend.quiz_ai import QUIZ_CHECK_MODEL, TUTOR_MODEL, check_answers, note_chunk_count, write_questions
from evals.retrieval_index import collection_name, get_vectorstore
from evals.run_retrieval import RESULTS, make_retriever

TOPICS = Path(__file__).resolve().parent / "goldens" / "quiz_topics_v1.jsonl"
CHAPTERS = Path(__file__).resolve().parent / "corpus" / "chapters.json"

# The retrieval settings the app uses.
EMBEDDING, CHUNK_SIZE, OVERLAP, CLEAN = "openai-large", 1000, 100, True
MAX_ATTEMPTS = 3   # write_questions and check_answers each retry this many times on an unusable reply

# Assumptions for the dry run's estimate only, in USD per call, from OpenRouter's listed prices:
# about 2900 in / 2000 out tokens to write and 900 in / 1000 out to check. Real costs are reported after a run.
EST_WRITE_USD = 2900 * 0.091e-6 + 2000 * 0.182e-6
EST_CHECK_USD = 900 * 0.15e-6 + 1000 * 0.60e-6
EST_EMBED_USD = 20 * 0.13e-6
RUPEES_PER_USD = 90


def run_topic(t, search):
    k = note_chunk_count(t["num_questions"])
    docs = [Document(page_content=text, metadata={"source": "ostep.pdf", "page": page}) for text, page, _ in search(t["topic"], k)]
    write_stats, check_stats, rejected = {}, {}, Counter()
    start = time.time()
    written, reason = write_questions(t["topic"], t["difficulty"], t["num_questions"], docs, stats=write_stats, rejected=rejected)
    write_seconds = time.time() - start
    start = time.time()
    kept = check_answers(written, stats=check_stats)
    return {**t, "chunk_pages": [d.metadata["page"] for d in docs], "chunks": [d.page_content for d in docs],
            "written": written, "kept": kept, "reason": reason, "rejected": dict(rejected),
            "write_stats": write_stats, "check_stats": check_stats,
            "write_seconds": round(write_seconds, 1), "check_seconds": round(time.time() - start, 1)}


def summarize(rows, split, writer, checker):
    chapters = {int(c): (m["start"], m["end"]) for c, m in json.loads(CHAPTERS.read_text()).items()}
    on = [r for r in rows if r["kind"] == "on_notes"]
    off = [r for r in rows if r["kind"] == "off_notes"]

    def in_chapter(r, page):
        start, end = chapters[r["chapter"]]
        return page is not None and start <= page <= end

    requested = sum(r["num_questions"] for r in on)
    written, kept = sum(len(r["written"]) for r in on), sum(len(r["kept"]) for r in on)
    pages = [in_chapter(r, p) for r in on for p in r["chunk_pages"]]
    quotes = [in_chapter(r, q["source_page"]) for r in on for q in r["kept"]]
    cost = [r["write_stats"].get("cost_usd", 0) + r["check_stats"].get("cost_usd", 0) for r in rows]
    seconds = [r["write_seconds"] + r["check_seconds"] for r in rows]
    by_difficulty = {}
    for d in ("easy", "medium", "hard"):
        s = [r for r in on if r["difficulty"] == d]
        if s:
            by_difficulty[d] = {"topics": len(s), "requested": sum(r["num_questions"] for r in s),
                                "written": sum(len(r["written"]) for r in s), "kept": sum(len(r["kept"]) for r in s)}
    return {
        "config": {"split": split, "writer": writer, "checker": checker, "run_at": datetime.now().isoformat(timespec="seconds")},
        "topics_done": len(rows),
        "on_notes": {
            "topics": len(on), "requested": requested, "written": written, "kept": kept,
            "yield": round(kept / requested, 3) if requested else None,
            "check_drop_rate": round(1 - kept / written, 3) if written else None,
            "empty_quizzes": [r["id"] for r in on if not r["kept"]],
            "by_difficulty": by_difficulty,
            "chunks_from_right_chapter": round(sum(pages) / len(pages), 3) if pages else None,
            "kept_quotes_from_right_chapter": round(sum(quotes) / len(quotes), 3) if quotes else None,
            "correct_option_positions": dict(sorted(Counter(q["correct_answer"] for r in on for q in r["kept"]).items())),
        },
        "off_notes": {
            "topics": len(off), "declined": sum(not r["written"] for r in off),
            "leaked_after_check": {r["id"]: len(r["kept"]) for r in off if r["kept"]},
            "written_before_check": {r["id"]: len(r["written"]) for r in off if r["written"]},
            "declined_by_subtype": {s: f"{sum(not r['written'] for r in off if r['subtype'] == s)}/{sum(r['subtype'] == s for r in off)}"
                                    for s in sorted({r["subtype"] for r in off})},
        },
        "rejected_by_rule": dict(sum((Counter(r["rejected"]) for r in rows), Counter())),
        "model_calls": {"write": sum(r["write_stats"].get("calls", 0) for r in rows),
                        "check": sum(r["check_stats"].get("calls", 0) for r in rows)},
        "cost_usd": {"total": round(sum(cost), 5), "mean_per_quiz": round(statistics.mean(cost), 5) if cost else None},
        "seconds_per_quiz": {"mean": round(statistics.mean(seconds), 1), "max": max(seconds)} if seconds else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="dev", choices=["dev", "test"])
    ap.add_argument("--run", action="store_true", help="actually make the calls; without it, print them and stop")
    ap.add_argument("--budget", type=float, default=0.05, help="stop starting topics once this run has spent this many USD")
    a = ap.parse_args()

    topics = [t for t in map(json.loads, open(TOPICS)) if t["split"] == a.split]
    slug = lambda m: m.replace("/", "__")
    stem = f"quiz_{a.split}_{slug(TUTOR_MODEL)}__check_{slug(QUIZ_CHECK_MODEL)}__{collection_name(EMBEDDING, CHUNK_SIZE, OVERLAP, CLEAN)}"
    out_path = RESULTS / f"{stem}.jsonl"
    done = {json.loads(line)["id"] for line in open(out_path)} if out_path.exists() else set()
    todo = [t for t in topics if t["id"] not in done]

    if todo:
        est = len(todo) * (EST_WRITE_USD + EST_CHECK_USD + EST_EMBED_USD)
        print(f"{a.split}: {len(topics)} topics, {len(done)} done, {len(todo)} to run "
              f"({sum(t['kind'] == 'on_notes' for t in todo)} on notes, {sum(t['kind'] == 'off_notes' for t in todo)} off notes), "
              f"{sum(t['num_questions'] for t in todo)} questions requested")
        print(f"  {len(todo)} OpenAI embedding calls ({EMBEDDING})")
        print(f"  {len(todo)} {TUTOR_MODEL} calls to write, up to {len(todo) * MAX_ATTEMPTS} if every reply needs all retries")
        print(f"  up to {len(todo)} {QUIZ_CHECK_MODEL} calls to check, up to {len(todo) * MAX_ATTEMPTS} with retries; "
              "none for a topic with no questions")
        print(f"  estimated ${est:.4f} (about Rs {est * RUPEES_PER_USD:.1f}), at most ${est * MAX_ATTEMPTS:.4f} "
              f"(about Rs {est * MAX_ATTEMPTS * RUPEES_PER_USD:.1f}); budget ${a.budget:.2f}. These are live calls, not batch.")
        if not a.run:
            print("nothing sent. Rerun with --run to make these calls.")
            return

        search = make_retriever(get_vectorstore(EMBEDDING, CHUNK_SIZE, OVERLAP, CLEAN), "dense")
        spent = 0.0
        RESULTS.mkdir(exist_ok=True)
        for n, t in enumerate(todo, 1):
            if spent >= a.budget:
                print(f"budget reached (${spent:.4f}), stopping with {len(todo) - n + 1} topics left; rerun to continue")
                break
            try:
                row = run_topic(t, search)
            except Exception as e:   # not saved, so a rerun tries this topic again
                print(f"[{n}/{len(todo)}] {t['id']} FAILED: {type(e).__name__}: {str(e)[:200]}", flush=True)
                continue
            spent += row["write_stats"].get("cost_usd", 0) + row["check_stats"].get("cost_usd", 0)
            with open(out_path, "a") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(f"[{n}/{len(todo)}] {t['id']} written {len(row['written'])} kept {len(row['kept'])} "
                  f"rejected {row['rejected']} spent so far ${spent:.4f}", flush=True)

    rows = [json.loads(line) for line in open(out_path)] if out_path.exists() else []
    if not rows:
        print("no saved quizzes to report")
        return
    report = summarize(rows, a.split, TUTOR_MODEL, QUIZ_CHECK_MODEL)
    path = RESULTS / f"{stem}__report.json"
    path.write_text(json.dumps(report, indent=2))
    print(json.dumps({k: v for k, v in report.items() if k != "config"}, indent=2))
    print(f"wrote {path}")


if __name__ == "__main__":
    main()
