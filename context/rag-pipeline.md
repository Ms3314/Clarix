# RAG Pipeline

Offline evaluation of this pipeline lives in `evals/` and is documented in [evals.md](evals.md).

There are **two code paths in the repo**. Only path A is used by the web app; path B (the LangGraph library) is now **unused by any entrypoint** (its only caller, `backend/streamlit_app.py`, was removed).

## A. Production path - `backend/rag_service.py`

### Indexing: `index_resource(file_path, classroom_id, resource_id, resource_type)`

1. `detector.is_handwritten(path)` - renders the first pages (`min(3, 5)`) with pdf2image, runs Tesseract `image_to_data`, averages positive word confidences;
   `score = (100 - avg_conf)/100`, handwritten if `> 0.3`. Falls back to 0.5 (-> handwritten) on conversion failure or when no word has confidence.
2. `extractors.extract_text(path, is_handwritten)` - PyMuPDF `page.get_text()` for text PDFs; Tesseract `image_to_string` per page (whole document rendered) for handwritten;
   each falls back to the other if it yields no pages. Output: `[{page, text, source, type: 'text'|'ocr'}]`.
3. Chunking by `resource_type`:
   - `pyq` -> first `vlm_qp_chunker.vlm_chunk_question_paper` (see "PYQ vision chunker" below), which skips OCR entirely; when it is off or fails, the OCR + regex path: `qp_chunker.smart_chunk_question_paper` (one `Document` per *question*). Regex pass: question starts like `Q1.` / `1)` / `1 `, `Section A` / `Part B` headers, marks like `(5 marks)` / `[5M]`.
     There is no LLM fallback: text the regexes can't split stays in few chunks, possibly one large chunk, which searches poorly.
     Metadata: header-derived `subject, year, exam_type` (year = first `20xx` in the first 500 chars; subject = first plain-letter line among the first 6; either can be `None`),
     `chunk_type='question'`, `question_number, marks, answer_type` ('short' if marks <= 5, else 'long'; with no marks: section A -> short, other sections -> long; else 'unknown'), `section`, plus `classroom_id, resource_id, source`.
   - `notes` / `other` -> `text_clean.strip_headers_footers`, then `chunker.create_langchain_documents` (1000-char windows, 100 overlap; the window is cut after the last occurrence of the first separator type present in `\n\n`, `\n`, `. `, `? `, `! `, `, `).
     Metadata: `page, chunk_index, source, type`, then `classroom_id, resource_id, source, chunk_type` (`'note'` for notes, the resource type otherwise).
     Quirk (verified): the search takes the first separator *type* found anywhere in the window, even in its first 50 characters, which can yield a tiny chunk and moves the next window start backwards (e.g. `"Intro\n\n" + long text` gives a 5-char first chunk and an empty one that is filtered out).
   These settings match the retrieval eval's pick. `source` metadata is the upload's filename (`source_name`).
4. `vectorstore.add_documents` in batches of 256 - ids are random, so re-indexing the same file without deleting first creates duplicates.
5. The upload router sets `Resource.indexed/indexed_at`. `index_resource` returns `False` (never raises) on any failure, so a failed index just leaves `indexed = false`; there is no retry/re-index endpoint. `python3 -m backend.reindex_resources [--classroom ID] [--run]` re-indexes from the stored file URLs, deleting each resource's vectors first. Without `--run` it only prints an embedding cost estimate.

`index_resource_from_url`, `index_question_paper`, `index_question_paper_from_url`, `find_related_notes`, `find_similar_questions` exist in `rag_service.py` but **no router calls them**.

### Vector store

Vectors live in the **`chunk_embeddings`** table of the app database (Postgres + pgvector; created at startup by `backend/main.py`, which also runs `CREATE EXTENSION vector`). Chroma Cloud, used before, stopped accepting writes on 2026-12-07 and stops serving reads on 2026-12-22.
One row per chunk: `seq` (insert order), `classroom_id` and `resource_id` (both foreign keys with `ON DELETE CASCADE`, so deleting a file or class removes its vectors), `content`, filter columns `chunk_type`, `answer_type`, `year`, the full metadata as `meta` (jsonb) and `embedding halfvec(4096)`. Row-level security is on, so only the backend (database owner) reads it. There is no vector index: a query filters to one classroom by `classroom_id` and ranks that class's chunks exactly by cosine distance (`<=>`), which is fast at thousands of chunks per class and avoids pgvector's 4,000-dimension index limit. If a class grows to hundreds of thousands of chunks, add an HNSW index on a reduced dimension.
`get_vectorstore(classroom_id)` -> `rag_service._CollectionStore`: `add_documents` (embeds, inserts 64 rows at a time), `search_embedded` / `similarity_search` (optional filter on `resource_id`, `chunk_type`, `answer_type`, `year`; `{"$ne": x}` supported), `file_chunks` (the first 3,000 chunks of a file in index order, for the keyword side of scoped search) and `delete_resource`. Every operation opens its own short database session, so no connection is held while a model runs.
Embeddings: `qwen/qwen3-embedding-8b` on OpenRouter (`OPENROUTER_API_KEY`, 4096 dimensions), routed to the lowest-latency provider; queries are prefixed with `QUERY_INSTRUCTION`, documents are not. The earlier Chroma data is not migrated: run `python3 -m backend.reindex_resources --run` to rebuild every class from the stored PDFs.
Deleting a resource removes its vectors (`delete_resource_from_vectorstore`, plus the cascade).

### Querying / answering

`query_resources(query, classroom_id, k=5, chunk_type?, answer_type?, year?)` -> `similarity_search` with an optional metadata `filter` (returns `[]` on any error, including Chroma or OpenRouter being down).
`generate_rag_response(query, classroom_id, conversation_history)`:
no hits -> canned "No relevant information found..." message; otherwise `format_context` (source, page, OCR flag, text for each hit) and the classroom's syllabus fill `TUTOR_SYSTEM_PROMPT` (prompt v4: v3's scope rules rewritten as a friendly teacher persona that speaks to the student, never restates the question or mentions "the notes"/"Document N", and teaches a wrong premise naturally; `evals/generate_answers.py` imports it; the v3 dev scores were **not** re-measured on v4), prior chat turns are appended,
and `deepseek/deepseek-v4-flash` answers through OpenRouter (`OPENROUTER_API_KEY`, override with `TUTOR_MODEL`; temperature 0.7, low reasoning, 6000 max tokens, up to 3 attempts on a blank answer). On LLM error or repeated blanks it returns a short "unavailable" message.
A classroom with no syllabus uses its name, subject and description as the syllabus; that fallback was not evaluated. The prompt declines specific named methods that are missing from the notes, by decision.
The prompt does **not** ask for citations. `<think>` blocks are stripped. No similarity threshold, reranker or query rewriting. `stream_rag_response` yields the answer as it arrives (`<think>` blocks held back) and then the sources; `generate_rag_response` collects it for callers that do not stream. If the model fails partway, the part already sent is kept with a "cut off" note. Retrieval uses only the latest message, and the full chat history is resent every turn, so long chats cost more. The evals cover single turns only.
`generate_conversation_title(query)` -> the first 50 chars of the query.

For citation work, `resource_id` + `page` are the reliable provenance fields (`page` is absent on `pyq` question chunks); `source` is the filename.

### PYQ vision chunker (`rag_pipeline/indexing/vlm_qp_chunker.py`)

Past papers are scans, so OCR + regex garbled question numbers, gave every paper in a multi-paper PDF the first paper's year/subject, and read section totals like `(10 x 2 = 20 Marks)` as one question's marks. `index_resource` now sends each page of a `pyq` PDF as an image (PyMuPDF render, 130 dpi; no poppler or Tesseract needed) to `PYQ_VLM_MODEL` (default `deepseek/deepseek-v4.1-flash-1017`, provider preference `PYQ_VLM_PROVIDER=ambient`, other providers allowed as fallback; OpenRouter only uses providers that accept images). One call per page, JSON reply with each paper's subject, year, exam type and its questions (number, section, marks, text).
Stitching (`stitch`): a page with no header continues the previous paper (inherits subject, year, exam type); a first question with the same number as the previous page's last question is joined to it; a question without marks takes the previous question's marks in the same paper. `exam_type` is normalised to snake_case (`main_and_backlog`). Chunks have the same metadata keys as the regex chunker.
Fallback: `PYQ_VLM=off`, no `OPENROUTER_API_KEY`, any failed or non-JSON page, or no questions found -> returns `None` and the OCR + regex path runs for the whole file (never a paper with a missing page). Because it needs no OCR, it also indexes scanned PYQs on Vercel, where `OCR_ENABLED` is off.
Measured 2026-12-11 on 25 scanned pages (3 PDFs, 19 papers): 173 questions, every paper with its own year/subject/exam type, no missing marks after stitching; 25 calls cost $0.0041 (about $0.0002 per paper). Regex gave 132 chunks with wrong numbers and headers. Spot checks against the page images: DeepSeek was right on 7 disagreements with GLM 5.3 Flash and wrong on 1 (a graph node count). Graph and figure descriptions are approximate. Not measured: end to end through Chroma and retrieval, and quiz hints on the new chunks.

## B. Library path - `backend/rag_pipeline/indexing/` (LangGraph) - UNUSED

Files: `graph.py`, `pipeline.py`, `nodes.py`, `state.py`, `chroma_client.py`. No entrypoint calls them any more.
`pipeline.py` compiles a LangGraph `StateGraph(PipelineState)`: `detect -> extract -> chunk -> index -> END` (`graph.py` builds an identical second copy). `index_pdf(path)` runs it; `search_similar(query)` does a Chroma similarity search.
It indexes into a single global collection **`clarix_docs`** (hard-coded; the `collection_name` argument is ignored by the nodes) with ids `{pdf_stem}_chunk_{i}` (idempotent), only handles notes-style chunking (no PYQ), and uses
`HuggingFaceEmbeddings("all-MiniLM-L6-v2")` from `chroma_client.py` - a *different* embedding model from path A. `langchain-huggingface` is **not in requirements.txt** and is not installed in the local venv, so `chroma_client.py` would fail on import.

What *is* still used from this package: `detector.py`, `extractors.py`, `chunker.py`, `text_clean.py`, `qp_chunker.py` (imported by `rag_service.py`), and `extractors.py` / `chunker.py` / `text_clean.py` are also imported by `evals/`.
The package `__init__.py` files import lazily, so the app does not load the graph, and `langgraph` is not in the app requirements.
Older docs described this graph as the integrated pipeline; in reality `rag_service.py` re-implements the four steps inline.

## System dependencies

Tesseract OCR binary and poppler (for `pdf2image`) must be installed on the host unless `OCR_ENABLED=false` (then handwriting detection is skipped, text PDFs use PyMuPDF only, and scanned PDFs yield no text); Chroma Cloud credentials and `OPENROUTER_API_KEY` in `backend/.env` or the root `.env`.
The app needs no local model server. `langchain-ollama` is only in `evals/requirements.txt`, for eval baselines.
Quiz generation uses the same retrieval and model as the tutor, with its own prompt (see [backend.md](backend.md)).
The earlier Groq + HuggingFace-MiniLM implementation (last seen at commit `51f9eda`) is gone from the code, although `groq` is still installed in the local venv.
Collections are tied to their embedding model (different vector dimensions): after switching, change the collection prefix and run `backend.reindex_resources`.

## Retrieval router (`backend/query_router.py`)

Each tutor turn first goes through `route_query`, which picks one of three routes:

- **skip**: answer from the chat only (`TUTOR_NO_NOTES_PROMPT`): thanks, chit-chat, or only reformatting/shortening the last answer.
- **search**: search all the class notes (the default and the safe fallback).
- **scoped**: the student names one to three files ("summarize unit 3", "the PYQ and unit 4"): search only inside those files (see Scoped retrieval below).

Decision order:

1. Free rules: `RAG_ROUTER=off` or a PDF selection -> search (the selection is searched with the question, as before); a first message -> search; pure small talk ("thanks") -> skip.
2. **Call 1**, a decision model (OpenRouter Decisions API, `POST /api/alpha/decisions`), model **pinned** to `typesafe/jev-1.14` (`ROUTER_MODEL`; do not use a floating alias, a new snapshot can move the probabilities the thresholds were tuned on). One `choice` question, `route` (skip/search/scoped). The state is the last 4 chat turns (400 chars each), the class file list with one summary line per file (`resources.summary`, file name alone when it has none; at most 40 files, 200 chars per summary) and the new message. 3 s timeout, no retry.
3. Thresholds on call 1's probabilities (env-overridable): **skip** needs P(skip) >= 1 - `ROUTER_SKIP_BELOW` (0.10, so 0.90) and to be the top route; **scoped** needs P(scoped) >= `ROUTER_SCOPE_P` (0.6) to go on to call 2.
4. **Call 2** (only then): one yes/no (`noul`) question per class file, all in ONE request ("does the NEW message ask for this file to be used?"), same state, same pinned model, same 3 s limit. Every file whose P(yes) >= `ROUTER_FILE_P` (0.5, provisional) is kept, best first, at most `ROUTER_SCOPE_MAX_FILES` (3). Independent yes/no answers (not one choice sharing 100%) are what lets two files both be chosen. No file kept means search all notes.
5. Everything else is search: any error, timeout, refusal or unparseable answer at either call, a probability under its threshold, a missing API key, no files in the class. A short follow-up is searched together with the previous student question, so "what about insertion in it" still finds the right notes.

Calls per message: skip or search 1, scoped 2, free rules 0. The thresholds for skip (0.10) and scope (0.6) come from the 2026-12-09 dev sweep of the one-call version (see `router-journey.md`); the first two-step dev run (2026-12-09) gave an exact file set every time call 1 routed to scoped, but call 1 missed most multi-file messages; its scoped wording was then changed to "one or more files", and the re-test got all 16 multi-file messages right (route accuracy 0.876, wrong skips 0.0%, exact file set 100%). Test split, run once with these settings (2026-12-10, 214 cases): route accuracy 0.944, wrong skips 0.0%, skip recall 0.89, scoped recall 0.92 / precision 0.90, all 12 multi-file messages scoped with exactly the right files. Details in `router-journey.md`.

`ROUTER_SHADOW=on` computes and logs the model's decision but the tutor still searches all notes (the free rules still apply). Use it to watch the router on real traffic before letting it skip or scope.

Every decision is one log line: `[Router] classroom=<id> route=<route> reason=<code> calls=<0|1|2> probs=skip:0.02/search:0.14/scoped:0.84 files=<name:p|name:p or -> ms=<n> shadow=<0|1>` (plus `applied=search` in shadow mode). The message text is never logged. Nothing is stored in the DB. Class files for the router come from `summaries.class_files` (indexed, non-personal resources of the classroom, one DB read, only when the model is asked).

### Query rewriting (`backend/query_rewriter.py`, off by default)

`QUERY_REWRITE=on` has a small model (`REWRITE_MODEL`, default `deepseek/deepseek-v4-flash`, 3 s timeout, no retry) turn the message into one standalone search query ("what about insertion in it" -> "insertion in a B-tree"; typos and Hinglish cleaned up). It sits **after** the router's decision, not before: the router must read the student's own words. It starts at the same moment as call 1 (so it adds no waiting time) and is ignored when the router says skip. It is not used for a PDF selection, pure small talk, or a whole-file request ("summarize ..."). Retrieval then searches with BOTH the router's own query and the rewritten one and merges the two lists by reciprocal rank fusion (`scoped_search.fuse_results`), so a wrong rewrite cannot hide what the original would have found; any failure means the original query alone. Log line: `[Rewrite] used=<0|1> ms=<n>`. Whether it helps is measured by `evals/run_rewrite_compare.py`. Thinking is turned off (a thinking model used its whole token cap and returned nothing on half the messages); a rewrite then takes about 1 s (p95 1.9 s). The valid dev comparison (138 generated follow-up and messy messages) found no gain beyond noise (recall@5 +0.013, 95% interval -0.012 to +0.042), so it stays off; see `router-journey.md` D17.

### File summaries (`backend/summaries.py`)

`resources.summary` (nullable, at most 30 words, e.g. "DBMS unit 3: functional dependencies and normal forms 1NF to BCNF") is made once, at the end of `index_resource`, from the text of the first 3 pages by `SUMMARY_MODEL` (default `deepseek/deepseek-v4-flash`, low reasoning, 25 s timeout) through the OpenRouter client. Failure leaves it `None` and the router shows the file name alone; an existing summary is never overwritten by reindexing. `python3 -m backend.backfill_summaries` fills older files: without `--run` it only counts the files and prints an estimated cost; `--run` downloads each PDF, writes the summaries and prints the tokens it used. It is idempotent (only empty summaries are touched). The prices it uses are assumptions (`SUMMARY_USD_PER_M_IN/OUT`), check them against OpenRouter.

### Scoped retrieval (`backend/scoped_search.py`, `rag_service.scoped_query_resources`)

When the route is scoped, only the chosen files are searched. For each file: the vector search restricted to `resource_id` for the dense results (20 candidates; the query is embedded once for all files), plus a pure-Python BM25 score over all of that file's chunks (`file_chunks`, at most 3000 chunks), combined by reciprocal rank fusion (k = 60). One file: an ordinary question gets the top 5. Several files share a budget (`per_file_budget`: 5 total chunks each for two files, 3 each for three; whole-file requests 6 or 4 each) so every named file is represented. A request for the whole file ("summarize", "overview", "main points", "what does unit 3 cover", `wants_whole_file`) gets 12 chunks spread over the file's pages (the page-ordered chunks are cut into 12 runs and the best-fused chunk of each run is taken, returned in page order). Sources are cited as usual (`build_sources`). If the scoped search returns nothing, or any step fails, the tutor runs the normal all-notes search. The skip route keeps using `TUTOR_NO_NOTES_PROMPT` with no search.

Not verified end to end against a real database with real vectors or a real model (the tests use fakes); see the router, scoped and rewriter tests.

- Tests: `tests/test_query_router.py`, `tests/test_scoped_search.py`, `tests/test_summaries.py`, `tests/test_query_rewriter.py` (pytest, no network).

