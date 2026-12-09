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

## Router eval

`goldens/router_v2.jsonl` has 266 labelled tutor messages (140 dev / 126 test; 190 `retrieve`, 76 `skip`), OS, DBMS, CN and Compiler Design, synthetic and still waiting for a human label check. `router_v1.jsonl` is the first 77. Categories
first_turn_course, follow_up_new_fact, follow_up_transform, small_talk, meta, selection, off_topic and tricky. Off-topic
messages are labelled `retrieve` on purpose: the tutor's scope rule declines them after the notes search.
`run_router.py` scores `backend/query_router.py`. The headline number is the wrong-skip rate (a message that needs the
notes answered without them), then skip recall (the saving). `--dry` runs the free rules only; `--model` compares decision
models; `--sweep` re-scores other thresholds from the stored probabilities.

```bash
python3 -m evals.run_router --split dev --dry
python3 -m evals.run_router --split dev --labels reviewed.json   # labels copied from the review page
python3 -m evals.run_router --split dev --sweep                      # Clef-flash (needs OPENROUTER_API_KEY)
python3 -m evals.run_router --split dev --model typesafe/jev-1.14 --sweep
```
