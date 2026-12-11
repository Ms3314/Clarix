# Status, Gotchas, and Security Notes

Snapshot verified against the code on 2026-12-07 (branch `deploy/vercel`).

## Feature status

See [handoff.md](handoff.md) for the 2026-12-11 changes (pgvector, vision PYQ chunker, syllabus upload, teacher delete, upload pop-up).

| Area | State |
| --- | --- |
| Auth, roles, profile pictures | Working |
| Classrooms (create, edit, flags, banners, co-teachers, invite code, public/private join + approval) | Working; co-teacher support is partial (see bug 9) |
| Resources (PDF upload, folders, move, delete, annotations, PDF viewer) | Working; indexing is synchronous inside the upload request; rename/move-batch/folder-rename endpoints have no UI |
| RAG tutor (`/learn`, per-user chat sessions, auto titles) | Working end-to-end; source chips under answers, no inline citations; answers stream (not yet checked on the Vercel deployment) |
| Past-year question (PYQ) indexing | Indexed with rich metadata, but nothing queries `find_similar_questions` yet |
| Quizzes (manual + AI generation, attempt, review, scores) | Working; AI quizzes come from the class notes, tested with a fake model only and not yet evaluated |
| Announcements | Working |
| Group/peer chat, podcast-style lessons from the README pitch | Not implemented; the unused WebSocket route was removed |
| Tests / CI | None for the app (RAG evals live in `evals/`, see [evals.md](evals.md)) |

## Bugs and sharp edges (numbers are kept stable; re-checked 2026-12-07 except 14)

1. Fixed: the upload store now refreshes file lists through `refreshFiles`.
2. **AI quiz checks have limits** - `quiz_ai.py` checks that the source quote exists in the notes and that a second model reaches the marked answer from it. That does not show the distractors are wrong or the question is good, and the check has not been measured on real questions. Teachers can review the quote and explanation, but quizzes are live as soon as they are generated.
3. Fixed: questions are locked once a quiz has an attempt, and are read in `order`. A quiz edited before this change may not match older stored answers.
4. **Deleting a classroom** (API only; no UI) orphans its Supabase files, and `chat_sessions` rows (and may raise an FK error on Postgres).
5. **Re-indexing duplicates vectors** (`add_documents` without ids). There is no re-index endpoint, so this only bites if you add one. A failed index leaves the resource `indexed=false` with no retry path.
6. **Vector store moved from Chroma Cloud to pgvector (2026-12):** a classroom answers "No relevant information found" until `backend.reindex_resources --run` has re-indexed it into `chunk_embeddings`. Chroma Cloud itself is gone after 2026-12-22.
7. **OpenRouter clients rebuilt per call** (the embedding and chat clients, a DB lookup for the syllabus on every query) - slow under load.
8. Fixed: the unused `db_dependency` in `quiz.py` is gone.
9. **Co-teacher support is partial**: `classroom.py` and folder mutations/move honor co-teachers; upload/delete/rename resources, quizzes, announcements, `/teacher/resources`, delete classroom, resource/folder reads and all chat endpoints are owner-only (co-teachers get 403 on list resources/folders).
10. **Renaming a classroom wipes its settings**: `ClassroomDetail` sends `PUT /classrooms/{id}` with only `{name}`; `ClassroomUpdate` defaults every other field except `syllabus` (description, subject, icon, banner, `is_public=False`, all flags `True`), so they are reset.
11. Fixed: the Learn page groups conversations by `created_at`.
12. **Database**: Supabase Postgres only; ids are UUIDs and an old integer-id database cannot be reused.
13. **Route guards only test that a token string exists** - an expired/invalid token shows protected pages until the first API call returns 401.
14. **Chunker edge case**: `chunker.chunk_text` cuts at the first separator type present anywhere in the window, which can produce tiny chunks. Measured on the OSTEP book at 500/50: 58 of 3,746 chunks (1.5%) are under 100 chars, median 464, so the impact is small (see [rag-pipeline.md](rag-pipeline.md)).
15. **Leaderboard scoping**: `GET .../leaderboard` is readable by any teacher for any classroom's quiz (the app no longer calls it). `.../attempts` now checks the classroom.
16. **Debug leftovers**: `auth.py` login prints (including the user object); `main.py` startup prints; `backend/.gitignore` contains the typo `_pycache_` (the root `.gitignore` covers `__pycache__/`).
17. **Dead code** - frontend (see [frontend.md](frontend.md)), and backend RAG helpers/LangGraph path (see [rag-pipeline.md](rag-pipeline.md)); `Resource.personal_copy_of`/`owner_id` are unused columns.
18. **External CDNs**: pdf.js worker from `unpkg.com`, fonts from Google Fonts, preset banners from Unsplash - the UI degrades offline.
19. **Create classroom's invite code field does nothing**: the page shows an editable code but never sends it.
20. **Review sheet is unreachable**: the generator and its modal remain in `ClassroomDetail` with no button.

## Security notes (fix before any real deployment)

- `POST /auth/signup` lets anyone self-assign `role: "teacher"` (the UI offers the choice).
- CORS allows only the origins in `CORS_ORIGINS`, with credentials; a deployment must set it to the frontend URL.
- `SECRET_KEY` has a hardcoded fallback in `auth.py`; a non-Vercel host without it signs tokens with a key that is public in git.
- Cookie is not `Secure`; the token is *also* stored in `localStorage` (XSS-exposed). 20-minute tokens with no refresh flow; logout doesn't clear the cookie server-side.
- Supabase buckets are **public**; every PDF URL is guessable-by-timestamp + filename and readable by anyone with the link, including non-members. The older `/resources/upload` endpoint uses the filename unsanitized in the storage path. Deleting a profile picture does not delete the stored object.
- Annotation endpoints only require a valid login, not classroom membership, and a single annotation blob is shared per resource, so any user (even a student or outsider who knows the ids) can overwrite it. `GET /classrooms/info/{code}`, and `GET /profile/{user_id}/picture` are unauthenticated.
- The older `/resources/upload` endpoint trusts the `.pdf` extension only, with no size limit. The path the UI uses (`upload-url` + `register`) sanitizes the name and checks PDF content and size.
- Student-facing LLM prompt injection from PDF content is untested.
- Before a real deployment, set `SECRET_KEY` and `CORS_ORIGINS`, and fix self-assigned roles and annotation access.

## Stale docs

None in the repo root. Old docs were removed on 2026-12-06 (git history has them); `AGENTS.md` was rewritten on 2026-10-27 to point here.

## Suggested next steps (not started)

1. Remove the older `/resources/upload` endpoint if nothing else needs it.
2. Harden auth: server-side role assignment, required `SECRET_KEY` on every host, `Secure` cookie, membership checks on annotations.
3. A similarity threshold will not catch in-domain unanswerable questions (see [evals.md](evals.md)); refusal must come from the prompt.
4. Run `backend.reindex_resources` so existing classrooms use the new retrieval settings.
5. Fix the classroom rename payload.
6. Delete dead frontend components and the unused LangGraph library path.

## Changelog of this folder

- 2026-12-11 - added handoff.md; Chroma Cloud replaced by pgvector, vision PYQ chunker, syllabus upload, delete confirmation, upload pop-up, connection fix.
- 2026-10-26 - initial snapshot from a full read of the repo.
- 2026-10-27 - re-verified after the `backend/` + `frontend/` rename and the move of old docs to `archive/`; Streamlit demo removed from docs; added bugs 10, 11, 15-18; removed the doc-drift table for archived docs.
- 2026-12-06 - removed `context/archive/` (superseded, unreferenced); quiz generation now uses past-paper questions as style hints and an optional `include_past_papers` source toggle.
- 2026-12-07 - added the public landing page at `/`; sign-in moved to `/login`.
- 2026-12-07 - fixed stale statements: CORS allowlist, frontend env vars and Supabase upload client, OpenRouter-only keys, requirements, lazy `rag_pipeline` imports, demo router and table; marked bugs 1 and 11 fixed.
