# Setup and Operations

## Prerequisites

- Python 3.13 (README requirement), a virtualenv (`venv/` at repo root is gitignored).
- Node 20+ (Vite 8) and npm.
- An **OpenRouter** API key (tutor, quizzes and embeddings).
- For OCR of scanned PDFs: **Tesseract** and **poppler** (`brew install tesseract poppler`), plus `pip install pytesseract pdf2image Pillow` (not in requirements).
- A Supabase project (Storage and Postgres with the `vector` extension; the app enables it at startup, or enable it under Database > Extensions). Without Supabase configured, resource/banner uploads return 503 and profile-picture upload returns 500.

## Backend env (`backend/.env`, gitignored; template `backend/example.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Postgres connection string (**required**, locally and on Vercel; import-time crash if missing). Use the pooler string |
| `SECRET_KEY` | JWT signing key (unset: hardcoded default in `auth.py` locally, startup error on Vercel) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Storage (buckets `classroom-resources`, `profile-pictures`, created public on startup) |
| `OPENROUTER_API_KEY` | Embeddings, tutor answers and AI quizzes (also read from the root `.env`; `backend/.env` wins) |
| `TUTOR_MODEL` | Optional model for the tutor and AI quizzes, default `deepseek/deepseek-v4-flash` |
| `QUIZ_CHECK_MODEL` | Optional model that checks AI quiz answers, default `openai/gpt-oss-120b` |
| `RAG_ROUTER` | `off` turns the tutor's retrieval router off (always search all notes) |
| `ROUTER_SHADOW` | `on`: the router decides and logs but the tutor still searches all notes |
| `ROUTER_MODEL` | Decision model, pinned default `typesafe/jev-1.14` |
| `ROUTER_SKIP_BELOW`, `ROUTER_SCOPE_P`, `ROUTER_FILE_P`, `ROUTER_SCOPE_MAX_FILES` | Router thresholds and the most files a scoped search may use (see rag-pipeline.md) |
| `QUERY_REWRITE`, `REWRITE_MODEL`, `QUERY_REWRITE_TIMEOUT` | Optional query rewriting, off by default (see rag-pipeline.md) |
| `SUMMARY_MODEL` | Model that writes file summaries, default `deepseek/deepseek-v4-flash` |

A local `.env` may omit most of these; check it directly rather than assuming (the one on the author's machine defined only `DATABASE_URL` and `SECRET_KEY`, so uploads and RAG would not work there).

## Frontend env (`frontend/.env`; template `frontend/.env.example`)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Backend URL, default `http://localhost:8000` |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | PDF uploads straight to Supabase Storage; uploads fail without them |

## Run

```bash
# from repo root (venv active, deps from backend/requirements.txt)
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload          # http://localhost:8000  (docs at /docs)

cd frontend && npm install && npm run dev   # http://localhost:5173
```

Run the backend **from the repo root** as `backend.main:app`: `main.py` does `from backend import models, auth` before it adds the repo root to `sys.path`, so `cd backend && uvicorn main:app` fails.
The frontend calls `http://localhost:8000` unless `VITE_API_URL` is set.

Other commands: `npm run build`, `npm run lint` (ESLint 9).

## requirements.txt notes

All pins are lower bounds (`>=`, with an upper bound on `pymupdf`).
- The root `requirements.txt` is the app's list: web, database and auth packages, `supabase`, `openai` (LLMs and embeddings), `langchain-core` (the `Document` type) and `pymupdf` (below 2.x). `backend/requirements.txt` just includes it.
- Not listed: the OCR libraries (`pdf2image`, `pytesseract`, `Pillow`) and the packages of the unused LangGraph pipeline.
- `evals/requirements.txt` adds the eval-only packages.

## Tests, CI, deployment

No automated tests for the app, no CI config, no Dockerfile in the repo (the `evals/` harness is separate, see [evals.md](evals.md)).
Git workflow: feature branches (`feat/ai`, `feat/local-ai`, `feat/quiz1`, ...) merged to `main` through numbered PRs by collaborator Kash4511.

## Deploying on Vercel (added 2026-12-06, untested end to end)

Two Vercel projects from this one repo, both on the free plan:

- **Backend project (root directory = repo root):** `api/index.py` exposes the FastAPI `app`, `vercel.json` holds the nightly demo-reset cron, the root `requirements.txt` holds the real dependency list (self-contained, Vercel's parser rejected `-r` includes) and `backend/requirements.txt` includes it, and `.vercelignore` keeps frontend/evals/docs out of the bundle. Set the env vars from `backend/example.env`, including `CORS_ORIGINS` (the frontend's Vercel URL; the API only answers listed origins) and `DATABASE_URL` (Supabase Postgres; `psycopg2-binary` is in the requirements). The Python bundle must stay under Vercel's 500 MB limit (about 290 MB installed now); do not add full `chromadb`, `langchain`, `langchain-community`, `langgraph` or `pymupdf` 2.x. OCR is off by default on Vercel (`OCR_ENABLED`), so text PDFs index and scanned PDFs index nothing.
- **Frontend project (root directory = `frontend`):** Vite preset, `frontend/vercel.json` rewrites to `index.html` for client-side routes. Set `VITE_API_URL` (the backend project's URL), `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` before building (they are baked in).
- Auth works cross-site through the `Authorization` header; the cookie is not needed.
- **Uploads:** the browser sends PDFs straight to Supabase Storage (signed URL), so Vercel's ~4.5 MB request-body limit does not apply; `register` then downloads the file and indexes it. Untested against a real Supabase project.
- **Known limits, not yet checked:** the function timeout for indexing a large PDF is untested. Startup `ALTER TABLE` migrations on Postgres and a full login against the deployed backend are also unverified. Cloudflare Workers was ruled out for the backend (no PyMuPDF or `chromadb` client in Pyodide, no threads).


## Usage limits

Tutor answers and AI quizzes spend OpenRouter credits, so each person has a **spending allowance**: a daily and a monthly cap in US dollars (`backend/budget.py`, `PLANS`). Every model call writes its real cost (OpenRouter returns it with the usage; a price table is the fallback) to the `usage_ledger` table. Before a request starts `check_budget` answers 429 with a readable message if either cap is used up; a request already running always finishes. Days and months follow IST. Students see only percent left and a reset time; the dollar limits are config.

| Plan | Monthly | Daily | Env vars |
| --- | --- | --- | --- |
| student | $0.20 | $0.04 | `BUDGET_STUDENT_MONTHLY_USD`, `BUDGET_STUDENT_DAILY_USD` |
| teacher | $0.50 | $0.10 | `BUDGET_TEACHER_*` |
| demo (shared by all visitors) | $0.30 | $0.02 | `BUDGET_DEMO_*` |

A tutor answer costs about $0.0007 and an AI quiz about $0.0025, so $0.20 a month is roughly 280 answers. Not counted yet: the router, the query rewrite and the query embedding (tiny), and anything outside a tutor answer or quiz. Plan comes from role and demo status; there is no `plan` column yet.

Uploads belong to a classroom and keep a per-day count (`limits.py`, `usage_counters`):

| Cap | Default | Env var |
| --- | --- | --- |
| Uploads per classroom | 20 | `DAILY_CLASSROOM_UPLOAD_LIMIT` |

These caps are per user and per classroom, so someone creating many accounts or classrooms can get past them: set a credit limit on the OpenRouter key as the hard stop.

## Email-gated demo

- `/demo` (frontend landing) takes an email (name and company optional), `POST /demo/request` stores a row in `demo_leads` and emails a 30-minute link (SMTP or Resend, same as password reset; one link per 20 minutes per address). The link opens `/demo/enter`, where the visitor picks teacher or student; `POST /demo/enter` signs them in as the shared `demo-teacher` or `demo-student` account for 2 hours. The demo accounts have random passwords nobody knows.
- Allowance (`backend/budget.py`, see Usage limits above): the demo plan, shared by every visitor of that account. Uploads, file deletion, the legacy chat endpoint and classroom deletion are blocked (`backend/demo.py`).
- Data: `python3 -m backend.demo_seed` creates the sample classroom (notes and question paper PDFs generated by the script, announcements, a quiz with one attempt, two cited chat conversations). `--index` embeds the PDFs into Chroma (needs a working OpenRouter key). `--reset` wipes what visitors left and restores the sample.
- Nightly reset: `vercel.json` cron calls `GET /demo/reset` at 00:05 UTC; it needs `CRON_SECRET` set in the backend project.
- Leads: `select email, name, company, requests, entries, last_entered_at from demo_leads;` in Supabase.
- Emails (password reset and demo link) use one light HTML layout with a sage mosaic header (dark colours via `prefers-color-scheme`, which Gmail ignores) and a plain-text part, in `backend/emails.py`. If the demo accounts are missing from the database, `/demo/enter` answers 503 "not set up yet" (run the seed script).
