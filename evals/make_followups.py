"""Make conversational retrieval cases from the goldens, to test query rewriting.

The goldens (goldens_v1.jsonl) are clean single questions, where a rewriter has nothing to fix. A real student writes short
follow-ups ("what about the second one?") and messy messages (typos, slang, Hinglish). For each golden that has evidence, one
LLM call writes both:
  followup  a previous question + a short answer (the chat so far) and a short follow-up message that leans on it
  messy     the same question typed fast: typos, abbreviations, slang, some Hinglish
Each record keeps the golden's evidence, so the same relevance rule scores the retrieved chunks. The gold evidence is the
ground truth; the generated wording is the thing under test. Needs OPENROUTER_API_KEY and costs one call per golden.

  python3 -m evals.make_followups --split dev --dry      # counts and one prompt, no calls
  python3 -m evals.make_followups --split dev            # about 75 calls
Writes goldens/followups_v1.jsonl (appending the split asked for, replacing earlier records of that split).
"""
import argparse
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
G = Path(__file__).resolve().parent / "goldens"
MODEL = "openai/gpt-oss-120b"

PROMPT = """A student is chatting with a tutor about an operating systems textbook. Below is a clear question and its correct answer.
Write two things as JSON:
1. "followup": a chat where the clear question comes second.
   - "previous_question": an earlier student question about the same chapter topic (a different, easier question).
   - "previous_answer": the tutor's reply to it, 2 short sentences.
   - "message": a SHORT follow-up (at most 12 words) that only makes sense with the chat before it, and whose answer is the answer below.
     It must lean on the chat ("it", "that", "the second one", "what about ...", "and why?") and must NOT repeat the question's main technical terms.
2. "messy": the clear question as a student who types fast would write it (at most 20 words): typos, abbreviations, lowercase, slang,
   or a mix of English and Hinglish. Keep the meaning.

Clear question: {question}
Correct answer: {answer}

Reply with JSON only: {{"followup": {{"previous_question": "...", "previous_answer": "...", "message": "..."}}, "messy": "..."}}"""


def make(client, g):
    r = client.chat.completions.create(model=MODEL, temperature=0.3, max_tokens=1500,
                                       messages=[{"role": "user", "content": PROMPT.format(question=g["input"], answer=g["expected_output"])}],
                                       extra_body={"reasoning": {"effort": "low"}})
    m = re.search(r"\{.*\}", r.choices[0].message.content or "", re.DOTALL)
    d = json.loads(m.group(0))
    fu, messy = d["followup"], d["messy"].strip()
    msg = fu["message"].strip()
    if not (msg and messy and fu["previous_question"].strip() and fu["previous_answer"].strip()) or len(msg.split()) > 14:
        raise ValueError("bad shape")
    base = {"golden_id": g["id"], "split": g["split"], "evidence": g["evidence"], "input": g["input"]}
    return [{**base, "id": g["id"] + "-fu", "kind": "followup", "message": msg,
             "history": [{"role": "user", "content": fu["previous_question"].strip()}, {"role": "assistant", "content": fu["previous_answer"].strip()}]},
            {**base, "id": g["id"] + "-mx", "kind": "messy", "message": messy, "history": []}]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="dev", choices=["dev", "test"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()
    goldens = [json.loads(l) for l in (G / "goldens_v1.jsonl").read_text().splitlines() if l.strip()]
    goldens = [g for g in goldens if g["split"] == a.split and g.get("evidence")]
    if a.limit:
        goldens = goldens[:a.limit]
    if a.dry:
        print(f"{len(goldens)} goldens in {a.split} -> {len(goldens)} LLM calls ({MODEL}), {2 * len(goldens)} cases")
        print(PROMPT.format(question=goldens[0]["input"], answer=goldens[0]["expected_output"]))
        return
    load_dotenv(ROOT / "backend" / ".env"); load_dotenv(ROOT / ".env")
    from openai import OpenAI
    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.environ["OPENROUTER_API_KEY"], timeout=120.0)

    def safe(g):
        for _ in range(2):
            try:
                return make(client, g)
            except Exception as e:
                err = type(e).__name__
        print(f"{g['id']}: failed ({err})")
        return []
    with ThreadPoolExecutor(a.workers) as pool:
        new = [r for rows in pool.map(safe, goldens) for r in rows]
    path = G / "followups_v1.jsonl"
    keep = [json.loads(l) for l in path.read_text().splitlines() if l.strip()] if path.exists() else []
    keep = [r for r in keep if r["split"] != a.split]
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in keep + new))
    print(f"wrote {len(new)} cases for {a.split} to {path}")


if __name__ == "__main__":
    main()
