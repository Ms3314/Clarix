# Setup and Operations

## Prerequisites

- Python 3.13 (README requirement), a virtualenv (`venv/` at repo root is gitignored).
- Node 20+ (Vite 8) and npm.
- **OpenRouter** and **OpenAI** API keys for the tutor and its embeddings.
- **Tesseract** and **poppler** installed (`brew install tesseract poppler`) - needed by `pytesseract` / `pdf2image`.
- A Supabase project (Storage) and a Chroma Cloud database. Without Supabase configured, resource/banner uploads return 503 and profile-picture upload returns 500.

## Backend env (`backend/.env`, gitignored; template `backend/example.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Postgres connection string (**required**, locally and on Vercel; import-time crash if missing). Use the pooler string |
| `SECRET_KEY` | JWT signing key (falls back to a hardcoded default in `auth.py` if unset) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Storage (buckets `classroom-resources`, `profile-pictures`, created public on startup) |
| `CHROMA_API_KEY`, `CHROMA_TENANT`, `CHROMA_DATABASE` | Chroma Cloud (tenant/database default to `"default"`) |
| `OPENROUTER_API_KEY` | Tutor answers and AI quizzes (also read from the root `.env`) |
| `TUTOR_MODEL` | Optional model for the tutor and AI quizzes, default `deepseek/deepseek-v4-flash` |
| `QUIZ_CHECK_MODEL` | Optional model that checks AI quiz answers, default `openai/gpt-oss-120b` |
| `OPENAI_API_KEY` | Embeddings, `text-embedding-3-large` (also read from the root `.env`) |

A local `.env` may omit most of these; check it directly rather than assuming (the one on the author's machine defined only `DATABASE_URL` and `SECRET_KEY`, so uploads and RAG would not work there).
`frontend/.env` exists but the code only reads `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (in the unused `lib/supabase.js`).

## Run

```bash
# from repo root (venv active, deps from backend/requirements.txt)
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload          # http://localhost:8000  (docs at /docs)

cd frontend && npm install && npm run dev   # http://localhost:5173
```

Run the backend **from the repo root** as `backend.main:app`: `main.py` does `from backend import models, auth` before it adds the repo root to `sys.path`, so `cd backend && uvicorn main:app` fails.
Because the frontend's API URL is hardcoded to `http://localhost:8000`, the backend must be on that port.

Other commands: `npm run build`, `npm run lint` (ESLint 9).

## requirements.txt notes

All pins are `>=`; `backend/requirements.txt` lists `fastapi`, `uvicorn`, `sqlalchemy`, `python-jose`, `bcrypt`, `supabase`, LangChain pieces (`langchain`, `-core`, `-community`, `-chroma`, `-openai`, `-ollama`), `langgraph`, `chromadb`, `sentence-transformers`, PDF/OCR libs (`pymupdf`, `pdf2image`, `pytesseract`, `Pillow`), `openai`.
- Used by the app: `openai` (embeddings and LLM), `chromadb-client` (HTTP only, `CloudClient`), `langchain-core` (Document), `pymupdf` (pinned below 2.x). `rag_service._CollectionStore` wraps the Chroma collection; `rag_pipeline` imports are lazy. OCR libs (`pdf2image`, `pytesseract`, `Pillow`) and the legacy langgraph pipeline are not in requirements.
- Not used by the app: `langchain-ollama` (eval baselines only), `sentence-transformers` (only the unused HuggingFace path), `langchain-community`, `langchain`.
- Imported somewhere but **missing from requirements**: `langchain-huggingface` (only the unused `chroma_client.py`). `groq` is installed in the local venv but nothing imports it.

## Tests, CI, deployment

No automated tests for the app, no CI config, no Dockerfile in the repo (the `evals/` harness is separate, see [evals.md](evals.md)).
Git workflow: feature branches (`feat/ai`, `feat/local-ai`, `feat/quiz1`, ...) merged to `main` through numbered PRs by collaborator Kash4511.

## Deploying on Vercel (added 2026-12-06, untested end to end)

Two Vercel projects from this one repo, both on the free plan:

- **Backend project (root directory = repo root):** `api/index.py` exposes the FastAPI `app`, `vercel.json` rewrites every path to it, the root `requirements.txt` holds the real dependency list (self-contained, Vercel's parser rejected `-r` includes) and `backend/requirements.txt` includes it, and `.vercelignore` keeps frontend/evals/docs out of the bundle. Set the env vars from `backend/example.env`, including `CORS_ORIGINS` (the frontend's Vercel URL; the API only answers listed origins) and `DATABASE_URL` (Supabase Postgres; `psycopg2-binary` is in the requirements). The Python bundle must stay under Vercel's 500 MB limit (about 290 MB installed now); do not add full `chromadb`, `langchain`, `langchain-community`, `langgraph` or `pymupdf` 2.x. OCR is off by default on Vercel (`OCR_ENABLED`), so text PDFs index and scanned PDFs index nothing.
- **Frontend project (root directory = `frontend`):** Vite preset, `frontend/vercel.json` rewrites to `index.html` for client-side routes. Set `VITE_API_URL` to the backend project's URL before building (it is baked in).
- Auth works cross-site through the `Authorization` header; the cookie is not needed.
- `backend/requirements.txt` no longer has `sentence-transformers` or `langchain-ollama`; eval-only packages are in `evals/requirements.txt`.
- **Uploads:** the browser sends PDFs straight to Supabase Storage (signed URL), so Vercel's ~4.5 MB request-body limit does not apply; `register` then downloads the file and indexes it. Untested against a real Supabase project.
- **Known limits, not yet checked:** the function timeout for indexing a large PDF is untested. Startup `ALTER TABLE` migrations on Postgres and a full login against the deployed backend are also unverified. Cloudflare Workers was ruled out for the backend (no PyMuPDF or `chromadb` client in Pyodide, no threads).


## Usage limits

Tutor answers, AI quizzes and uploads spend OpenRouter credits, so `backend/limits.py` caps them per UTC day and answers 429 with a readable message.

| Cap | Default | Env var |
| --- | --- | --- |
| Tutor questions per user (including the review sheet) | 40 | `DAILY_TUTOR_LIMIT` |
| AI quizzes per user | 10 | `DAILY_QUIZ_LIMIT` |
| Uploads per classroom | 20 | `DAILY_CLASSROOM_UPLOAD_LIMIT` |

Counts live in the `usage_counters` table (created at startup), so deleting a chat, quiz or file does not give the use back. Failed model calls still count; a quiz request with no indexed notes does not. These caps are per user and per classroom, so someone creating many accounts or classrooms can get past them: set a credit limit on the OpenRouter key as the hard stop.

## Email-gated demo

- `/demo` (frontend landing) takes an email (name and company optional), `POST /demo/request` stores a row in `demo_leads` and emails a 30-minute link (SMTP or Resend, same as password reset; one link per 20 minutes per address). The link opens `/demo/enter`, where the visitor picks teacher or student; `POST /demo/enter` signs them in as the shared `demo-teacher` or `demo-student` account for 2 hours. The demo accounts have random passwords nobody knows.
- Caps (`backend/limits.py`, see Usage limits above): 15 tutor questions per day per demo account (`DEMO_DAILY_TUTOR_LIMIT`), 3 generated quizzes (`DEMO_DAILY_QUIZ_LIMIT`). Uploads, file deletion, the legacy chat endpoint and classroom deletion are blocked (`backend/demo.py`).
- Data: `python3 -m backend.demo_seed` creates the sample classroom (notes and question paper PDFs generated by the script, announcements, a quiz with one attempt, two cited chat conversations). `--index` embeds the PDFs into Chroma (needs a working OpenAI key). `--reset` wipes what visitors left and restores the sample.
- Nightly reset: `vercel.json` cron calls `GET /demo/reset` at 00:05 UTC; it needs `CRON_SECRET` set in the backend project.
- Leads: `select email, name, company, requests, entries, last_entered_at from demo_leads;` in Supabase.
- Emails (password reset and demo link) use one light HTML layout with a sage mosaic header (dark colours via `prefers-color-scheme`, which Gmail ignores) and a plain-text part, in `backend/emails.py`. If the demo accounts are missing from the database, `/demo/enter` answers 503 "not set up yet" (run the seed script).
