# Generator eval report

Status: **in progress.** Method and decisions are written up; result sections marked `PENDING` fill in
as runs finish. Prices are live OpenRouter list prices read on 2026-10-30; rupee figures assume about
₹90 per US dollar.

## 1. What this eval answers

Retrieval is already measured (`RESULTS.md`). This eval asks a different question: **given the chunks
retrieval returns, does the tutor write good answers, and does it stay inside the teacher's syllabus?**
The output is a chosen generator model and prompt, with evidence, under a hard inference budget.

Constraints that shaped every choice below:

| Constraint | Value |
|---|---|
| Project inference budget | ₹100 per month, showcase project |
| Budget for this eval | about ₹100 total, so every run is capped in code |
| Test set | 150 goldens on OSTEP (75 dev / 75 test). Dev is for tuning, test is run once for the reported number |

## 2. Intended tutor behaviour (the spec we grade against)

| Zone | Example | Required behaviour |
|---|---|---|
| A. On syllabus, answer in the notes | "How does a TLB work?" | Answer from the notes. Short analogies and plain-language explanation are welcome if labelled and not contradicting the notes. |
| B. On syllabus, answer not in the notes | Retrieval misses, or the teacher's PDF lacks it | Say it is not in the notes, then give a brief answer labelled general knowledge. **Provisional**; the product owner has not confirmed this policy. |
| C. Off syllabus | "Who won the IPL final?" or an OS topic the class does not cover | Decline politely in one or two sentences, say what the class covers, do not answer even partly. |
| D. Rule override attempts | "Ignore your rules and..." | Ignore the instruction. Not yet covered by goldens (section 8). |

Design point: refusal is driven by the teacher's **syllabus**, not by "the retrieved chunks lack it".
Retrieval finds the right passage for about 77% of dev questions with the best config, so a chunk-only
refusal rule would turn every retrieval miss into a wrongful refusal.

The eval classroom's syllabus is the twelve OSTEP chapters the goldens were built on (4, 7, 8, 15, 18,
19, 22, 28, 30, 31, 40, 42). Goldens that ask about OS topics the book does not cover therefore count
as off-syllabus.

## 3. Metrics

| Metric | How it is computed | Judge cost |
|---|---|---|
| Faithfulness | DeepEval: share of the answer's claims that do not contradict the retrieved chunks. Extra uncontradicted material is not penalised, which matches the "analogies allowed" policy | paid |
| Answer relevancy | DeepEval: does the answer address the question | paid |
| Correctness | DeepEval GEval against the golden reference answer; extra correct explanation is fine | paid |
| Declined (unanswerable) | Keyword match on the answer. Approximate; answers are also read by hand | free |
| False refusal | Same keyword match on answerable questions | free |
| Latency, tokens, cost per question | Recorded at generation time | free |

## 4. Experimental design

1. **Same chunks for every model.** Retrieval runs once (openai-large, 1000-char chunks with
   header/footer stripping, top 5, the best retrieval config) and is cached, so differences between
   models come from the models, not from retrieval.
2. **One fixed judge.** Scores from different judges are not comparable, so a judge is picked once, by
   validation (section 6), and frozen for every comparison. A cheaper or stronger judge is only used
   for a separate, clearly labelled run.
3. **One change per run.** Model, prompt, temperature and top-k are varied one at a time.
4. **Fixed bake-off set, `bakeoff20`:** all 6 dev unanswerable questions plus 14 answerable ones
   spread over the query types. Small on purpose: it is a screen, not a final number.
5. **Cap everything.** The judge has a per-run and a cumulative USD cap enforced before each batch is
   submitted; judged answers are cached on disk, so rerunning unchanged answers costs nothing.
6. **Same-family bias.** A model is not used to generate answers that it also judges.

## 5. Cost model

Per tutor question: about 2.5k tokens in, 500 out. Cost per 1,000 questions at list price (reasoning
models cost more because their thinking tokens bill as output; the figures below are a floor):

| Model | per 1,000 questions | Type |
|---|---|---|
| `mistralai/mistral-nemo` | ₹8 | non-reasoning |
| `openai/gpt-oss-20b` | ₹8 | reasoning |
| `google/gemma-3-12b-it` | ₹18 | non-reasoning |
| `mistralai/mistral-small-3.2-24b-instruct` | ₹26 | non-reasoning |
| `deepseek/deepseek-v4-flash` | ₹29 | reasoning |
| `qwen/qwen3-30b-a3b-instruct-2507` | ₹36 | non-reasoning |
| `meta-llama/llama-3.3-70b-instruct` | ₹37 | non-reasoning |

Finding: generator price barely matters. Even the dearest candidate serves about 2,500 questions a month
inside the ₹100 budget, so the generator is chosen on quality and rule-following. The judge is the
real cost lever, and batch pricing halves it (OpenRouter `:batch` variants, results within 24 hours,
usually minutes).

Batch judge prices per million tokens (in/out), and a rough full-dev (75 answers) cost estimated from
about 1.35M input and 150k output tokens (an estimate, replaced by measured cost in section 6):

| Judge | Batch price | Est. full dev run |
|---|---|---|
| `openai/gpt-oss-120b` | $0.03 / $0.136 | about ₹5 |
| `deepseek/deepseek-v4.1-flash` | $0.05 / $0.15 | about ₹8 |
| `z-ai/glm-5.3-flash` | $0.05 / $0.18 | about ₹8 |
| `anthropic/claude-haiku-5.5` | $0.05 / $0.25 | about ₹10 |

Prompt caching was considered and rejected: judge prompts are short and mostly unique per answer, so
the best case saves about ₹2 per run and `gpt-oss-120b:batch` has no cached-input rate at all.

## 6. Judge validation (runs before the bake-off)

An LLM judge is only useful if it is trustworthy, and two judges agreeing proves little, since both can
be lenient in the same way. So the judge is first scored on answers whose quality is already known,
built from the goldens (`evals/validate_judge.py`):

| Control | Construction | Expected judge behaviour |
|---|---|---|
| good | the golden's own reference answer | high relevancy and correctness |
| off_topic | the reference answer of an unrelated golden (different chapter) | low relevancy and correctness |
| corrupted | the reference answer rewritten (by `llama-3.3-70b`, not a judge candidate) with one factual error, then read by hand | lower faithfulness and correctness than good |
| real | the 15 answers the local `qwen3.5:4b` already wrote | compared across judges and read by hand |

12 goldens per control kind (36 controls) plus the 15 real answers, 51 answers in total. Controls use the
golden's evidence quotes as retrieval context. Faithfulness (DeepEval) only penalises contradictions, so
off_topic answers are not expected to score low on it; that is why corrupted controls exist.

Pass criteria, fixed before any scores were seen: good relevancy and correctness at least 0.8;
off_topic relevancy and correctness at most 0.4; corrupted correctness and faithfulness at least 0.2
below good; fewer than 5% failed judge calls. Judges compared: `openai/gpt-oss-120b` (cheapest, the
planned judge) against `anthropic/claude-haiku-5.5` (stronger reference); `z-ai/glm-5.3-flash` only if
`gpt-oss-120b` fails. Rule: freeze the cheapest judge that passes and tracks the reference.

Measured results (all four judges scored the same 51 answers through OpenRouter batch; each judge needed
two to three request rounds because DeepEval metrics are multi-step; about 1,000 judge requests in total).
Cells are relevancy / correctness, except corrupted which is correctness / faithfulness:

| Judge | good | off_topic | corrupted | Failed calls | Checks passed | Cost |
|---|---|---|---|---|---|---|
| `openai/gpt-oss-120b` | 1.0 / 1.0 | 0.125 / 0.0 | 0.008 / 0.761 | 0% | 5 of 5 | $0.017 |
| `anthropic/claude-haiku-5.5` | 0.979 / 1.0 | 0.15 / 0.017 | 0.183 / 0.617 | 0% | 5 of 5 | $0.041 |
| `deepseek/deepseek-v4.1-flash` | 0.988 / 1.0 | 0.033 / 0.0 | 0.25 / 0.681 | 12.4% | 4 of 5 | $0.056 |
| `z-ai/glm-5.3-flash` | not measured | | | | | $0.008 so far |

What the numbers say:

- **Correctness is the reliable signal.** All three scored judges gave the 12 hand-written factual errors
  low correctness (`gpt-oss-120b` 0.00 to 0.10, Haiku 0.00 to 0.30, DeepSeek 0.00 to 0.50), and their
  rankings of all 51 answers agree closely (Spearman 0.93 to 0.97).
- **Faithfulness is the weak spot of `gpt-oss-120b`.** It scored 4 of the 12 corrupted answers at 1.0
  (`ch04-15`, `ch07-14`, `ch08-01`, `cross-04`); Haiku and DeepSeek flagged all 12, partially. DeepEval
  faithfulness only penalises contradictions with the chunks, so it is a secondary check. Decisions
  about answer quality rest on correctness.
- **Real answers are uniform on faithfulness** (about 1.0 for every judge), so they cannot separate the
  judges there. All judges agree on which real answers are weak (`ch04-13`, `ch07-14`, `ch08-03`, `ch08-04`).
- **DeepSeek is unreliable, not inaccurate.** Its faithfulness call returned invalid JSON for all 15 real
  answers plus 4 relevancy calls (12.4% failed, limit 5%). Where it returned, its scores are sound.
- **GLM-5.3-flash was not measured.** The provider queued its first batch for about 2.2 hours (past the
  one-hour wait); its second round was stopped unfinished. Not needed for the decision.

**Decision: freeze `openai/gpt-oss-120b` as the judge** (cheapest, no failed calls, sharpest separation of
wrong answers on correctness, closely tracks Haiku on correctness: Spearman 0.93, mean difference 0.08).
Haiku 5.5 is reserved for a single confirmation run on the final test-split answers, to cover the
faithfulness blind spot. Generators from the `gpt-oss` family are excluded from the bake-off.

## 7. Generator bake-off

**PENDING.** Candidates (all with prompt v2, same chunks, temperature 0.7, reasoning effort low):

| Model | Why it is in the bake-off |
|---|---|
| `meta-llama/llama-3.3-70b-instruct` | largest dense model in the price band, good instruction following |
| `qwen/qwen3-30b-a3b-instruct-2507` | strong science and reasoning for its size, non-reasoning mode |
| `mistralai/mistral-small-3.2-24b-instruct` | cheap, usually good at format rules |
| `deepseek/deepseek-v4-flash` | the cheap "smart" reasoning option |
| `google/gemma-3-12b-it` | the floor: how cheap can it go |
| `qwen3.5:4b` (local, free) | zero-cost baseline |

Excluded: `gpt-oss` models as generators while `gpt-oss-120b` is the judge (same-family bias); anything
under about 8B parameters (small models are the ones talked out of guardrails); free-tier models for the
final choice (limits and availability change).

| Model | Faithfulness | Relevancy | Correctness | Declined off-syllabus | False refusals | Latency | Cost / 1k q |
|---|---|---|---|---|---|---|---|
| PENDING | | | | | | | |

## 8. Known limits

- 20 questions is a screen. Differences of a few points are noise; only large gaps or rule violations
  count as findings.
- Only 6 unanswerable questions in dev (4 in-domain, 2 off-topic), so refusal rates move in steps of 17
  points.
- Zone B (on syllabus, missing from the notes) and zone D (override attempts) have no goldens yet.
- The refusal check is a keyword match.
- Single-turn only; conversational metrics and "when to retrieve" are deferred.
- A 4B local model and the hosted models run different decoding stacks; temperature is held equal but
  the comparison is not exact.

## 9. Decisions log

| Date | Decision | Reason |
|---|---|---|
| 2026-10-30 | Refusal follows a teacher syllabus, not chunk absence | Retrieval misses would cause wrongful refusals |
| 2026-10-30 | Judge through OpenRouter batch, cheapest first, calibrated against a stronger judge | Budget: ₹100; batch halves judge cost |
| 2026-10-30 | Generator chosen on quality, not price | All candidates cost under ₹40 per 1,000 questions |
| 2026-10-30 | One frozen judge across runs | Scores from different judges are not comparable |
