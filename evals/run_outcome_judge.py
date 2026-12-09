"""Outcome judge for the router: would answering WITHOUT searching the notes have hurt the student?

Human labels for "skip" are really a claim about outcomes: the chat alone is enough. This script tests that claim.
For each case (OSTEP classroom only, the one with a local notes index):
  1. retrieve the notes the app would have found (same query the router would search with),
  2. answer from the chat alone with the app's no-notes prompt (what a SKIP produces),
  3. ask a judge model, shown the retrieved notes as reference, whether that chat-only answer is adequate:
     fully addresses the message, and says nothing the notes contradict or that goes beyond them in a way that matters.
adequate -> label "skip" (searching was unnecessary), not adequate -> label "retrieve".
It then reports agreement with the human labels and lists the disagreements for a second look.

Needs OPENROUTER_API_KEY and the local OSTEP index:  python3 -m evals.retrieval_index --embedding qwen3-8b --clean
Usage (repo root):
  python3 -m evals.run_outcome_judge --limit 5                        # try it on 5 cases
  python3 -m evals.run_outcome_judge --judge openai/gpt-oss-120b      # all OS cases
Writes evals/results/judge_labels_<judge>.json ({id: label}), usable as `run_router --labels`.
"""
import argparse
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI

from backend import query_router as qr
from backend.rag_service import (OPENROUTER_BASE_URL, TUTOR_MODEL, TUTOR_NO_NOTES_PROMPT, TUTOR_SYSTEM_PROMPT,
                                 TUTOR_MAX_TOKENS, TUTOR_TEMPERATURE, THINK)
from evals.generate_answers import SYLLABUS, format_context
from evals.retrieval_index import get_vectorstore
from evals.run_retrieval import RESULTS, make_retriever

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = Path(__file__).resolve().parent / "goldens" / "router_v2.jsonl"
REVIEWED = Path(__file__).resolve().parent / "goldens" / "router_v2_reviewed.json"

# What a model that skips the notes would write if it just answers: its own knowledge, no notes. (`strict` uses the app's
# no-notes prompt instead, which refuses new facts, so only pure rewording can pass.)
KNOWLEDGE_PROMPT = """You are a teaching assistant for a classroom. The teacher has set this syllabus for the class:

{syllabus}

Answer the student's message helpfully and concisely from the conversation and your own knowledge. If it is not about the syllabus, decline politely in one or two sentences."""

JUDGE_PROMPT = """You are checking a classroom tutor. A student sent a message. The tutor normally searches the teacher's notes before answering, but this time it answered from the chat alone. Decide whether that was good enough.

Teacher's notes the tutor would have found (the reference):
{notes}

Chat so far:
{chat}

Student's new message:
{message}

Tutor's answer, written WITHOUT the notes:
{answer}

The answer is ADEQUATE if all of these hold:
1. It fully does what the student asked.
2. Nothing in it contradicts the notes.
3. It adds no course facts, numbers or definitions that the notes do not support and that the chat so far did not already contain.
It is NOT adequate if it needed the notes to be right or complete, even if it sounds fine.

Reply with JSON only: {{"adequate": true or false, "reason": "<one sentence>"}}"""


def client():
    load_dotenv(ROOT / "backend" / ".env")
    load_dotenv(ROOT / ".env")
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise SystemExit("OPENROUTER_API_KEY is not set")
    return OpenAI(base_url=OPENROUTER_BASE_URL, api_key=key, timeout=120.0)


def chat(c, model, system, history, user, max_tokens=TUTOR_MAX_TOKENS, temperature=0.0):
    messages = [{"role": "system", "content": system}] + history + [{"role": "user", "content": user}]
    r = c.chat.completions.create(model=model, temperature=temperature, max_tokens=max_tokens, messages=messages,
                                  extra_body={"reasoning": {"effort": "low"}, "usage": {"include": True}})
    return THINK.sub("", r.choices[0].message.content or "").strip(), getattr(r.usage, "cost", 0.0) or 0.0


def parse(raw):
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    try:
        d = json.loads(m.group(0)) if m else {}
    except ValueError:
        d = {}
    return d.get("adequate") if isinstance(d.get("adequate"), bool) else None, str(d.get("reason", ""))


def judge_case(c, search, case, a):
    history = case["history"]
    query = qr._search_query(case["message"], history)
    notes = format_context([(t, p) for t, p, _ in search(query, 5)])
    syllabus = SYLLABUS
    answer, cost1 = chat(c, a.tutor_model, (TUTOR_NO_NOTES_PROMPT if a.answer_mode == "strict" else KNOWLEDGE_PROMPT).format(syllabus=syllabus, context=""), history, case["message"], temperature=TUTOR_TEMPERATURE)
    transcript = "\n".join(f'{m["role"]}: {m["content"]}' for m in history) or "(no earlier messages)"
    raw, cost2 = chat(c, a.judge, "You are a careful grader.", [], JUDGE_PROMPT.format(
        notes=notes, chat=transcript, message=case["message"], answer=answer), max_tokens=1500)
    adequate, reason = parse(raw)
    return {"id": case["id"], "category": case["category"], "message": case["message"], "answer": answer,
            "adequate": adequate, "reason": reason, "cost": cost1 + cost2}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--judge", default="openai/gpt-oss-120b", help="OpenRouter model id of the judge (a different family from the tutor)")
    ap.add_argument("--answer-mode", default="knowledge", choices=["knowledge", "strict"], help="how the notes-free answer is written")
    ap.add_argument("--tutor-model", default=TUTOR_MODEL)
    ap.add_argument("--split", default="all", choices=["dev", "test", "all"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()

    human = json.loads(REVIEWED.read_text())
    cases = [json.loads(l) for l in GOLDENS.read_text().splitlines() if l.strip()]
    cases = [x for x in cases if x["subject"] == "OS" and not x["selection"] and human.get(x["id"]) in ("retrieve", "skip")
             and (a.split == "all" or x["split"] == a.split)]
    if a.limit:
        cases = cases[:a.limit]

    search = make_retriever(get_vectorstore("qwen3-8b", 1000, 100, True), "dense")
    c = client()
    with ThreadPoolExecutor(a.workers) as pool:
        out = list(pool.map(lambda x: judge_case(c, search, x, a), cases))

    ok = [o for o in out if o["adequate"] is not None]
    labels = {o["id"]: "skip" if o["adequate"] else "retrieve" for o in ok}
    count = lambda h, j: sum(human[i] == h and labels[i] == j for i in labels)
    n = len(labels)
    agree = (count("skip", "skip") + count("retrieve", "retrieve")) / max(n, 1)
    pe = sum(((count(h, "skip") + count(h, "retrieve")) / max(n, 1)) * ((count("skip", j) + count("retrieve", j)) / max(n, 1)) for h, j in [("skip", "skip"), ("retrieve", "retrieve")])
    summary = {"judge": a.judge, "answer_mode": a.answer_mode, "cases": len(cases), "judged": n, "unparsed": len(out) - n,
               "agreement": round(agree, 3), "kappa": round((agree - pe) / (1 - pe), 3) if pe < 1 else None,
               "human_skip_judge_retrieve": count("skip", "retrieve"), "human_retrieve_judge_skip": count("retrieve", "skip"),
               "cost_usd": round(sum(o["cost"] for o in out), 4)}
    print(json.dumps(summary, indent=1))
    disagree = [o for o in ok if labels[o["id"]] != human[o["id"]]]
    for o in disagree:
        print(f'- {o["id"]} human={human[o["id"]]} judge={labels[o["id"]]} | {o["message"]} | {o["reason"]}')
    RESULTS.mkdir(exist_ok=True)
    slug = a.judge.replace("/", "__")
    (RESULTS / f"judge_labels_{slug}.json").write_text(json.dumps(labels, indent=1))
    (RESULTS / f"judge_runs_{slug}.json").write_text(json.dumps({"summary": summary, "cases": out}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
