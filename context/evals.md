# Evals

Offline evaluation of the RAG tutor lives in `evals/` (how to run: `evals/README.md`; findings:
`evals/results/RESULTS.md`; golden set: `evals/goldens/README.md`). It reuses the production
extractor and chunker from `backend/rag_pipeline/indexing/` but indexes into a local Chroma under
`evals/.index/`, never Chroma Cloud.

## Plan and status (2026-10-27)

| Stage | Status |
|---|---|
| Golden set (OSTEP textbook) | Done: 150 frozen goldens, 75 dev / 75 test, plus 64 reserve |
| Retrieval eval, deterministic (Hit/Recall/Precision@k, MRR) | Done on dev; 7 one-factor experiments + combined |
| Retrieval eval, DeepEval judged (Contextual Recall/Precision/Relevancy) | Done on dev (judge gpt-6-luna, ~$0.37); declared final, held-out test split not run |
| Generator eval (faithfulness, answer relevance, correctness, refusal) | Dev done: judge frozen as `openai/gpt-oss-120b`, DeepSeek V4 Flash picked, prompt v3 on the `dev50` set scored correctness 0.868, faithfulness 0.973, relevancy 0.99, 6/6 unanswerable declined. Model, prompt and retrieval are in the app. Held-out test split not run. Write-up: `evals/results/GENERATOR_REPORT.md` (bake-off section still to write) |
| Full RAG triad | Dev done on 44 answerable dev50 answers (`evals/run_rag_triad.py`, judge `openai/gpt-oss-120b`): context relevance 0.653 over 42 (2 judge JSON failures), groundedness 0.973, answer relevance 0.99. Judge controls separate cleanly: gold evidence 1.0, mismatched chunk 0.033. Groundedness is lenient: faithfulness only penalizes contradictions. Test split not run |
| Quiz generation eval | Topics and no-judge checks built (`evals/run_quiz_eval.py`), tested offline; no real run yet. Judge layers planned, see below |
| Conversational metrics (multi-turn) and "when to retrieve vs not" | Deferred, to revisit after generator evals |
| Safety: toxicity, PII, prompt injection, guardrail adherence | Planned |
| Operational: latency, cost per question | Measured alongside each stage |

## Decisions

- **Test textbook**: OSTEP v0.91 (675 pages). Whole book indexed; goldens cover chapters 4, 7, 8, 15,
  18, 19, 22, 28, 30, 31, 40, 42 plus cross-chapter and unanswerable questions.
- **Relevance**: quote-level (chunk contains at least half of a gold evidence quote), not page-level.
- **Golden quality**: drafts by Sonnet agents, strict review by Opus (fixed 75, dropped 1), human tone
  review, then rewrites of 106 overly long casual questions.
- **Tutor behaviour to evaluate against** (product intent): conversational; answers only from the
  teacher's resources; may use clearly framed analogies (the faithfulness judge must allow those);
  strict guardrails (refuse off-topic, never invent material, resist being talked out of rules).

## Headline so far (dev split)

The app's earlier retrieval (500-char chunks, nomic or openai-small, top 5) finds the right passage
for about 55% of questions. openai-large + 1000-char chunks + header/footer stripping, which the app
then used, reaches 77% (judged recall 0.55 -> 0.71 against a 0.89 judge ceiling).
The app now embeds with `qwen/qwen3-embedding-8b` (OpenRouter), which reaches 88% on the same dev questions
(2026-12-07). The judged retrieval, generator and RAG triad scores were measured with openai-large and have
not been rerun.
See `evals/results/RESULTS.md`.

## Quiz generation eval (plan)

A quiz is judged on what a teacher would check, one layer at a time, cheapest first.

1. **Topics set (built).** `evals/goldens/quiz_topics_v1.jsonl`: 36 topics on the OSTEP index, 18 dev and 18
   test, each with 12 on-notes topics (one per golden chapter, 4 per difficulty) and 6 off-notes topics reused
   from the unanswerable goldens of that split. Each on-notes topic records its chapter.
2. **No-judge checks (built).** `evals/run_quiz_eval.py` runs the app's own pipeline. It reports yield, drops
   by validation rule (counted across retries), drops by the answer check, off-notes declines, whether chunks
   and quotes come from the right chapter, answer positions, and cost and time per quiz. The quizzes
   themselves are paid live calls: about Rs 2.2 per split by estimate. It is a dry run unless given `--run`.
3. **Answer check, measured.** The app's `check_answers` runs at creation and drops questions where a second
   model disagrees with the key. Measure how many it drops, and how many of those were good questions, by
   scoring `write_questions` output before the check. Run corrupted keys through it to see what it catches.
   Asking the questions without the quote flags ones too easy to need the notes.
4. **Judge, one verdict per question** (`openai/gpt-oss-120b` in batch): the quote supports the key; each
   distractor is wrong according to the notes; there is one best answer; the question is about the topic;
   the difficulty matches.
5. **Judge check first.** Score hand-corrupted controls before trusting layer 4: a swapped key, a correct
   distractor, an unrelated quote. The judge must catch them, as in `evals/validate_judge.py`.
6. **Human read.** A teacher-style read of a sample of about 20 questions, since quality of distractors and
   usefulness are the hardest to judge automatically.

Target questions: a wrong key is the worst failure, because it marks students down for correct answers.
Show exact generation and batch request counts before any paid step. Tune on dev; run test once.

## Code facts the evals depend on

- `generate_rag_response` does not return the chunks it retrieved; the generator eval needs an
  offline harness that calls retrieval and generation separately.
- Chunk metadata `source` is the filename; provenance is `page` + `resource_id`.
- Production retrieval is top-5 dense search with no reranker or score threshold.
- Prompt v3 lives in `backend/rag_service.py`; changing it there changes what `--prompt v3` evaluates.
