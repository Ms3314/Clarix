# Backend

FastAPI app `Clarix API v1.0.0` in `backend/main.py`. Launch from the **repo root**: `uvicorn backend.main:app --reload` (imports are `from backend.x import ...`). Interactive docs at `/docs`.

## main.py

- Loads `backend/.env`, builds the app, adds a **custom `BaseHTTPMiddleware` named `CORSMiddleware`** (not Starlette's) that allows only the origins in `CORS_ORIGINS` (default: the local Vite ports); `OPTIONS` is answered with a bare 200 plus `Access-Control-Max-Age: 7200`, so browsers reuse the preflight.
- Includes routers in this order: `auth`, `classroom`, `resources`, `quiz`, `announcements`, `profile`, `demo`, `usage` (`limits.py`).
- `GET /` and `GET /health` - liveness.
- `GET /teacher/resources` (teacher only) - every resource across classrooms the teacher **owns** (not co-taught), with classroom name. Used by the Dashboard.
- `startup` hook (`@app.on_event("startup")`) - `create_all` + the ad-hoc migrations and bucket creation described in [data-model.md](data-model.md).

## Auth (`auth.py`, prefix `/auth`)

| Endpoint | Notes |
| --- | --- |
| `POST /auth/signup` | `{username, email, password, role='student'}`; rejects duplicate username/email; bcrypt hash. **The client chooses its own role, including `teacher`.** Returns 201 with the created user (no token). |
| `POST /auth/login` | JSON `{username, password}` (`username` may be the username or the email, email case-insensitive; not the OAuth2 form). Returns `{access_token, token_type, user}` and sets httpOnly cookie `clarix_token` (max-age 1200 s, SameSite=Lax, not Secure). Token payload `{sub, id, role, exp}`, HS256, 20 min. Contains leftover debug `print`s (one prints the user object). |
| `POST /auth/forgot-password` | `{email}`. Always returns the same message (no account enumeration). If the account exists, emails a link `FRONTEND_URL/reset-password?token=...` over SMTP when `SMTP_USER` is set (`SMTP_HOST`, `SMTP_PORT`, `SMTP_PASSWORD`; Gmail with an app password needs no domain), otherwise through Resend (`RESEND_API_KEY`, `EMAIL_FROM`; the resend.dev test sender only mails the account owner, a verified domain is needed for others); with no email config locally the link is printed in the server console, on Vercel nothing is sent. No rate limiting yet. |
| `POST /auth/reset-password` | `{token, new_password}` (min 8 chars). Token is a JWT (`purpose=password_reset`, 30 min) carrying a fingerprint of the current password hash, so it works once. No new table. |
| `GET /auth/me` | Current user incl. `profile_picture_url`. |

Dependencies: `get_current_user` (cookie first, then `Authorization: Bearer`; re-reads the user from DB each request),
`get_current_teacher` (403 unless `role == 'teacher'`), `get_current_student` (403 unless `role == 'student'`). The role is read from the DB row, not the token claim.
`SECRET_KEY` comes from env. When unset it **falls back to a hardcoded string** locally; on Vercel the app refuses to start. No refresh tokens, no logout endpoint (client just drops the token; the cookie is not cleared). `oauth2_scheme` points at a non-existent `auth/token` and is unused.

## Classrooms (`classroom.py`, prefix `/classrooms`)

Teacher checks here use `_is_teacher_or_co_teacher` unless noted.

| Endpoint | Who | Notes |
| --- | --- | --- |
| `POST /syllabus/extract` | teacher (blocked for demo) | multipart `file` (PDF or PNG/JPG/WebP, `MAX_SYLLABUS_MB` default 10) -> `{syllabus}` text, nothing saved. Text PDFs are read directly (PyMuPDF); scans and photos go to the vision model (`backend/syllabus_extract.py`, same model/provider settings as the PYQ chunker). 422 with a message for the teacher on a bad file |
| `POST /upload-banner` | teacher | image -> Supabase `classroom-resources/banners/...`; returns public URL (503 if Supabase unset) |
| `POST /` | teacher | create; `teacher_emails` adds existing *teacher* users as co-teachers |
| `GET /` | any | teacher: owned + co-taught; student: approved enrollments. Includes `student_count`, `teacher_name`, `teacher_profile_picture`, flags |
| `GET /info/{invite_code}` | **public** | preview for the join page (no auth); returns flags, teacher + co-teachers, student_count |
| `GET /{id}` | owner / co-teacher / approved student | detail + counts + co-teachers (no role check for other roles) |
| `PUT /{id}` | owner / co-teacher | full replace of editable fields incl. the 4 feature flags (omitted fields reset to defaults, except `syllabus`, which is kept when omitted) |
| `DELETE /{id}` | owner only | ORM cascade (vectors cascade in the database; Supabase files are not removed); **no frontend caller** |
| `POST /{id}/invite` | owner / co-teacher | by student email; enrolls immediately as `approved`; 400 if already enrolled in any status |
| `GET /{id}/students` | teachers (owner/co) / approved students | approved only |
| `DELETE /{id}/students/{sid}` | owner / co-teacher | removes enrollment; **no frontend caller** |
| `POST /join` | student | `{invite_code}`; public -> approved, private -> pending; a previously rejected student can re-apply (note: reject deletes the row, so the "rejected" branch is effectively dead) |
| `GET /{id}/pending`, `POST /{id}/pending/{sid}/approve`, `DELETE /{id}/pending/{sid}/reject` | owner / co-teacher | join-request moderation (reject deletes the row) |

## Resources, folders, annotations, chat (`resources.py`, prefix `/classrooms`)

- Folders: `GET/POST /{id}/folders`, `PUT/DELETE /{id}/folders/{fid}` (delete re-parents contents to the folder's parent). Rename has no frontend caller.
- Resources: `POST /{id}/resources/upload` (multipart: `file`, `folder_id?`, `resource_type`; goes through the API, so Vercel's ~4.5 MB body limit applies), `POST /{id}/resources/upload-url` `{filename}` -> signed Supabase upload `{bucket, path, token}` (path is `public/c<classroom_id>/<ms>-<safe name>`), `POST /{id}/resources/register` `{path, filename, folder_id?, resource_type}` (downloads the file from Storage, creates the row, indexes; path must be under the classroom's prefix; rejects non-PDF content or files over `MAX_UPLOAD_MB`, default 50, and deletes them from Storage), `GET /{id}/resources`, `PUT /{id}/resources/{rid}` (rename; no frontend caller), `DELETE /{id}/resources/{rid}` (Supabase file + Chroma vectors + row), `PUT /{id}/resources/{rid}/move`, `PUT /{id}/resources/move-batch` (no frontend caller).
- Annotations: `GET/PUT /{id}/resources/{rid}/annotations` (JSON array stored in `Resource.annotations_data`; one shared copy per resource).
- Chat: `GET/POST /{id}/chat/sessions`, `GET /{id}/chat/sessions/{sid}`, `POST /{id}/chat/sessions/{sid}/messages/stream` (server-sent events, see below), plus legacy stateless `POST /{id}/chat` (used by ClassroomDetail's "review sheet") and a stub `GET /{id}/chat/history` that always returns `{"messages": []}` (unused).

The stream request body is `{query, selection?}`, where `selection` is `{resource_id, page, text, page_text?}` (a passage picked in a PDF, 1 to 2,000 characters, and the text of its page as the browser read it, up to 8,000). An unknown file is a 404 before the question is counted. The passage is added to the search query (retrieval runs on every question). The page and passage go in front of the question in the user message (not the system prompt). Later history keeps every passage but only the latest one's page. The passage is saved on the user message in `chat_messages.sources` as `kind: "selection"`, and cited first on the answer. Without `selection`, what the model sees is unchanged.

Sending a message, the legacy chat and quiz generation are limited by a daily and monthly spending allowance (`budget.py`), and uploads by a per-day count (429 when used up); see Usage limits in `setup-and-ops.md`. `GET /usage` (`limits.py`) returns `daily` and `monthly` (`{percent_left, resets_at}`) and `uploads` per owned classroom (`{limit, used, remaining}`). The stream's `done` event carries the same `daily`/`monthly` after the answer.

Access rules are **not uniform**:

| Operation | Allowed |
| --- | --- |
| upload / delete / rename resource | classroom **owner** only |
| folder create/rename/delete, move, move-batch | owner or co-teacher (`_check_teacher_access`) |
| list resources, list folders, all chat endpoints | owner (teachers) or approved student; **co-teachers get 403** |
| annotations GET/PUT | **any logged-in user** (no classroom membership check, students included) |

Uploads accept `.pdf` by extension only (no size/content-type check), are stored under `public/{ms-timestamp}-{filename}` (filename unsanitized) in bucket `classroom-resources`, and the *public URL* is saved in `Resource.file_path` (returned as `file_url`).
The `done` event of `.../messages/stream` and `GET .../sessions/{sid}` return a `sources` list per assistant message (`rag_service.build_sources`: `resource_id`, `name`, `label`, `page`, `kind` notes|pyq, plus `file_url` added in `resources._attach_file_urls`), persisted as JSON in `chat_messages.sources` (column added by a startup migration). `generate_rag_response` returns `(answer, sources)`.

**Streaming.** `.../messages/stream` answers with `text/event-stream`: `{type: "token", text}` events, then one `{type: "done", message, session, usage}` (or `{type: "error"}` if the answer could not be saved). The question and the usage count are saved before the stream starts; access checks and the 429 limit fail as ordinary JSON. The answer is generated and saved on its own thread, so closing the page does not stop the save (checked locally, not on Vercel).

Chat sessions are private per user (`ChatSession.user_id`); `title` is LLM-generated on the first message if empty.

## Quizzes (`quiz.py` + `quiz_ai.py`, prefix `/classrooms`)

| Endpoint | Who | Notes |
| --- | --- | --- |
| `POST /{id}/quizzes` | owner | manual create `{title, description, questions[{question, options[], correct_answer, order}], is_ai_generated}` |
| `GET /{id}/quizzes` | owner / approved student | list with `question_count`, plus `attempt_count` (teacher) or `my_score` (student) |
| `GET /{id}/quizzes/{qid}` | owner / approved student | questions in `order`. Answers, explanation and source go to the teacher, and to a student only after their attempt; adds `attempt_count` (teacher) or `my_attempt` (student, null if none) |
| `PUT /{id}/quizzes/{qid}` | owner | title/description; if `questions` given, **delete all + recreate**, or 409 once any attempt exists |
| `DELETE /{id}/quizzes/{qid}` | owner | deletes questions, attempts, quiz |
| `POST /{id}/quizzes/generate` | owner | body `{title, topic, difficulty='medium', num_questions=5 (1-20), include_past_papers=false}` -> retrieve notes -> LLM -> checks -> saved as `is_ai_generated` quiz with `order = index+1`; returns `question_count` and `requested_count`. 422 with a reason when there are no notes or they don't cover the topic, 503 on model failure; no quiz is saved in either case |
| `POST /{id}/quizzes/{qid}/attempt` | student (approved) | `{answers:[int]}`; **one attempt per student**; score = % correct by position (questions ordered by `order`); response is score + counts; the review comes from `GET` the quiz |
| `GET /{id}/quizzes/{qid}/attempts` | owner | attempts ranked by score; 404 if the quiz is not in the classroom |
| `GET /{id}/quizzes/{qid}/leaderboard` | **any teacher** | ranked by score desc, ties by DB order; only checks the quiz belongs to `classroom_id`, not that the caller owns it |

AI quizzes are grounded in the classroom's notes (`quiz_ai.py`). Past-paper question chunks are never the source unless `include_past_papers` is true (then they are cited as `file (past paper, year, Qn)`); the 4 closest past-paper questions are always passed to the writer as style hints only (`retrieve_exam_hints`):
- `retrieve_notes` runs the topic through `rag_service.query_resources`, excluding past-paper question chunks, with `k = 2 x num_questions` between 5 and 20.
- `generate_questions` asks the tutor model (`deepseek/deepseek-v4-flash` via OpenRouter, temp 0.7, low reasoning, 8000 max tokens) for JSON with `question, options[4], correct_answer, explanation, source_quote`, or no questions and a `reason`. It tries up to 3 times on blank or malformed replies.
- `validate_questions` drops any question that is malformed, duplicated, or whose `source_quote` isn't literally in a retrieved chunk (punctuation, case and PDF line-break hyphens are ignored). It takes `source_name`/`source_page` from the matching chunk and shuffles the options.
- `check_answers` then sends all surviving questions in one call to a second model (`openai/gpt-oss-120b` via OpenRouter live, override with `QUIZ_CHECK_MODEL`; temp 0). It sees each question, options and source quote but not the answer key, and must pick from the passage alone. Questions where it disagrees, answers null or leaves no entry are dropped. After 3 unusable replies or a provider error the request returns 503 and saves nothing.
- These checks catch a key the passage contradicts, not weak questions, a wrong answer both models share, or distractors that are also right. The planned eval measures those and any good questions wrongly dropped (see [evals.md](evals.md)).
- `explanation` and `source_*` are stored on `QuizQuestion`, returned to teachers, and to students only after their attempt (the quote can give away the answer), and kept through edits. Editing a question's text does not update its source.

## Announcements (`announcements.py`)

- Announcements: `GET /{id}/announcements` (owner / approved student), `POST` (owner), `DELETE /{id}/announcements/{aid}` (owner).

## Profile (`profile.py`, prefix `/profile`)

`POST /picture/upload` (image/*, <= 5 MB -> bucket `profile-pictures`, file name `{user_id}_{timestamp}.{ext}`; sets `profile_picture_url` + `profile_picture_updated_at`), `DELETE /picture` (clears the DB columns only; the Supabase object is left), `GET /{user_id}/picture` (**unauthenticated**), `GET /me/details`.

## Demo (`demo.py`, prefix `/demo`)

`POST /request` (email, optional name and company), `POST /enter` `{token, role}` (signs in as a shared demo account), `GET|POST /reset` (needs `Authorization: Bearer $CRON_SECRET`). Behaviour and caps: [setup-and-ops.md](setup-and-ops.md#email-gated-demo).

## Other backend files

- `budget.py` - spending allowance (ledger, plans, `check_budget`, `status`). `limits.py` - upload cap and `GET /usage`. `emails.py` - email layout and sending.

- `Database.py` - `create_engine(os.getenv("DATABASE_URL"))`; crashes at import if the variable is missing. Supabase Postgres only.
- `rag_service.py`, `rag_pipeline/` - see [rag-pipeline.md](rag-pipeline.md).
