# Handoff: where the work stands (2026-12-11)

Read this first when picking the project up in a new session. Branch: `feat/retrieval-router`, **nothing is pushed**, no PR is open. Commits are under Mohammed's own git identity (never Claude as author). Newest first:

| Commit | What |
| --- | --- |
| `d640e4e` | Vector store moved from Chroma Cloud to pgvector |
| `4d8b4ec` | DB connection released while a resource is indexed |
| `7538497` | Upload pop-up that stages files; uploads run 3 at a time |
| `5c58c93` | Syllabus file upload; teacher delete always visible and asks first |
| `9e82110` | Vision PYQ chunker with OCR + regex fallback |
| `ee64a4f` and earlier | Two-step Jev router, scoped search, summaries, evals (see [router-journey.md](router-journey.md)) |

## 1. Chroma Cloud shutdown and pgvector (DO THIS FIRST)

Chroma Cloud stopped accepting writes on 2026-12-07 and stops serving reads on **2026-12-22**. Every upload failed with "Chroma Cloud is read-only". Chosen fix: Supabase Postgres + pgvector. Details are in [rag-pipeline.md](rag-pipeline.md) (vector store section) and [data-model.md](data-model.md).
- Table `chunk_embeddings` (`halfvec(4096)`, no index, exact cosine per classroom) is created by the startup migration in `backend/main.py` (needs the `vector` extension; already installed in Supabase project `bzwugaotcapflendrdhp`).
- Store: `rag_service._CollectionStore(classroom_id)`; the old Chroma code and `chromadb-client` are gone from the backend. `evals/` still uses a local Chroma under `evals/.index/` (unaffected).
- **To finish:** restart the backend, `python3 -m backend.reindex_resources` (dry run), then `--run` per class (re-embeds every PDF; old Chroma data is not copied; PYQs now use the vision chunker, about $0.0002 per paper), then upload one PDF and ask the tutor.
- **Untested:** the real table creation, a real upload, reindex, retrieval quality after the move, and `tests/test_vector_store.py` under real pytest (9/9 passed in a stub runner only). The full test suite has not run since the rewrite.

## 2. Vision PYQ chunker

`backend/rag_pipeline/indexing/vlm_qp_chunker.py`, called first by `index_resource` for `pyq` resources; any failure falls back to OCR + regex. PyMuPDF renders pages at 130 dpi (no poppler/Tesseract), one page per call to `deepseek/deepseek-v4.1-flash-1017` on OpenRouter (provider `ambient`), JSON out, then `stitch()` joins a headerless page to the previous paper and a question split across pages. Env: `PYQ_VLM`, `PYQ_VLM_MODEL`, `PYQ_VLM_PROVIDER`.
- Eval (25 scanned pages, 3 PDFs, about 19 papers in `evals/pyqs/`, scratch in `evals/pyq_chunker_trial/`, git-ignored): regex got question numbers, marks and per-paper headers wrong; DeepSeek and GLM 5.3 Flash (wafer) both found 174 questions. Claude judged disagreements against page images: DeepSeek right 7 times, GLM once. Cost about $0.0002 per paper (GLM $0.0042 / DeepSeek $0.0041 for all 25 pages). Known weakness: diagram/graph descriptions are approximate.
- Old PYQs need re-indexing to benefit. Tests: `tests/test_vlm_qp_chunker.py` (9/9 in Mohammed's venv).

## 3. Syllabus upload, teacher delete, upload pop-up

- Syllabus: `backend/syllabus_extract.py` + `POST /classrooms/syllabus/extract` (teacher only). Text PDFs via PyMuPDF, scans/images via the vision model; limits 10 MB (`MAX_SYLLABUS_MB`), 8 pages, 8000 chars. UI: `SyllabusUpload.jsx` in CreateClassroom and ClassroomSettings. `tests/test_syllabus_extract.py`: 2 PDF tests need PyMuPDF (not confirmed in his venv).
- Delete: button always visible in `ResourceBrowser`, `ConfirmDialog` in `ClassroomDetail`.
- Upload pop-up: `UploadDialog.jsx` stages PDFs (add repeatedly, set type, remove, "Upload N files"). `uploadStore.js` pumps up to `MAX_PARALLEL = 3` uploads; the banner shows "N/total done". Frontend was only linted, **not run in a browser** (the Vite build can't run in the Claude VM).

## 4. Database connection fix

`QueuePool limit of size 5 overflow 10` came from the upload endpoint holding a session open during slow indexing. `resources._create_and_index` now closes the session before indexing (re-fetching afterwards) and runs in `run_in_threadpool`. Three concurrent uploads were kept on purpose; a real background queue (never blocking the user) is a possible later step.

## 5. Token-based limits (ON HOLD)

Mohammed wants limits counted in tokens, not messages. Plan: count tutor tokens (prompt + completion) and quiz tokens (writer + checker) from real usage (needs `stream_options` usage capture in `stream_rag_response`), soft caps (an answer in flight is never cut off), keep the per-class upload count cap, change `limits.py`, the chat stream, the quiz flow, `GET /usage` and `frontend/src/components/usage/*` to show percent left. **Budget decision card is unanswered**; recommended: tutor 150k and quiz 100k tokens per day, demo accounts 50k / 20k.

## 6. Router work (unchanged, see [router-journey.md](router-journey.md))

Two-step Jev 1.14 router built and evaluated (test split: route accuracy 0.944, 0 wrong skips, multi-file 12/12). Query rewrite gave no gain and stays off. Not done: summary backfill dry run (`backfill_summaries.py` never run on real data), shadow-mode rollout, a check against the real database. Parked by Mohammed (do not build unprompted): Quick/Standard/Deep modes, PYQ-to-notes mapping, compaction, memory architecture, sufficiency check. Later: answer-quality eval with vs without file scoping.

## 7. Collection design (for the `/projects/clarix` portfolio page)

There is **one collection per class** (`classroom_v3_<invite_code>` in Chroma; now one `classroom_id` partition of `chunk_embeddings`), not separate ones for notes and PYQs. Notes and PYQs share it and are told apart by `chunk_type`. The page write-up outline was offered but not approved.

## Open TODOs, in order

1. Run the pgvector steps in section 1, then fix whatever breaks.
2. Run `pytest tests` in the venv and try the new UI flows in a browser.
3. Say "push" to push the branch and open a draft PR (idea: put the chunker on its own branch).
4. Answer the token budget card, then build section 5.
5. Re-index old PYQs; summary backfill; router shadow mode.
6. Portfolio write-up; the open items in [status-and-gotchas.md](status-and-gotchas.md).

## Working notes

- OpenRouter is blocked from the Claude cloud container; paid runs happen on Mohammed's Mac and need his explicit yes.
- The Claude VM cannot delete files in the repo, so git leaves `*.lock` files in `.git/`; rename them with `mv` to `.git/stale-*`.
- Only demo-student chats may be read on the Clarix Supabase project.
- Do not claim authorship of the quiz generator (Maaz wrote the quiz CRUD).
