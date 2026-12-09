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
| 2026-12-10 | Test split run once, frozen settings: route accuracy 0.944, 0 wrong skips, 12 of 12 multi-file scoped | this commit |
| 2026-12-09 | Re-test: multi-file 16 of 16 after the wording fix; rewrite eval found the empty-answer bug (thinking tokens) and was re-run validly: no significant gain, rewrite stays off | this commit |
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
| D15 | Call 1 must say "one or more files (at most three)", not "ONE file" | Leave the wording | The dev run scored 12 of 16 multi-file messages as plain search because call 1's question described a single file, so call 2 was never asked | Done and re-measured: multi-file 16 of 16 correct, route accuracy 0.80 -> 0.876 |
| D16 | Rewrites run with **thinking turned off** and a 120-token cap | Thinking on, 600-token cap (first version) | On half the messages the model spent all 600 tokens thinking and returned nothing (finish reason "length"), which the first runs read as a slow model. With thinking off the same messages answer in about 1 s with 10 to 30 tokens. A rewrite is still slower than Jev (0.6 s), so on a message Jev routes quickly the student can wait up to about 1 s more (p95 1.9 s, hard limit 3 s) | Done |
| D17 | **Do not turn the rewrite on yet** | Turn it on | The valid dev comparison found no gain beyond noise (section 5) and it costs a call and up to 1 to 2 s; keep the code and switch off | Decided, revisit with real chat logs |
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

### Query rewrite vs no rewrite (dev, 138 cases: 69 follow-ups + 69 messy)

Two earlier attempts were INVALID and are kept here as a lesson. Run 3 (3 s limit) and run B (15 s limit) both lost 92 and 75 of 138 rewrites. The cause was not speed: the model's hidden thinking used the whole 600-token cap on about half the messages and returned an empty answer, so those cases silently fell back to the original query. The 15 s run still failed 75 times with failures taking about 4.7 s, which exposed it. Fix (D16): thinking off, 120-token cap. The eval now warns when over 20% of rewrites fail.

Valid run (`rewrite_compare_dev_20261209T235530.json`): 135 of 138 rewrites succeeded, p50 0.96 s, p95 1.9 s.

| Search query | Hit@5 | Recall@5 | MRR |
| --- | --- | --- | --- |
| Oracle: the original clear question (ceiling) | 0.884 | 0.699 | 0.672 |
| A: today (message + previous question when short) | 0.696 | 0.535 | 0.469 |
| B: rewrite only | 0.717 | 0.566 | 0.494 |
| C: A and B merged (what QUERY_REWRITE=on does) | 0.703 | 0.548 | 0.476 |

- C minus A (two-step vs two-step + rewrite): recall@5 +0.013, 95% interval -0.012 to +0.042; 7 wins, 3 losses, 128 ties. **Not significant.** Follow-ups +0.016, messy +0.009, both inside noise.
- B minus A: recall@5 +0.031, interval -0.022 to +0.087; 18 wins, 12 losses. A hint of a gain, not enough to call.
- Reading: the rewrite helps a little on messy typed text (hit@5 0.812 -> 0.841) and does nothing for follow-ups. Merging with the original (C) gave back some of B's small gain, the price of the safety net. The big gap to the oracle (0.70 vs 0.88) mostly cannot be rewritten away: a follow-up such as "and if there are three, what's the average?" has lost the numbers of the original question, so no rewrite can find them.
- 138 LLM-written cases on one textbook; the decision (D17) is to leave the rewrite off and re-test on real chat logs.

### Router re-test after the "one or more files" fix (run A, dev, 185 cases, 238 requests)

- Multi-file cases: **16 of 16 routed scoped with exactly the right files** (was 4 of 16).
- Route accuracy 0.876 (was 0.80); wrong skips still 0.0%; skip recall 0.81; scoped recall 0.88, scoped precision 0.79; file set exact 100% when scoped, no wrong file kept, no missed file. Latency p50 671 ms call 1, 675 ms call 2, p95 below 0.85 s.
- Wrong scope rate rose to 7% (10 of the 143 messages not labelled scoped). The 10 "search" messages sent to scoped are mostly label noise: "in DBMS unit 1, what does it say about the ER model?", "summarize DBMS unit 3", and six "unit N notes: give me the main points" in a class where unit N is a file. These are scoped by any reasonable reading; the judge labels (kept "search" by the majority-with-proposed rule) are wrong, so precision is understated. Fixing those labels is a cheap, free next step.
- Thresholds: skip 0.90, scope 0.6, file 0.5 stay. Scope 0.4 would raise recall to 0.95 at precision 0.77; not changed.

### Test split, run once with frozen settings (214 cases, 268 Jev requests, 0 failures; `router3_test_typesafe_jev-1.14_20261210T000833.json`)

Settings were not changed after seeing this: skip needs P >= 0.90, scope >= 0.6, file >= 0.5, max 3 files, the "one or more files" wording. The labels are the judge labels as they were (not corrected).

| | Dev (tuned on) | Test (held out) |
| --- | --- | --- |
| Route accuracy | 0.876 | **0.944** |
| Wrong skips (needed notes, answered from chat) | 0.0% | **0.0%** |
| Skip recall | 0.81 | 0.89 |
| Scoped recall / precision | 0.88 / 0.79 | 0.92 / 0.90 |
| Exact file set when scoped | 100% | 97.7% |
| Wrong file kept / missed file | 0% / 0% | 2.3% (1 case) / 0% |
| Multi-file cases (12) | 16 of 16 | **12 of 12 routed scoped, all 12 exact** |
| Latency p50 / p95, call 1 | 671 / 831 ms | 536 / 929 ms |
| Latency p50 / p95, call 2 | 675 / 760 ms | 522 / 573 ms |

All 13 mistakes, read one by one:
- 3 missed skips ("hello!", "use simpler words please", "what did you just say, in simpler terms"): Jev gave P(skip) 0.81 to 0.89, just under 0.90, so they searched. This is the safe direction, costing one search each.
- 5 "wrong scope": "in DBMS unit 2, what does it say about joins?", "in DBMS unit 4, what does it say about ACID?", three "unit N notes: give me the main points". These ask for a named file, so scoped is right and the label (search) is wrong. Same label noise as on dev. Corrected, test route accuracy is about 0.97.
- 4 messages that should have been scoped but searched: "and what about CN unit 4?" (P scoped 0.45), "from the intermediate code notes, explain three address code" (0.41), "from the MLFQ chapter, explain the MLFQ rules" (0.55), "what is a tlb and why do we need it?" (0.13; label arguable, it does not name a file). Safe direction again.
- 1 wrong extra file: "from the 2024 paper, explain subnetting questions" kept `CN PYQ 2024` and also `CN unit 3` (the subject is subnetting).
- Shape of the errors: nothing went the dangerous way. Every error either searched more than needed or went to a file the message named.

### Not measured yet (**PENDING**)

- The router against the real app: live Chroma, real database, real summaries (nothing has run there yet; see section 7).
- Fix the noisy labels (about 10 dev, 5 test) and recompute precision.
- Answer quality with vs without scoping (D14).
- Rewrite on real student messages, not generated ones.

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
- Does the rewrite beat the baseline by more than noise? On the valid dev run: no (D17). Needs real chat logs.
- Summary quality for scanned PDFs (OCR) and for files with no text on the first 3 pages.
- Test split is now done (once); do not tune on it again. A new version of the model or prompt needs a fresh held-out set.
- Backfilling summaries on production data (not run; dry run prints count and estimated cost first).
- Latency: two Jev calls on a drill-down turn is about 1.2 s; is that acceptable beside the tutor's own answer time?
- Whether to add the stronger-model "task" route (D11) and how to cap its cost per request.

## 8. Blog angles

- "Triage before retrieval": the cost asymmetry (wrong skip vs wrong file vs extra search) and why the default is the safe side.
- A scoring model is not a chat model: probabilities you can threshold, and why "pick the highest" is the wrong rule.
- Evals without trusted labels: two judges, an explicit rubric, a kappa, and what the audit of disagreements found.
- Choose between 1 call with a "which file" choice and N yes/no questions in one call: why independent yes/no answers can name two files.
- Where a query rewriter goes (after the router, merged with the original) and how we decide if it helped.
