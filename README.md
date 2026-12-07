<p align="center">
  <a href="https://clarrix.vercel.app/">
    <img src="assets/readme-banner.png" alt="Clarix: a tutor that studies your class notes" width="100%">
  </a>
</p>

<p align="center">
  <b>Where teachers teach, and AI amplifies.</b><br>
  <a href="https://clarrix.vercel.app/">Website</a> ·
  <a href="https://clarrix.vercel.app/demo">Try the demo</a> ·
  <a href="https://samilab.pages.dev/projects/clarix/">How it works</a>
</p>

Clarix is an AI classroom platform. Teachers upload notes and past papers into a classroom. Students ask a
tutor that answers from *that* material, shows the pages it used, and declines questions outside the class.

The demo needs no password: enter an email, open the one-time link, and pick the teacher or student view of
a sample classroom. It resets every night.

## What you get

### Learn: the AI tutor
- Answers stream in as they are written, grounded in the classroom's own PDFs.
- Sources under each answer: notes by page, past papers by paper and question.
- Open a PDF beside the chat, select a passage and ask about it.
- Follows the teacher's syllabus: off-topic questions are politely turned down, and anything on the syllabus
  but missing from the notes is labelled as general knowledge.
- Saved conversations, a resources card with page thumbnails, and a resizable sidebar.

### Classrooms
- Invite codes and join links, public or approval-only, co-teachers.
- PDF uploads (notes, past papers) with folders, a PDF viewer and saved annotations.
- Announcements and a recent-activity feed.

### Quizzes
- Write them by hand, or generate multiple-choice questions from the class notes.
- Each generated question carries an explanation and the line it is based on, and a second model checks the
  marked answer before the question is kept.
- Automatic marking, review after submitting, scores and a leaderboard.

### Everything around it
- Email-gated demo with its own smaller usage caps.
- Daily limits on tutor questions, AI quizzes and uploads, with usage bars in the app.
- Cached data shows first (TanStack Query), so pages do not blank while reloading.
- Light and dark themes, sign-in by username or email, password reset by email.

## How the tutor works

```mermaid
flowchart TB
  subgraph Indexing
    A[PDF upload] --> B[Extract text<br>PyMuPDF or Tesseract OCR]
    B --> C[Chunk<br>notes by size, papers by question]
    C --> D[Qwen3 embeddings]
  end
  D --> E[(Chroma Cloud<br>one collection per classroom)]
  subgraph Answering
    Q[Student question] --> R[Top 5 passages]
    R --> L[DeepSeek V4 Flash<br>syllabus-aware prompt]
    L --> S[Streamed answer<br>with sources]
  end
  E --> R
```

## Evals

The tutor is tested offline on a textbook (*Operating Systems: Three Easy Pieces*) with a 150-question golden
set. These are dev-split numbers, and settings were chosen on the same questions; the held-out test split has
not been run.

| What | Result |
|---|---|
| Retrieval Hit@5, first setup to current (69 answerable questions) | 0.55 → **0.88** |
| Answer correctness (LLM judge) | **0.87** |
| Faithfulness to the retrieved notes (penalises contradictions only) | **0.97** |
| Unanswerable questions declined | **6 of 6** |

The three answer scores were measured before the switch to Qwen3 embeddings. Details:
[retrieval results](evals/results/RESULTS.md), [eval status](context/evals.md), [how to run](evals/README.md).

## Stack

| Layer | Tools |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, TanStack Query, Zustand, React Router |
| Backend | FastAPI, SQLAlchemy, Postgres (Supabase), JWT auth |
| Files | Supabase Storage |
| AI | Chroma Cloud, Qwen3 embeddings and DeepSeek V4 Flash through OpenRouter |
| Hosting | Vercel |

## Run it locally

You need Python 3.13, Node 20+, a Supabase project, a Chroma Cloud database and an OpenRouter API key.

```bash
cp backend/example.env backend/.env       # fill it in
cp frontend/.env.example frontend/.env    # set VITE_API_URL=http://localhost:8000 and the Supabase values
```

```bash
# backend, from the repo root
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload          # http://localhost:8000
```

```bash
# frontend
cd frontend && npm install && npm run dev  # http://localhost:5173
```

Scanned PDFs need OCR: install Tesseract and poppler, then `pip install pytesseract pdf2image Pillow`. Without
them, set `OCR_ENABLED=false`; text PDFs still work. OCR is off on the Vercel deployment.

More in [context/setup-and-ops.md](context/setup-and-ops.md).

## Repository layout

```
backend/    FastAPI app, routers, RAG service and indexing pipeline
frontend/   React app
evals/      RAG evaluation harness, golden set and results
context/    project documentation, start at context/README.md
AGENTS.md   instructions for AI coding agents
```

## Team

Clarix was built by Mohammed Samiuddin, Kash and Maaz.

- **[Mohammed Samiuddin](https://github.com/Ms3314):** RAG pipeline, classrooms, uploads, announcements, UI
  revamp and the Learn section. Designed and ran the evals.
- **Kash:** co-built Clarix, including the original chat, student auth and first frontend.
- **Maaz:** quizzes.
