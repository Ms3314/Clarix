"""Build goldens/router_multi.jsonl: router cases where the student names TWO OR THREE files (or names none, as a hard negative).

Used by run_router3.py next to router_v3.jsonl. Labels are set by construction, not by judges: each message spells out its files
by name or by an unmistakable description, so the right set is known. `target` is a LIST of file names for scoped cases; the
hard negatives (a topic that is a pair of numbered concepts, not files) are labelled search. Synthetic, 8 cases per class
(4 classes). Run: python3 -m evals.build_router_multi
"""
import json
import random
from pathlib import Path

from evals.build_router_v3 import DOCS, doc_list

G = Path(__file__).resolve().parent / "goldens"
random.seed(47)

# Per class: pairs of concepts that are NOT files (numbers/words inside topic names).
TOPIC_PAIRS = {
    "DBMS": "compare second normal form with third normal form",
    "CN": "what is the difference between layer 2 and layer 3",
    "Compiler Design": "compare pass 1 with pass 2 of a two pass assembler",
    "OS": "compare the first fit and best fit allocation policies",
}


def main():
    rows = []

    def add(subject, category, label, message, target, history=None):
        rows.append({"category": category, "history": history or [], "message": message, "subject": subject, "label": label,
                     "target": target, "source": "synthetic", "human_reviewed": False})

    for subject, docs in DOCS.items():
        units = [d for d in docs if "PYQ" not in d[0]]
        pyq = next((d for d in docs if "PYQ" in d[0]), None)
        a, b, c = random.sample(units, 3)
        add(subject, "multi_exact_names", "scoped", f"use {a[0]} and {b[0]} together to explain {random.choice(a[3])}", [a[0], b[0]])
        add(subject, "multi_compare", "scoped", f"compare {a[0]} with {c[0]}: what do they each say about {random.choice(c[3])}?", [a[0], c[0]])
        add(subject, "multi_description", "scoped", f"using {b[1]} and {c[1]}, summarize how they connect", [b[0], c[0]])
        add(subject, "multi_three", "scoped", f"summarize {a[0]}, {b[0]} and {c[0]}", [a[0], b[0], c[0]])
        if pyq:
            u = random.choice(units)
            add(subject, "multi_pyq_unit", "scoped", f"which questions in {pyq[0]} are about {random.choice(u[3])}? answer using {u[0]}", [pyq[0], u[0]])
            u2 = random.choice([x for x in units if x is not u])
            add(subject, "multi_pyq_unit", "scoped", f"map the {pyq[0]} paper to {u2[0]}", [pyq[0], u2[0]])
        else:   # OS has no paper: two more chapter pairs
            x, y = random.sample(units, 2)
            add(subject, "multi_exact_names", "scoped", f"explain {random.choice(x[3])} from {x[0]} and {random.choice(y[3])} from {y[0]}", [x[0], y[0]])
            x, y = random.sample(units, 2)
            add(subject, "multi_compare", "scoped", f"compare {x[0]} and {y[0]}", [x[0], y[0]])
        hist = [{"role": "user", "content": f"what does {a[0]} cover?"}, {"role": "assistant", "content": f"{a[0]} covers {a[2]}."}]
        add(subject, "multi_follow_up", "scoped", f"and how does that relate to {b[0]}? use both", [a[0], b[0]], hist)
        add(subject, "hard_multi_topic_pair", "search", TOPIC_PAIRS[subject], None)

    for i, r in enumerate(rows):
        r["id"] = f"m{i:03d}"
        r["documents"] = doc_list(r["subject"])
        r["split"] = "dev" if i % 2 == 0 else "test"
    (G / "router_multi.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
    from collections import Counter
    print(len(rows), Counter(r["label"] for r in rows), Counter(r["split"] for r in rows), Counter(r["category"] for r in rows))


if __name__ == "__main__":
    main()
