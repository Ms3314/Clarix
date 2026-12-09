"""Label router_v3 with LLM judges instead of by hand.

Each judge reads the class file list, the chat and the new message, and returns the route the tutor should take first
(skip / search / scoped + the file) under a written rubric. Two judges from different families run on every case.
  - both judges agree            -> that label
  - they differ, one matches the proposed label -> the proposed label (majority of three)
  - otherwise                    -> "unsure": left out of scoring and listed for a human look
The rubric is where the human's decisions live (re-explain needs notes, reformat does not, a file reference must be explicit),
so this measures consistency with the rubric, not an independent truth: check ~20 disagreements by hand before trusting it.
Do NOT use the decision models under test (Clef, Jev) as judges.

  python3 -m evals.judge_labels_v3 --limit 10
  python3 -m evals.judge_labels_v3                         # judges: openai/gpt-oss-120b and nvidia/nemotron-3-super-120b-a12b
Writes goldens/router_v3_judged.json = {id: {label, target, status}}, usable as `run_router3 --labels`.
"""
import argparse
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI

ROOT = Path(__file__).resolve().parent.parent
G = Path(__file__).resolve().parent / "goldens"

RUBRIC = """You label messages sent to a classroom tutor. The tutor can search the teacher's uploaded files. Decide the ONE action it should take first.

Files in this class:
{files}

Chat so far:
{chat}

New message from the student:
{message}

Actions:
- skip: the chat is enough. Only thanks, greetings, chit-chat or questions about the tutor itself, or when the student only wants the previous answer made shorter, reformatted, translated, put in bullets or a table, or reworded more casually.
- search: search ALL class notes. Any course question, a request to re-explain a topic (explain again, simpler, slower, differently, step by step), a challenge such as "is that always true", a bare "why?", a new topic, anything off-topic, and any message that does not clearly point at one file.
- scoped: the message points at exactly ONE file from the list and wants that file used. That is scoped when the message gives an explicit unit/file number ("unit 3 notes", "chapter 2 pdf"), a file name, or an unmistakable description of one file ("the parsing notes"). Only a number or word that belongs to the TOPIC itself (for example "second normal form", "step 3 of the handshake", "layer 3") is NOT a file reference. A file that is not in the list is NOT scoped: use search. "The notes" or "the textbook" in general, with no single file identifiable, is search.
When unsure between skip and anything else, choose search. When unsure between scoped and search, choose search.

Reply with JSON only: {{"route": "skip" | "search" | "scoped", "file": "<exact file name or null>", "reason": "<one sentence>"}}"""


def ask(client, model, case):
    files = "\n".join(f'- {d["name"]}: {d["summary"]}' for d in case["documents"])
    chat = "\n".join(f'{m["role"]}: {m["content"][:400]}' for m in case["history"]) or "(no earlier messages)"
    r = client.chat.completions.create(
        model=model, temperature=0, max_tokens=1200,
        messages=[{"role": "user", "content": RUBRIC.format(files=files, chat=chat, message=case["message"])}],
        extra_body={"reasoning": {"effort": "low"}})
    raw = r.choices[0].message.content or ""
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    try:
        d = json.loads(m.group(0)) if m else {}
    except ValueError:
        d = {}
    route, file = d.get("route"), d.get("file")
    names = {x["name"] for x in case["documents"]}
    if route == "scoped" and file not in names:
        route, file = "search", None   # a file the class does not have cannot be a scope
    if route not in ("skip", "search", "scoped"):
        return {"route": None, "file": None, "reason": raw[:100]}
    return {"route": route, "file": file if route == "scoped" else None, "reason": str(d.get("reason", ""))}


def kappa(pairs):
    labels = sorted({x for p in pairs for x in p})
    n = len(pairs)
    po = sum(a == b for a, b in pairs) / n
    pe = sum((sum(a == l for a, _ in pairs) / n) * (sum(b == l for _, b in pairs) / n) for l in labels)
    return round((po - pe) / (1 - pe), 3) if pe < 1 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--judges", nargs=2, default=["openai/gpt-oss-120b", "nvidia/nemotron-3-super-120b-a12b"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    load_dotenv(ROOT / "backend" / ".env"); load_dotenv(ROOT / ".env")
    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.environ["OPENROUTER_API_KEY"], timeout=120.0)

    cases = [json.loads(l) for l in (G / "router_v3.jsonl").read_text().splitlines() if l.strip()]
    if a.limit:
        cases = cases[:a.limit]

    done = [0]

    def run(case):
        out = []
        for j in a.judges:
            for attempt in (1, 2):   # one retry: transient failures hit ~2% of calls before
                try:
                    res = ask(client, j, case)
                except Exception as e:
                    res = {"route": None, "file": None, "reason": str(e)[:100]}
                if res["route"]:
                    break
            out.append(res)
        done[0] += 1
        if done[0] % 20 == 0 or done[0] == len(cases):
            print(f"judged {done[0]}/{len(cases)} cases", flush=True)
        return out

    with ThreadPoolExecutor(a.workers) as pool:
        results = list(pool.map(run, cases))

    final, rows, disagree = {}, [], []
    for c, (j1, j2) in zip(cases, results):
        key = lambda j: (j["route"], j["file"])
        prop = (c["label"], c["target"])
        if j1["route"] and key(j1) == key(j2):
            lab, status = key(j1), "judges_agree"
        elif prop in (key(j1), key(j2)):
            lab, status = prop, "majority_with_proposed"
        else:
            lab, status = ("unsure", None), "needs_human"
        final[c["id"]] = {"label": lab[0], "target": lab[1], "status": status}
        rows.append({"id": c["id"], "message": c["message"], "proposed": prop, "j1": j1, "j2": j2, "final": final[c["id"]]})
        if lab != prop:
            disagree.append(rows[-1])

    ok = [r for r in rows if r["j1"]["route"] and r["j2"]["route"]]
    summary = {"cases": len(cases), "judges": a.judges,
               "judge_vs_judge_agreement": round(sum((r["j1"]["route"], r["j1"]["file"]) == (r["j2"]["route"], r["j2"]["file"]) for r in ok) / max(len(ok), 1), 3),
               "judge_vs_judge_route_kappa": kappa([(r["j1"]["route"], r["j2"]["route"]) for r in ok]) if ok else None,
               "final_matches_proposed": round(sum(not (r in disagree) for r in rows) / len(rows), 3),
               "status": {s: sum(f["status"] == s for f in final.values()) for s in ("judges_agree", "majority_with_proposed", "needs_human")},
               "judge_failures": len(cases) * 2 - sum(bool(r["j1"]["route"]) + bool(r["j2"]["route"]) for r in rows)}
    print(json.dumps(summary, indent=1))
    for r in disagree[:40]:
        print(f'- {r["id"]} proposed={r["proposed"]} final={r["final"]["label"]}/{r["final"]["target"]} | {r["message"]} | {r["j1"]["reason"]}')
    (G / "router_v3_judged.json").write_text(json.dumps(final, indent=1))
    (G.parent / "results").mkdir(exist_ok=True)
    (G.parent / "results" / "judge_labels_v3_runs.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
