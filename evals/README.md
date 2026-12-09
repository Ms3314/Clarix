# Evals

Offline evaluation of the Clarix RAG tutor, using *Operating Systems: Three Easy Pieces* (OSTEP) as
the test textbook. Everything runs from the repo root and never touches Chroma Cloud or the app DB.

```
evals/
  corpus/              source text (git-ignored: ostep.pdf, pages.json, chapters/)
  goldens/             the test set; see goldens/README.md
    goldens_v1.jsonl   150 frozen goldens (75 dev / 75 test)
    reserve_v1.jsonl   64 held-back goldens for a later test
    quiz_topics_v1.jsonl  36 quiz topics (18 dev / 18 test), on-notes and off-notes
  results/             JSON per run + RESULTS.md (findings)
  .index/              local Chroma indexes (git-ignored, rebuildable)

  build_corpus.py      PDF -> pages.json + per-chapter text, using the production extractor
  validate_goldens.py  checks quotes, overlap, schema; also the shared normalize() used for matching
  freeze_goldens.py    picks the balanced 150 and the dev/test split (fixed seed)
  apply_review.py      applies AI-review fixes to drafts
  check_rewrites.py    applies/validates tone rewrites of questions
  retrieval_index.py   builds a local index (embedding, chunk size, overlap, --clean)
  run_retrieval.py     retrieval metrics: Hit/Recall/Precision@k, MRR (dense, bm25 or hybrid)
  run_quiz_eval.py     the app's quiz pipeline over the topics, with the checks that need no judge; dry run unless --run
```

## Setup

The textbook PDF goes at `evals/corpus/ostep.pdf` (free from ostep.org; not committed).
`qwen3-8b` (what the app uses) needs `OPENROUTER_API_KEY`, the `openai-*` embeddings need `OPENAI_API_KEY`
(`backend/.env` wins over the root `.env`); `nomic` needs Ollama running.

```bash
python3 -m evals.build_corpus                     # once: extract pages and chapters
python3 -m evals.validate_goldens evals/goldens/goldens_v1.jsonl
```

## Retrieval eval

```bash
# build an index (one per configuration; reruns are no-ops)
python3 -m evals.retrieval_index --embedding qwen3-8b --chunk-size 1000 --overlap 100 --clean

# score it on the dev split
python3 -m evals.run_retrieval --split dev --embedding qwen3-8b --chunk-size 1000 --overlap 100 --clean --retriever dense
```

Options: `--embedding qwen3-8b|openai-small|openai-large|nomic`, `--retriever dense|bm25|hybrid`,
`--split dev|test|all`. Tune on `dev` only; run `test` once for the reported number.

**Relevance rule:** a retrieved chunk is relevant to a golden's evidence quote when at least half of
the normalized quote appears contiguously in the chunk. Quote-level scores are strict (a useful code
listing that is not the quoted prose counts as a miss); `page_hit@5` is the lenient upper bound.

## Router eval (three routes, two steps)

The production router (`backend/query_router.py`) picks **skip** (answer from the chat), **search** (all notes) or **scoped**
(search inside one named file). `goldens/router_v3.jsonl` holds the labelled messages, each with a class file list (name +
one-line summary), chat history and a label/target; `build_router_v3.py` makes it from router_v2.

Labels come from two LLM judges instead of by hand: `judge_labels_v3.py` runs `openai/gpt-oss-120b` and
`nvidia/nemotron-3-super-120b-a12b` under a written rubric (one retry per failed call). Both agree -> that label; they differ
and one matches the proposed label -> the proposed label; otherwise `unsure` (left out of scoring). The rubric is where the
human decisions live (re-explain needs notes, reformat does not; an explicit "unit N notes", a file name or an unmistakable
description of one file is scoped, a number that belongs to the topic such as "second normal form" is not), so this measures
consistency with the rubric, not an independent truth: read ~20 disagreements before trusting it. It writes
`goldens/router_v3_judged.json` (git-ignored) and `results/judge_labels_v3_runs.json`, about 776 calls. Do not use the models under test as judges.

`goldens/router_multi.jsonl` (made by `build_router_multi.py`, 32 cases, 16 dev / 16 test) adds messages that name two or three files, plus hard negatives such as "compare second normal form with third normal form". Its labels are set by construction (each message spells out its files), not by judges; `target` is a list.

`run_router3.py` scores the two-step router: call 1 (`route`) for every case, call 2 (one yes/no question per file, one request) for the cases whose P(scoped) >= 0.3 (below any threshold swept). The state, questions, parsing and decision rules are imported from `backend/query_router.py`; only the HTTP call differs. Reported: route accuracy and confusion, the WRONG SKIP rate (needed notes, answered from chat; the headline), skip recall, scoped precision/recall, exact file-set accuracy, WRONG FILE KEPT (a file the student did not mean), MISSED FILE, the WRONG SCOPE rate and latency of each call. `--sweep` re-scores other thresholds from the stored probabilities (scope x per-file, and the skip threshold). Tune thresholds on `dev`; run `test` once for a reported number.

```bash
python3 -m evals.run_router3 --dry                                   # no calls: prints one state + questions
python3 -m evals.judge_labels_v3 --limit 10                          # 20 calls
python3 -m evals.judge_labels_v3                                     # all cases (~776 calls, a few cents)
python3 -m evals.run_router3 --split dev --model typesafe/jev-1.14 --labels evals/goldens/router_v3_judged.json --sweep
python3 -m evals.run_router3 --split test --model typesafe/jev-1.14 --labels evals/goldens/router_v3_judged.json   # once
```

Chosen thresholds (`ROUTER_SKIP_BELOW`, `ROUTER_SCOPE_P`, `ROUTER_DOC_P`) go in `backend/query_router.py`.

Dev result of the earlier ONE-call version (one choice question for the file), `typesafe/jev-1.14`, judged labels (2026-12-09; 169 cases, 0 call failures, latency p50 608 ms / p95 859 ms). The two-step version is **not measured yet**; its per-file threshold is a guess until then:

| skip needs P(skip) >= | wrong skips | skip recall | route accuracy |
| --- | --- | --- | --- |
| 0.98 | 0.0% | 0.70 | 0.84 |
| 0.90 | 0.0% | 0.79 | 0.864 |
| 0.85 | 1.6% (2 cases) | 0.86 | 0.87 |
| 0.75 | 1.6% | 0.93 | 0.888 |

Scoped (scope_p 0.4 / 0.6 / 0.8): recall 0.885 / 0.769 / 0.385, precision 0.70 / 0.71 / 0.77. `doc_p` 0.3 to 0.7 changed nothing. Chosen: skip 0.90, scope 0.6, doc 0.5.
Label noise to know about: all 8 "wrong scope" cases at 0.6 are messages like "in DBMS unit 1, what does it say about the ER model?" or "summarize DBMS unit 3" that the (fixed) rubric calls scoped; they were kept as `search` where one judge matched the old proposed label (`majority_with_proposed`). So scoped precision is understated and the labels still need a look at those cases. Weakest categories: scoped_short_ref (7 cases, 0.43, the label noise above), meta (4, 0.5), scoped_exact_name (17, 0.71). The test split has not been run.

### Query rewrite comparison

Does a rewritten query retrieve better? `make_followups.py` turns each answerable dev golden into two conversational cases
(a short follow-up that leans on a previous turn, and a messy typed-fast version, some Hinglish) keeping the gold evidence
(`goldens/followups_v1.jsonl`, one LLM call per golden). `run_rewrite_compare.py` searches the local qwen3-8b index with four
arms and scores them with the retrieval relevance rule: `oracle` (the original clear question, an upper bound), `A` (today:
message plus the previous question when short), `B` (rewrite only), `C` (A and B merged by reciprocal rank fusion, what
production does with `QUERY_REWRITE=on`). The router never sees the rewrite, so "two-step router" versus "two-step router +
rewrite" is A versus C. It reports the paired difference C - A with a bootstrap 95% interval and wins/losses/ties; call it an
improvement only when the interval is above zero.

```bash
python3 -m evals.make_followups --split dev --dry          # counts + the prompt, no calls
python3 -m evals.make_followups --split dev                # one call per golden (about 69)
python3 -m evals.run_rewrite_compare --split dev --dry     # counts, no calls
python3 -m evals.run_rewrite_compare --split dev           # rewrite calls + query embeddings, no router calls
```

### Older two-way eval

`goldens/router_v2.jsonl` has 266 labelled tutor messages (140 dev / 126 test; 190 `retrieve`, 76 `skip`) with categories
first_turn_course, follow_up_new_fact, follow_up_transform, small_talk, meta, selection, off_topic and tricky. Off-topic
messages are labelled `retrieve` on purpose: the tutor's scope rule declines them after the notes search.
`run_router.py` still scores it through the production router (a skip means P(skip) >= 0.85; the two-way score is
1 - P(skip)); `--dry` runs the free rules only. Prefer `run_router3.py` for decisions about the three routes.

```bash
python3 -m evals.run_router --split dev --dry
python3 -m evals.run_router --split dev --labels reviewed.json
```

