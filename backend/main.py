from fastapi import FastAPI, Request, status, Depends, HTTPException
from fastapi.responses import RedirectResponse, JSONResponse, Response
from starlette.middleware.base import BaseHTTPMiddleware
from pathlib import Path
from backend import models, auth

from dotenv import load_dotenv
env_path = Path(__file__).parent / ".env"
load_dotenv(dotenv_path=env_path)
from backend.Database import engine, SessionLocal
from typing import Annotated
from sqlalchemy.orm import Session
from sqlalchemy import text
from backend.models import Users, Resource, Classroom
from backend.auth import get_current_teacher, get_current_user
from backend.Database import get_db
import os
import sys
sys.path.insert(0, str(Path(__file__).parent.parent))

app = FastAPI(title="Clarix API", version="1.0.0")

# Browser origins allowed to call the API (comma separated). Set CORS_ORIGINS to the deployed frontend URL.
ALLOWED_ORIGINS = {
    o.strip().rstrip("/")
    for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
}


class CORSMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        origin = request.headers.get("origin", "")
        if request.method == "OPTIONS":
            response = Response(status_code=200)
            # Lets the browser reuse a preflight instead of sending one before most calls (Chrome caps it at 2h).
            response.headers["Access-Control-Max-Age"] = "7200"
        else:
            response = await call_next(request)
        if origin in ALLOWED_ORIGINS:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS, PATCH"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, Cookie"
        return response

app.add_middleware(CORSMiddleware)

# Import and include routers
from backend.classroom import router as classroom_router
from backend.resources import router as resources_router
from backend.quiz import router as quiz_router
from backend.announcements import router as announcements_router
from backend.profile import router as profile_router
from backend.demo import router as demo_router
from backend.limits import router as usage_router

app.include_router(auth.router)
app.include_router(classroom_router)
app.include_router(resources_router)
app.include_router(quiz_router)
app.include_router(announcements_router)
app.include_router(profile_router)
app.include_router(demo_router)
app.include_router(usage_router)

@app.get("/")
async def root():
    return {"message": "Clarix API is running", "version": "1.0.0"}

@app.get("/health")
async def health_check():
    return {"status": "healthy"}

@app.get("/teacher/resources")
async def get_teacher_resources(
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    resources = db.query(Resource).join(Classroom, Resource.classroom_id == Classroom.id).filter(
        Classroom.teacher_id == teacher.id
    ).order_by(Resource.created_at.desc()).all()
    return {"resources": [
        {
            "id": r.id,
            "filename": r.filename,
            "file_size": r.file_size,
            "resource_type": r.resource_type,
            "indexed": r.indexed,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "classroom_id": r.classroom_id,
            "classroom_name": r.classroom.name if r.classroom else None,
        }
        for r in resources
    ]}

# Create tables on startup
@app.on_event("startup")
async def startup_event():
    # A DB hiccup here must not take the whole function down (Vercel shows only FUNCTION_INVOCATION_FAILED).
    try:
        models.Base.metadata.create_all(bind=engine)
    except Exception as e:
        print(f"[Startup] create_all failed: {type(e).__name__}: {e}")

    # Vector store: chunk_embeddings (pgvector) replaces Chroma Cloud, which shut down. Postgres only; idempotent.
    # If CREATE EXTENSION is refused, enable "vector" under Database > Extensions in the Supabase dashboard.
    try:
        if engine.dialect.name == "postgresql":
            with engine.begin() as conn:
                conn.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector")
                conn.exec_driver_sql(
                    "CREATE TABLE IF NOT EXISTS chunk_embeddings ("
                    "seq BIGSERIAL PRIMARY KEY, "
                    "classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE, "
                    "resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE CASCADE, "
                    "content TEXT NOT NULL, chunk_type VARCHAR, answer_type VARCHAR, year INTEGER, "
                    "meta JSONB NOT NULL DEFAULT '{}'::jsonb, embedding halfvec(4096) NOT NULL)"
                )
                conn.exec_driver_sql("CREATE INDEX IF NOT EXISTS chunk_embeddings_classroom_idx ON chunk_embeddings (classroom_id)")
                conn.exec_driver_sql("CREATE INDEX IF NOT EXISTS chunk_embeddings_resource_idx ON chunk_embeddings (resource_id)")
                # Only the backend (a database owner, which bypasses row security) reads this table; keep Supabase's public API out.
                conn.exec_driver_sql("ALTER TABLE chunk_embeddings ENABLE ROW LEVEL SECURITY")
    except Exception as e:
        print(f"[Startup] chunk_embeddings migration note: {type(e).__name__}: {e}")

    # The usage ledger is read and written only by the backend (see backend/budget.py); keep Supabase's public API out.
    try:
        if engine.dialect.name == "postgresql":
            with engine.begin() as conn:
                conn.exec_driver_sql("ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY")
    except Exception as e:
        print(f"[Startup] usage_ledger row security note: {type(e).__name__}: {e}")

    # Add title column to chat_sessions if missing (idempotent migration)
    try:
        from sqlalchemy import inspect
        inspector = inspect(engine)
        columns = [c['name'] for c in inspector.get_columns('chat_sessions')]
        if 'title' not in columns:
            with engine.connect() as conn:
                conn.exec_driver_sql("ALTER TABLE chat_sessions ADD COLUMN title VARCHAR")
                conn.commit()
            print("[Startup] Added title column to chat_sessions")
    except Exception as e:
        print(f"[Startup] Migration note: {e}")

    # chat_messages.sources (citations on assistant messages)
    try:
        from sqlalchemy import inspect
        if 'sources' not in [c['name'] for c in inspect(engine).get_columns('chat_messages')]:
            with engine.connect() as conn:
                conn.exec_driver_sql("ALTER TABLE chat_messages ADD COLUMN sources TEXT")
                conn.commit()
            print("[Startup] Added sources column to chat_messages")
    except Exception as e:
        print(f"[Startup] Chat sources migration note: {e}")

    # Add new columns to classrooms table if missing
    try:
        from sqlalchemy import inspect
        inspector = inspect(engine)
        cls_columns = [c['name'] for c in inspector.get_columns('classrooms')]
        with engine.connect() as conn:
            if 'subject' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN subject VARCHAR")
                print("[Startup] Added subject column to classrooms")
            if 'syllabus' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN syllabus TEXT")
                print("[Startup] Added syllabus column to classrooms")
            if 'icon' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN icon VARCHAR DEFAULT 'sigma'")
                print("[Startup] Added icon column to classrooms")
            if 'is_public' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN is_public BOOLEAN DEFAULT FALSE")
                print("[Startup] Added is_public column to classrooms")
            if 'banner' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN banner VARCHAR")
                print("[Startup] Added banner column to classrooms")
            if 'banner_color' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN banner_color VARCHAR")
                print("[Startup] Added banner_color column to classrooms")
            if 'resources_enabled' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN resources_enabled BOOLEAN DEFAULT TRUE")
                print("[Startup] Added resources_enabled column to classrooms")
            if 'quizzes_enabled' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN quizzes_enabled BOOLEAN DEFAULT TRUE")
                print("[Startup] Added quizzes_enabled column to classrooms")
            if 'announcements_enabled' not in cls_columns:
                conn.exec_driver_sql("ALTER TABLE classrooms ADD COLUMN announcements_enabled BOOLEAN DEFAULT TRUE")
                print("[Startup] Added announcements_enabled column to classrooms")
            conn.commit()
    except Exception as e:
        print(f"[Startup] Classroom migration note: {e}")

    # Add source columns to quiz_questions if missing
    try:
        from sqlalchemy import inspect
        inspector = inspect(engine)
        question_columns = [c['name'] for c in inspector.get_columns('quiz_questions')]
        with engine.connect() as conn:
            for name, sql_type in (('explanation', 'TEXT'), ('source_quote', 'TEXT'), ('source_name', 'VARCHAR'), ('source_page', 'INTEGER')):
                if name not in question_columns:
                    conn.exec_driver_sql(f"ALTER TABLE quiz_questions ADD COLUMN {name} {sql_type}")
                    print(f"[Startup] Added {name} column to quiz_questions")
            conn.commit()
    except Exception as e:
        print(f"[Startup] Quiz question migration note: {e}")

    uuid_type = "UUID" if engine.dialect.name == "postgresql" else "CHAR(32)"

    # Add folder_id / resource_type to resources if missing
    try:
        from sqlalchemy import inspect
        inspector = inspect(engine)
        res_columns = [c['name'] for c in inspector.get_columns('resources')]
        with engine.connect() as conn:
            if 'folder_id' not in res_columns:
                conn.exec_driver_sql(f"ALTER TABLE resources ADD COLUMN folder_id {uuid_type} REFERENCES folders(id)")
                print("[Startup] Added folder_id column to resources")
            if 'resource_type' not in res_columns:
                conn.exec_driver_sql("ALTER TABLE resources ADD COLUMN resource_type VARCHAR DEFAULT 'notes'")
                print("[Startup] Added resource_type column to resources")
            if 'personal_copy_of' not in res_columns:
                conn.exec_driver_sql(f"ALTER TABLE resources ADD COLUMN personal_copy_of {uuid_type} REFERENCES resources(id)")
                print("[Startup] Added personal_copy_of column to resources")
            if 'owner_id' not in res_columns:
                conn.exec_driver_sql(f"ALTER TABLE resources ADD COLUMN owner_id {uuid_type} REFERENCES users(id)")
                print("[Startup] Added owner_id column to resources")
            if 'annotations_data' not in res_columns:
                conn.exec_driver_sql("ALTER TABLE resources ADD COLUMN annotations_data TEXT")
                conn.commit()
                print("[Startup] Added annotations_data column to resources")
            if 'summary' not in res_columns:
                conn.exec_driver_sql("ALTER TABLE resources ADD COLUMN summary TEXT")
                conn.commit()
                print("[Startup] Added summary column to resources")
            conn.commit()
    except Exception as e:
        print(f"[Startup] Resources migration note: {e}")

    # Add profile columns to users if missing
    try:
        from sqlalchemy import inspect
        inspector = inspect(engine)
        user_columns = [c['name'] for c in inspector.get_columns('users')]
        with engine.connect() as conn:
            if 'profile_picture_url' not in user_columns:
                conn.exec_driver_sql("ALTER TABLE users ADD COLUMN profile_picture_url VARCHAR")
                conn.commit()
                print("[Startup] Added profile_picture_url column to users")
            if 'profile_picture_updated_at' not in user_columns:
                conn.exec_driver_sql("ALTER TABLE users ADD COLUMN profile_picture_updated_at TIMESTAMP")
                conn.commit()
                print("[Startup] Added profile_picture_updated_at column to users")
    except Exception as e:
        print(f"[Startup] Users profile migration note: {e}")

    # Ensure Supabase storage buckets exist
    try:
        from supabase import create_client
        supabase_url = os.getenv("SUPABASE_URL")
        supabase_key = os.getenv("SUPABASE_SERVICE_KEY")
        if supabase_url and supabase_key and "your-project" not in supabase_url:
            supabase = create_client(supabase_url, supabase_key)
            for bucket_name in ("classroom-resources", "profile-pictures"):
                try:
                    supabase.storage.get_bucket(bucket_name)
                    print(f"[Startup] Found storage bucket: {bucket_name}")
                except Exception:
                    supabase.storage.create_bucket(bucket_name, options={"public": True})
                    print(f"[Startup] Created storage bucket: {bucket_name}")
    except Exception as e:
        print(f"[Startup] Bucket initialization note: {e}")

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

db_dependency = Annotated[Session, Depends(get_db)]
