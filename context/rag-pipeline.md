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

Each tutor turn first goes through `route_query`, which picks RETRIEVE (search notes, then answer) or SKIP (answer from the chat only, using `TUTOR_NO_NOTES_PROMPT`).

- Free rules: a PDF selection or a first message always retrieves; pure small talk ("thanks") skips.
- Every other turn asks a decision model (OpenRouter Decisions API, `POST /api/alpha/decisions`, default `cloudflare/clef-flash`, swap with `ROUTER_MODEL`, e.g. `typesafe/jev-1.14`) one `noul` question, "does this message need the notes?". It scores, it writes no text. Skip only when the probability is below `ROUTER_SKIP_BELOW` (0.15).
- A short follow-up is searched together with the previous student question, so "what about insertion in it" still finds the right notes.
- Refusals, missing answers, errors and the 3 s timeout fall back to RETRIEVE. `RAG_ROUTER=off` disables routing.
- Every decision is logged as `[Router] classroom=... route=... reason=... ms=...`. Nothing is stored in the DB.
- Tests: `tests/test_query_router.py` (pytest, no network).
