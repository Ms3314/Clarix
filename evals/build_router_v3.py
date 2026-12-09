"""Build goldens/router_v3.jsonl: the router eval with three labels, skip / search / scoped.

  skip    answer from the chat
  search  hybrid search over all the class notes
  scoped  the message names a class document, so search only inside it (label also has `target`, the document)

Every case carries the class's `documents` (name + one-line summary): that list is part of what the decision model reads.
Old v2 cases keep their human labels (retrieve -> search); selection cases and unsure ones are dropped.
New scoped cases and hard negatives are synthetic and still need a human check. Run: python3 -m evals.build_router_v3
"""
import json
import random
from pathlib import Path

G = Path(__file__).resolve().parent / "goldens"
random.seed(31)

# name, how a student might describe it, summary, topics it covers
DOCS = {
 "DBMS": [
  ("DBMS unit 1", "the ER model file", "ER model, relational model, keys and schema basics", ["the ER model", "primary and foreign keys", "weak entities"]),
  ("DBMS unit 2", "the SQL notes", "SQL queries: joins, GROUP BY, subqueries, views", ["joins", "GROUP BY", "views"]),
  ("DBMS unit 3", "the normalization notes", "functional dependencies and normal forms 1NF to BCNF", ["2NF", "BCNF", "functional dependencies"]),
  ("DBMS unit 4", "the transactions file", "transactions, ACID, concurrency control, recovery", ["ACID", "two phase locking", "serializability"]),
  ("DBMS unit 5", "the indexing notes", "file organisation, B+ trees, hashing, query processing", ["B+ trees", "hash indexes", "clustered indexes"]),
  ("DBMS PYQ 2023", "last year's question paper", "previous year question paper 2023 with marks", ["normalization questions", "transaction questions"]),
 ],
 "CN": [
  ("CN unit 1", "the intro notes", "network models, OSI and TCP/IP layers, switching", ["the OSI model", "circuit vs packet switching"]),
  ("CN unit 2", "the data link notes", "data link layer: framing, error detection, MAC, CSMA/CD, Ethernet", ["CSMA/CD", "CRC", "Ethernet frames"]),
  ("CN unit 3", "the network layer notes", "IP addressing, subnetting, routing algorithms, ARP, NAT", ["subnetting", "distance vector routing", "NAT"]),
  ("CN unit 4", "the transport layer notes", "TCP and UDP, handshake, flow and congestion control", ["the TCP handshake", "congestion control", "UDP"]),
  ("CN unit 5", "the application layer notes", "DNS, HTTP, email, FTP and web protocols", ["DNS", "HTTP vs HTTPS", "SMTP"]),
  ("CN PYQ 2024", "the 2024 paper", "previous year question paper 2024", ["subnetting questions", "TCP questions"]),
 ],
 "Compiler Design": [
  ("CD unit 1", "the lexical analysis notes", "phases of a compiler, lexical analysis, regular expressions, DFA", ["longest match", "regex to NFA", "tokens"]),
  ("CD unit 2", "the parsing notes", "context free grammars, top-down LL(1) and bottom-up LR parsing", ["FIRST and FOLLOW sets", "LL(1)", "SLR parsing"]),
  ("CD unit 3", "the syntax directed translation file", "syntax directed definitions, attributes, annotated parse trees", ["synthesized attributes", "SDT schemes"]),
  ("CD unit 4", "the intermediate code notes", "three address code, symbol tables, runtime environments", ["three address code", "activation records"]),
  ("CD unit 5", "the optimization notes", "code optimization, basic blocks, register allocation, code generation", ["register allocation", "dead code elimination", "peephole optimization"]),
  ("CD PYQ 2025", "the 2025 question paper", "previous year question paper 2025", ["parsing questions", "optimization questions"]),
 ],
 "OS": [
  ("OSTEP Ch 7 Scheduling", "the scheduling intro chapter", "scheduling metrics, FIFO, SJF, round robin", ["round robin", "turnaround time"]),
  ("OSTEP Ch 8 MLFQ", "the MLFQ chapter", "multi-level feedback queue rules, priority boost", ["the MLFQ rules", "priority boost"]),
  ("OSTEP Ch 15 Address Translation", "the address translation chapter", "base and bounds, segmentation basics", ["base and bounds", "segmentation"]),
  ("OSTEP Ch 18 Paging", "the paging chapter", "page tables, page frames, address translation with paging", ["page tables", "page size"]),
  ("OSTEP Ch 19 TLBs", "the TLB chapter", "translation lookaside buffers, hit rate, context switches", ["TLB misses", "ASIDs"]),
  ("OSTEP Ch 28 Locks", "the locks chapter", "spin locks, test-and-set, compare-and-swap, futex", ["spin locks", "compare-and-swap"]),
  ("OSTEP Ch 30 Condition Variables", "the condition variables chapter", "wait and signal, producer consumer", ["producer consumer", "wait and signal"]),
  ("OSTEP Ch 42 Crash Consistency", "the journaling chapter", "fsck and journaling for crash consistency", ["journaling", "fsck"]),
 ],
}
ABSENT = {"DBMS": "DBMS unit 9", "CN": "CN unit 8", "Compiler Design": "CD unit 7", "OS": "OSTEP Ch 55 Virtual Machines"}
GENERIC_Q = {"DBMS": "what is a candidate key", "CN": "how does ARP work", "Compiler Design": "what is a basic block", "OS": "what is a zombie process"}


# A number or a file-like word that is really part of the topic, not a document reference.
NUMBER_NOT_A_FILE = {
    "DBMS": ["what is the second normal form", "explain phase 2 of two phase locking"],
    "CN": ["what happens in the third step of the TCP handshake", "what does layer 3 do"],
    "Compiler Design": ["what happens in phase 2 of a compiler", "explain pass 1 of a two pass assembler"],
    "OS": ["what is rule 2 of MLFQ", "what is the second chance page replacement algorithm"],
}


def doc_list(subject):
    return [{"name": n, "summary": s} for n, _, s, _ in DOCS[subject]]


def main():
    human = json.loads((G / "router_v2_reviewed.json").read_text())
    rows = []
    for line in (G / "router_v2.jsonl").read_text().splitlines():
        r = json.loads(line)
        label = human.get(r["id"])
        if r["selection"] or label not in ("retrieve", "skip"):
            continue
        rows.append({"category": r["category"], "history": r["history"], "message": r["message"], "subject": r["subject"],
                     "label": "skip" if label == "skip" else "search", "target": None, "source": r["source"], "human_reviewed": True})

    def add(subject, category, label, message, target=None, history=None):
        rows.append({"category": category, "history": history or [], "message": message, "subject": subject,
                     "label": label, "target": target, "source": "synthetic", "human_reviewed": False})

    for subject, docs in DOCS.items():
        for name, phrase, _, topics in docs:
            t = random.choice(topics)
            number = name.split()[-1] if " unit " in f" {name.lower()} " else None
            add(subject, "scoped_exact_name", "scoped", f"in {name}, what does it say about {t}?", name)
            add(subject, "scoped_exact_name", "scoped", f"summarize {name}", name)
            add(subject, "scoped_description", "scoped", f"from {phrase}, explain {random.choice(topics)}", name)
            if number:
                add(subject, "scoped_short_ref", "scoped", f"unit {number} notes: give me the main points", name)
        # a follow-up that moves to another file
        a, b = random.sample(docs, 2)
        hist = [{"role": "user", "content": f"What does {a[0]} cover?"}, {"role": "assistant", "content": f"{a[0]} covers {a[2]}."}]
        add(subject, "scoped_follow_up", "scoped", f"and what about {b[0]}?", b[0], hist)
        add(subject, "scoped_follow_up", "scoped", f"explain {random.choice(b[3])} using only that file's notes", b[0], hist + [{"role": "user", "content": f"tell me about {b[0]}"}, {"role": "assistant", "content": f"{b[0]} covers {b[2]}."}])
        # hard negatives: sound scoped, but are not
        q = GENERIC_Q[subject]
        add(subject, "hard_generic_notes", "search", f"according to the notes, {q}?")
        add(subject, "hard_generic_notes", "search", f"in the textbook, {q}")
        add(subject, "hard_missing_document", "search", f"in {ABSENT[subject]}, {q}")
        for m in NUMBER_NOT_A_FILE[subject]:
            add(subject, "hard_number_not_a_file", "search", m)
        add(subject, "hard_mentions_file_in_chat", "skip", "shorter please",
            history=[{"role": "user", "content": f"summarize {docs[0][0]}"}, {"role": "assistant", "content": f"{docs[0][0]} covers {docs[0][2]}."}])

    # keep v2 ids for old cases; new ones continue the numbering
    for i, r in enumerate(rows):
        r["id"] = f"t{i:03d}"
        r["documents"] = doc_list(r["subject"])
        r["split"] = random.choice(["dev", "test"])
    (G / "router_v3.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
    from collections import Counter
    print(len(rows), Counter(r["label"] for r in rows), Counter(r["split"] for r in rows))


if __name__ == "__main__":
    main()
