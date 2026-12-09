# Router and Learn layer: decisions, steps and ideas

A running log of how the tutor's "what should I look at before answering?" layer was designed, so a write-up or blog post can be
made from it later. Newest entries go at the bottom of each section. Numbers are copied from files in `evals/results/`
and from the commit history; anything marked **PENDING** has not been measured yet. For how the code works today read
[rag-pipeline.md](rag-pipeline.md); this file is the story and the reasons.

## 1. The problem in one paragraph

Every student message used to trigger a vector search over the whole classroom, then an LLM answer. That wastes a search on
"thanks" and "make it shorter", and it cannot do what students actually say: "summarize unit 3", "use the PYQ and unit 4 together".
A cheap triage step before retrieval can (1) skip the search when the chat is enough, (2) search everything when unsure,
(3) search only the files the student named. The risk is asymmetric: a wrong skip gives a confident answer that ignores the
teacher's notes; a wrong file hides the right notes; a wrong full search only costs time. So the default is always "search everything".

## 2. Timeline

| Date | Step | Commit |
| --- | --- | --- |
| 2026-12-09 | First router: free rules plus an LLM call; skip retrieval for follow-ups and small talk, retrieve on any doubt | `dfaa4a8` |
| 2026-12-09 | Swapped the LLM call for a **decision model** (OpenRouter Decisions API: scores typed questions, writes no text), starting with Clef-flash | `2de5821` |
| 2026-12-09 | Router eval v1 (77 hand-labelled messages), then v2 (266 messages over OS, DBMS, CN, Compiler Design) | `14531e4`, `eb2db80` |
| 2026-12-09 | All 266 labels reviewed by hand; decision prompt changed so "explain again" counts as needs-notes | `674834c`, `f858b9d` |
| 2026-12-09 | Outcome judge: tests the claim "the chat alone was enough" by comparing a no-notes answer with the notes | `1c53f29` |
| 2026-12-09 | Router eval v3: three labels (skip / search / scoped) with each class's file list and a one-line summary per file | `b88fb7e` |
| 2026-12-09 | The user does not trust hand labels, so labels come from two LLM judges under a written rubric | `1273db6`, `41f9fc6` |
| 2026-12-09 | Decision model chosen: **Jev**, pinned to `typesafe/jev-1.14`. Three routes built together | `b148da6` |
| 2026-12-09 | File summaries (nullable column, made at upload from the first 3 pages), scoped retrieval (dense + BM25 fused by RRF) | `624c3e1`, `139e521` |
| 2026-12-09 | Thresholds picked from the dev sweep on judge-made labels | `f5cb019` |
| 2026-12-09 | First two-step dev run (185 cases) found a parsing bug (Jev answers yes/no as `noul`, not `probability`) and that call 1 ignores multi-file messages; fixed the parser, reworded call 1 (not yet re-evaluated) | `02e0119` |
| 2026-12-09 | Redesign to **two steps**: call 1 picks the route, call 2 asks one yes/no per file, so up to three files can be chosen. Optional query rewriter (off by default) and its comparison eval | `ee64a4f` and the evals commit after it |

## 3. Decision log

| # | Decision | Options considered | Why | Status |
| --- | --- | --- | --- | --- |
| D1 | Use a **decision model** (scores options), not a chat LLM, to route | LLM call that writes JSON; fixed rules only | About 0.6 s and fractions of a cent, returns probabilities we can threshold, cannot ramble | Done |
| D2 | Default to **search everything** on any doubt, error, timeout or refusal | Trust the top option | A wrong skip or wrong file is silently worse; an extra search is cheap | Done |
| D3 | Pick **Jev** over Clef-flash | Clef-flash (first choice), other decision models | See section 5: Jev was far better on the same dev cases and also faster | Done |
| D4 | **Pin the exact model name** `typesafe/jev-1.14` | A floating "latest" alias | A new snapshot can move the probabilities and silently break the thresholds. Change it only on purpose, then re-test (the API reports a dated snapshot, `jev-1.14-20261014`, but the pinned string is the one we send) | Done |
| D5 | Build skip, search and scoped **together**, not in phases | Ship yes/no first, add scoped later | The user's call: one design, one eval | Done |
| D6 | Show Jev **file names plus a short summary**, never file contents | Send whole files; names only | Whole files are slow and costly; names alone fail for "Notes.pdf". Summary is at most 30 words, made once at upload from the first 3 pages, nullable (name alone as fallback) | Done |
| D7 | Labels from **two LLM judges** (gpt-oss-120b + nemotron-3-super), not hand labels | Hand labels; one judge | The user does not trust their own labels. Two model families reduce one judge's habits. Disagreements become "unsure" and are left out | Done, with caveats (section 5) |
| D8 | Skip only when **P(skip) >= 0.90** | 0.85, 0.75 | 0.90 gave 0 wrong skips on dev; 0.85 gave 2 | Done |
| D9 | **Two Jev steps**: call 1 route, call 2 one yes/no per file in a single request | One call with a "which single file" choice question | A choice question makes the probabilities share 100%, so two files cannot both be "yes"; and the file answer was wasted on about 90% of messages | Built. Call 2 measured (section 5): exact file set every time call 1 routed scoped |
| D10 | Keep up to **3 files**; none kept means search all | Always one file | "The PYQ and unit 4" needs two. Beyond 3 files, search all is safer | Built. Per-file threshold 0.5 kept: 0.3 kept a wrong file 5% of the time, 0.5 and 0.7 never |
| D11 | "Map every PYQ question to the notes" is a **separate task route** for a stronger model | Make Jev or one search do it | It needs a loop (split the paper, search per question, combine): planning, not triage | Idea, not built |
| D12 | **Query rewriting goes after the router**, never before | Rewrite first | Jev must read the student's own words ("make it shorter", "unit 3 notes"). Start it in parallel with Jev, drop it on skip | Built, off by default |
| D13 | Search with **both** the original and the rewritten query and merge (RRF) | Replace the query | A wrong rewrite cannot hide what the original finds | Built; first comparison INVALID (rewrites timed out), see section 5 |
| D15 | Call 1 must say "one or more files (at most three)", not "ONE file" | Leave the wording | The dev run scored 12 of 16 multi-file messages as plain search because call 1's question described a single file, so call 2 was never asked | Reworded, **PENDING** re-run |
| D16 | The rewrite model must be fast, or we only wait a short time for it | deepseek-v4-flash with reasoning (current default) | 92 of 138 rewrites missed the 3 s limit (successes had p50 2.1 s); Jev answers in about 0.6 s, so "no waiting time" in D12 only holds for a rewrite faster than Jev | Open: pick a faster model or no-reasoning mode, then re-run |
| D14 | Measure **answer quality with vs without scoping** later | Skip it | Router evals show Jev routes correctly, not that answers got better. Useful proof for the write-up | Deferred on purpose |

## 4. How it works now

```
Student message
  -> free rules (selection / first message -> search all; "thanks" -> skip)
  -> CALL 1  Jev, one choice question: skip / search / scoped        (about 0.6 s, 3 s limit)
       skip (P >= 0.90)  -> answer from chat
       search / unsure   -> search all notes
       scoped (P >= 0.6) -> CALL 2
  -> CALL 2  Jev, one yes/no question per class file, one request    (about the same time)
       keep files with P(yes) >= 0.5, at most 3;  none -> search all notes
  -> retrieval: all notes, or only the chosen files (dense + BM25, fused);
     whole-file requests ("summarize") get 12 spread-out chunks
  -> optional: rewritten query searched too, results merged
  -> tutor answers, with sources
Any error, timeout, refusal or unparseable answer at any step -> search all notes.
```

Shadow mode (`ROUTER_SHADOW=on`) logs what Jev would do but still searches everything. One log line per decision, no message text.

## 5. Evidence so far

### Jev against Clef-flash (dev, 175 cases, the first hand/proposed labels, early thresholds)

| | Clef-flash | Jev 1.14 |
| --- | --- | --- |
| Route accuracy | 0.657 | 0.903 |
| Skip recall (how much it saves) | 0.048 | 0.857 |
| Wrong skips | 0.0% | 1.5% |
| Scoped recall / precision | 0.486 / 0.895 | 0.857 / 0.882 |
| Latency p50 / p95 | 766 / 1399 ms | 562 / 721 ms |

Clef-flash was safe but almost never skipped, so it saved nothing; Jev saved most of the skippable searches and was faster.
(Files: `evals/results/router3_dev_cloudflare_clef-flash_20261209T210101.json`, `..._typesafe_jev-1.14_20261209T210128.json`.)

### The LLM-judged answer key (388 cases, 776 judge calls)

- The two judges gave the same answer on 82% of cases; agreement beyond luck (kappa) was 0.64.
- 282 cases both agreed; 85 settled by one judge matching the proposed label; 21 left out as unclear; 45 of 776 calls failed even after a retry.
- Caveat found later: all 8 "wrong scope" cases on dev were really scoped ("in DBMS unit 1, what does it say about ...", "summarize DBMS unit 3"). They kept the old `search` label because one judge matched it (the "majority with proposed" rule). So scoped precision is understated, and a human should read those.

### Jev on the judged key (dev, 169 cases, one call with a "which file" choice question)

| Skip needs P(skip) at least | Wrong skips | Skip recall | Route accuracy |
| --- | --- | --- | --- |
| 0.98 | 0.0% | 0.70 | 0.84 |
| 0.90 | 0.0% | 0.79 | 0.864 |
| 0.85 | 1.6% (2 cases) | 0.86 | 0.87 |
| 0.75 | 1.6% | 0.93 | 0.888 |

Scoped at 0.4 / 0.6 / 0.8: recall 0.885 / 0.769 / 0.385. Jev named the right file every time it chose one. Latency p50 608 ms, p95 859 ms, 0 failed calls.
Live smoke tests (a few single calls) confirmed the API response shape and that the summarizer needs about 400 reasoning tokens for 30 words.

### Two-step router on the judged key plus 16 multi-file cases (dev, 185 cases, 225 Jev requests)

Run after the first parser fix; call 1 reused, call 2 redone for the 40 cases Jev thought were scoped. Thresholds skip 0.90, scope 0.6, file 0.5.

- Route accuracy 0.80; **wrong skips 0.0%**; skip recall 0.81; 0 failed calls. Latency p50 559 ms (call 1), 585 ms (call 2).
- Call 2 is excellent: whenever call 1 sent a message to scoped, the chosen file set was **exactly right (100%)**, with no wrong file kept and no missed file at file threshold 0.5 or 0.7. At 0.3, 5% of cases kept an extra wrong file. A test message "use DBMS unit 3 and DBMS unit 1 together" got 0.99 for those two files and 0.02 to 0.03 for the other four.
- Call 1 is the weak link for multi-file messages: 12 of 16 multi-file cases were routed to search (scoped probability 0.06 to 0.46), because its question said "ONE specific file". Only the PYQ-plus-unit cases got through (3 of 3). Scoped recall overall 0.48 (it was 0.77 on single-file cases before the multi cases were added). Fix made (D15), not yet re-measured.
- Single-file cases: `scoped_exact_name` 12 of 17 routed scoped, `scoped_short_ref` weak again, mostly the label noise described above.
- Bug found on the way: Jev answers each yes/no as `"noul": 0.99`, the older models used `"probability"`. The first run therefore showed every scoped message as search. The parser now reads both.

### Query rewrite vs no rewrite (dev, 138 cases: 69 follow-ups + 69 messy) — INVALID, needs a re-run

- `deepseek/deepseek-v4-flash` rewrote only 46 of 138 messages within 3 s (successes had p50 2.1 s, p95 2.9 s). The other 92 fell back to the original query, so arms A, B and C are identical there. The tiny differences (C minus A recall@5 +0.007, interval -0.007 to +0.024, 134 ties) say nothing about rewriting quality.
- What the run does show: today's query (A) finds the evidence in the top 5 for 69.6% of cases (follow-ups only 58%), while the clear original question (the ceiling) finds it for 88.4%. So about 19 points of hit@5 are available to a good rewrite, and the test is worth re-running properly.
- Lesson for the design: the rewrite model is slow. A rewrite that takes 2 to 5 s cannot be hidden behind a 0.6 s router call, so the tutor would wait for it (D16).
- The follow-up and messy cases are LLM-written (gpt-oss-120b), not real student messages.

### Not measured yet (**PENDING**)

- Call 1 after the "one or more files" rewording, on the old and multi-file cases; then the test split, once.
- Rewrite comparison with a fast model, or with a long timeout to judge quality separately from speed.
- Answer quality with vs without scoping (D14).

## 6. Ideas and conversation log (the user's own proposals and what became of them)

- "My labels are not very reliable, an LLM as a judge is the best option" -> two-judge answer key (D7).
- "We understand Jev is way better than Clef-flash, no point re-running" and "Jev is a clear winner, let us use that itself" -> D3, D4.
- "Pin the exact version" (agreed) and "do all three together, not in phases" -> D4, D5.
- "Giving the entire file would be weird and unnecessary, pass names with a summary" -> D6.
- "The person might link two documents (get the PYQs from this doc and map them to the teacher's resources) ... Jev can only suggest the top files, the decision should go to a model" -> multi-file support (D10) and a later task route for a stronger model (D11).
- "Do two Jev nodes: one decides llm / retrieve / drill-down, and if drill-down, another gives yes/no for the files" -> D9. Clarified that the yes/no questions are several questions in one request, not one request per file. The user called this "the head of our Learn layer".
- "A query improver by a smaller model, before Jev?" -> placed after Jev and run in parallel (D12), with original + rewritten merged (D13). "Compare it on the side": two-step vs two-step + rewrite is the A vs C comparison.
- "Keep the with-vs-without-scoping answer test in memory for later" -> D14.

## 7. Open questions

- The per-file threshold 0.5 looks right on dev; whether 3 is the right maximum is untested (the cases name 2 or 3 files).
- Does the rewrite beat the baseline by more than noise? Only if the paired 95% interval for C minus A is above zero. (First attempt invalid, see section 5.)
- Summary quality for scanned PDFs (OCR) and for files with no text on the first 3 pages.
- Backfilling summaries on production data (not run; dry run prints count and estimated cost first).
- Latency: two Jev calls on a drill-down turn is about 1.2 s; is that acceptable beside the tutor's own answer time?
- Whether to add the stronger-model "task" route (D11) and how to cap its cost per request.

## 8. Blog angles

- "Triage before retrieval": the cost asymmetry (wrong skip vs wrong file vs extra search) and why the default is the safe side.
- A scoring model is not a chat model: probabilities you can threshold, and why "pick the highest" is the wrong rule.
- Evals without trusted labels: two judges, an explicit rubric, a kappa, and what the audit of disagreements found.
- Choose between 1 call with a "which file" choice and N yes/no questions in one call: why independent yes/no answers can name two files.
- Where a query rewriter goes (after the router, merged with the original) and how we decide if it helped.
