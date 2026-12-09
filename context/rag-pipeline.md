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
   - `pyq` -> `qp_chunker.smart_chunk_question_paper` (one `Document` per *question*). Regex pass: question starts like `Q1.` / `1)` / `1 `, `Section A` / `Part B` headers, marks like `(5 marks)` / `[5M]`.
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

`get_vectorstore(classroom_id)` -> `chromadb.CloudClient(CHROMA_API_KEY, CHROMA_TENANT, CHROMA_DATABASE)` (tenant/database default to `"default"`) wrapped by `rag_service._CollectionStore` (embeds, adds and searches),
collection name **`classroom_v3_<invite_code>`** (invite code looked up from the DB on every call; falls back to the numeric id). Embeddings: `qwen/qwen3-embedding-8b` on OpenRouter (`OPENROUTER_API_KEY`, 4096 dimensions, Chroma Cloud's maximum), routed to the lowest-latency provider; queries are prefixed with `QUERY_INSTRUCTION`, documents are not. Older `classroom_v2_<invite_code>` (OpenAI) and `classroom_<invite_code>` (nomic) collections are no longer read and are not deleted.
A new Chroma client/collection handle is built on every call (no caching).
Deleting a resource removes its vectors via `_collection.delete(where={"resource_id": id})`; deleting a classroom does not clean Chroma.

### Querying / answering

`query_resources(query, classroom_id, k=5, chunk_type?, answer_type?, year?)` -> `similarity_search` with an optional metadata `filter` (returns `[]` on any error, including Chroma or OpenRouter being down).
`generate_rag_response(query, classroom_id, conversation_history)`:
no hits -> canned "No relevant information found..." message; otherwise `format_context` (source, page, OCR flag, text for each hit) and the classroom's syllabus fill `TUTOR_SYSTEM_PROMPT` (prompt v3 from the generator eval; `evals/generate_answers.py` imports it), prior chat turns are appended,
and `deepseek/deepseek-v4-flash` answers through OpenRouter (`OPENROUTER_API_KEY`, override with `TUTOR_MODEL`; temperature 0.7, low reasoning, 6000 max tokens, up to 3 attempts on a blank answer). On LLM error or repeated blanks it returns a short "unavailable" message.
A classroom with no syllabus uses its name, subject and description as the syllabus; that fallback was not evaluated. The prompt declines specific named methods that are missing from the notes, by decision.
The prompt does **not** ask for citations. `<think>` blocks are stripped. No similarity threshold, reranker or query rewriting. `stream_rag_response` yields the answer as it arrives (`<think>` blocks held back) and then the sources; `generate_rag_response` collects it for callers that do not stream. If the model fails partway, the part already sent is kept with a "cut off" note. Retrieval uses only the latest message, and the full chat history is resent every turn, so long chats cost more. The evals cover single turns only.
`generate_conversation_title(query)` -> the first 50 chars of the query.

For citation work, `resource_id` + `page` are the reliable provenance fields (`page` is absent on `pyq` question chunks); `source` is the filename.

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
- **scoped**: the student names one file ("summarize unit 3", "in the parsing notes ..."): search only inside that file (see Scoped retrieval below).

Decision order:

1. Free rules: `RAG_ROUTER=off` or a PDF selection -> search (the selection is searched with the question, as before); a first message -> search; pure small talk ("thanks") -> skip.
2. Every other turn asks a decision model: OpenRouter Decisions API, `POST /api/alpha/decisions`, model **pinned** to `typesafe/jev-1.14` (`ROUTER_MODEL`; do not use a floating alias, a new snapshot can move the probabilities the thresholds were tuned on). One call, two `choice` questions: `route` (skip/search/scoped) and `document` (which class file; only used when the route is scoped). The state is the last 4 chat turns (400 chars each), the class file list with one summary line per file (`resources.summary`, file name alone when it has none; at most 40 files, 200 chars per summary) and the new message. 3 s timeout, no retry.
3. Thresholds on the returned probabilities (env-overridable): **skip** needs P(skip) >= 1 - `ROUTER_SKIP_BELOW` and to be the top route; **scoped** needs P(scoped) >= `ROUTER_SCOPE_P` and P(chosen file) >= `ROUTER_DOC_P`. Current values 0.10 / 0.6 / 0.5 come from the 2026-12-09 dev sweep of `evals/run_router3.py` on the LLM-judged labels (169 dev cases): skip at P(skip) >= 0.90 gave 0 wrong skips (0.85 gave 2, 1.6%), skip recall 0.79; scoped at 0.6 gave recall 0.77, precision 0.71 (the apparent wrong scopes were label noise, see `evals/README.md`); `ROUTER_DOC_P` made no difference because the document answer is nearly always 0 or 1. The test split has not been run yet.
4. Everything else is search: any error, timeout, refusal or unparseable answer, a probability under its threshold, a scoped answer for a file this class does not have, a missing API key. A short follow-up is searched together with the previous student question, so "what about insertion in it" still finds the right notes.

`ROUTER_SHADOW=on` computes and logs the model's decision but the tutor still searches all notes (the free rules still apply). Use it to watch the router on real traffic before letting it skip or scope.

Every decision is one log line: `[Router] classroom=<id> route=<route> reason=<code> probs=skip:0.02/search:0.14/scoped:0.84 file=<name or -> ms=<n> shadow=<0|1>` (plus `applied=search` in shadow mode). The message text is never logged. Nothing is stored in the DB. Class files for the router come from `summaries.class_files` (indexed, non-personal resources of the classroom, one DB read, only when the model is asked).

### File summaries (`backend/summaries.py`)

`resources.summary` (nullable, at most 30 words, e.g. "DBMS unit 3: functional dependencies and normal forms 1NF to BCNF") is made once, at the end of `index_resource`, from the text of the first 3 pages by `SUMMARY_MODEL` (default `deepseek/deepseek-v4-flash`, low reasoning, 25 s timeout) through the OpenRouter client. Failure leaves it `None` and the router shows the file name alone; an existing summary is never overwritten by reindexing. `python3 -m backend.backfill_summaries` fills older files: without `--run` it only counts the files and prints an estimated cost; `--run` downloads each PDF, writes the summaries and prints the tokens it used. It is idempotent (only empty summaries are touched). The prices it uses are assumptions (`SUMMARY_USD_PER_M_IN/OUT`), check them against OpenRouter.

### Scoped retrieval (`backend/scoped_search.py`, `rag_service.scoped_query_resources`)

When the route is scoped, only that file is searched: Chroma `where={"resource_id": ...}` for the dense results (20 candidates), plus a pure-Python BM25 score over all of that file's chunks (fetched with `collection.get`, 300 per page, at most 3000 chunks), combined by reciprocal rank fusion (k = 60). An ordinary question gets the top 5. A request for the whole file ("summarize", "overview", "main points", "what does unit 3 cover", `wants_whole_file`) gets 12 chunks spread over the file's pages (the page-ordered chunks are cut into 12 runs and the best-fused chunk of each run is taken, returned in page order). Sources are cited as usual (`build_sources`). If the scoped search returns nothing, or any step fails, the tutor runs the normal all-notes search. The skip route keeps using `TUTOR_NO_NOTES_PROMPT` with no search.

Not verified end to end against a real Chroma collection or a real model (the tests use fakes); see the router and scoped tests.

- Tests: `tests/test_query_router.py`, `tests/test_scoped_search.py`, `tests/test_summaries.py` (pytest, no network).

