# Data Model

Source: `backend/models.py` (SQLAlchemy declarative `Base` from `backend/Database.py`).
Tables are created on startup via `Base.metadata.create_all`, then `backend/main.py` runs ad-hoc `ALTER TABLE` migrations (below).
There is **no Alembic**. All timestamps are naive `datetime.utcnow`.

**All primary keys and foreign keys are UUIDs** (`sqlalchemy.Uuid(as_uuid=True)`, generated in Python with `uuid.uuid4`): native `UUID` on Postgres. Ids reach the API and the frontend as strings; the frontend must never coerce them with `Number()`. JWTs carry the user id as a string; Chroma metadata stores `classroom_id`/`resource_id` as strings. A database created with the old integer ids cannot be reused: point `DATABASE_URL` at a fresh one.

## Tables

| Table | Model | Key columns / notes |
| --- | --- | --- |
| `users` | `Users` | `username` (unique), `email` (unique), `hashed_password` (bcrypt), `role` ('teacher'\|'student', default student, not constrained), `unique_id` (8-char uuid slice, unique), `is_active`, `profile_picture_url`, `profile_picture_updated_at`, `created_at` |
| `classrooms` | `Classroom` | `name`, `description`, `subject`, `syllabus` (teacher's topic list, read by the tutor), `icon` (default 'sigma'; UI offers sigma/flask/scroll), `banner`, `banner_color`, `is_public`, 3 feature flags (`resources_enabled`, `quizzes_enabled`, `announcements_enabled`), `teacher_id` -> users (owner), `invite_code` (unique, 6-char upper uuid slice) |
| `classroom_teachers` | `ClassroomTeacher` | co-teacher link: `classroom_id`, `teacher_id` |
| `enrollments` | `Enrollment` | `user_id`, `classroom_id`, `status` ('pending'\|'approved'\|'rejected', default approved; 'rejected' is never written because reject deletes the row), `enrolled_at`. No unique constraint on (user, classroom) |
| `folders` | `Folder` | `classroom_id`, `name`, `parent_id` (self-ref, nestable), `created_at` |
| `resources` | `Resource` | `classroom_id`, `folder_id`, `filename`, `file_path` (**public Supabase URL**, not a path), `file_size`, `resource_type` ('notes'\|'pyq'\|'other'), `indexed`, `indexed_at`, `annotations_data` (JSON text, one shared copy), `summary` (nullable text, at most 30 words, made at index time by `backend/summaries.py` and shown to the tutor's router next to the file name; `None` means the router sees the file name only), `personal_copy_of` + `owner_id` (declared and migrated, unused by any route), `created_at` |
| `quizzes` | `Quiz` | `classroom_id`, `title`, `description`, `created_by`, `is_ai_generated`, `created_at` |
| `quiz_questions` | `QuizQuestion` | `quiz_id`, `question`, `options` (JSON string of strings), `correct_answer` (int index), `order` |
| `quiz_attempts` | `QuizAttempt` | `quiz_id`, `student_id`, `score` (0-100 float), `total_questions`, `answers` (JSON list of ints, positional), `attempted_at`. "One attempt per student" is enforced in code only, not by a constraint |
| `announcements` | `Announcement` | `classroom_id`, `teacher_id`, `title`, `content` |
| `chat_sessions` | `ChatSession` | `classroom_id`, `user_id`, `title` (nullable, LLM-generated) - private per user |
| `chat_messages` | `ChatMessage` | `session_id`, `role` ('user'\|'assistant'), `content`, `sources` (JSON text: cited passages on assistant messages; the selected PDF passage, `kind: "selection"`, on user messages) |
| `chunk_embeddings` | (no ORM model; raw SQL in `rag_service._CollectionStore`) | the vector store: one row per chunk, `classroom_id` + `resource_id` FKs with `ON DELETE CASCADE`, `content`, `chunk_type`/`answer_type`/`year`, `meta` jsonb, `embedding halfvec(4096)`; created at startup (Postgres only) |
| `usage_ledger` | `UsageLedger` | one row per AI call (`backend/budget.py`): `user_id` (no foreign key), `kind` (`tutor`/`quiz`), `model`, token counts, `cost_usd`, `created_at`; row security on |
| `usage_counters` | `UsageCounter` | upload cap (`backend/limits.py`): `scope` (e.g. `upload:<classroom id>`) + `day` (UTC date string) primary key, `used`; no foreign keys |
| `demo_leads` | `DemoLead` | one row per email that asked for the demo: `email`, `name`, `company`, `requests`, `entries`, `last_requested_at`, `last_entered_at` |

## Relationships / cascades

- `Classroom` cascades `all, delete-orphan` to co-teacher links, enrollments, resources, folders, quizzes, announcements.
  **Not** cascaded: `chat_sessions` (`ChatSession.classroom` is a one-way relationship with no cascade) and the Supabase files. Deleting a classroom leaves those behind (its `chunk_embeddings` rows are removed by the database cascade); on Postgres the delete would hit an FK violation if any session exists (not tested).
- `Quiz` cascades to questions and attempts. `ChatSession` cascades to messages.
- `Folder` cascades to children and resources via ORM, but the folder-delete endpoint first re-parents children/resources to the folder's parent.

## Startup migrations (`backend/main.py` `startup_event`)

Idempotent, each block wrapped in try/except that only prints a `[Startup]` note on failure:
`chat_sessions.title`; `chat_messages.sources`; `quiz_questions` source columns (`explanation, source_quote, source_name, source_page`); classroom columns (`subject, syllabus, icon, is_public, banner, banner_color`, 3 flags); resources columns (`folder_id, resource_type, personal_copy_of, owner_id, annotations_data, summary`); users columns (`profile_picture_url, profile_picture_updated_at`);
then ensure Supabase buckets `classroom-resources` and `profile-pictures` exist (created public). The bucket step is skipped when `SUPABASE_URL`/`SUPABASE_SERVICE_KEY` are unset or placeholder.
There is no separate SQL migration file: these startup blocks add the profile columns automatically.

## Database engine

`DATABASE_URL` from `backend/.env`. Supabase Postgres is the only supported database; there is no local SQLite fallback.
The Supabase storage usage suggests the real deployment target is PostgreSQL (Supabase); the README stack line says Postgres/Supabase. Confirm which one your `.env` uses before debugging DB issues.
