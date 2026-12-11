import json
import queue
import threading
import uuid
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from typing import Annotated, Optional
from pydantic import BaseModel, Field
from backend.auth import get_current_teacher, get_current_user
from backend.models import Users, Classroom, Resource, Folder, ChatSession, ChatMessage
from backend.Database import SessionLocal, get_db
from backend.demo import block_for_demo
from backend import budget
from backend.limits import check_upload, consume_upload
from backend.rag_service import index_resource, generate_rag_response, stream_rag_response, with_passage, generate_conversation_title, delete_resource_from_vectorstore
import os
import re
import tempfile
import time
from datetime import datetime

router = APIRouter(
    prefix="/classrooms",
    tags=["resources"]
)

BUCKET_NAME = "classroom-resources"

_supabase_client = None


def get_supabase_client():
    global _supabase_client
    if _supabase_client is not None:
        return _supabase_client

    from supabase import create_client
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY")

    if not url or not key or "your-project" in url:
        return None

    _supabase_client = create_client(url, key)
    return _supabase_client


def _upload_to_supabase(file_bytes: bytes, file_path: str, content_type: str) -> str:
    supabase = get_supabase_client()
    if not supabase:
        raise HTTPException(status_code=503, detail="Supabase not configured")

    supabase.storage.from_(BUCKET_NAME).upload(
        file_path, file_bytes,
        {"content-type": content_type, "upsert": "true"}
    )
    supabase_url = os.getenv("SUPABASE_URL")
    return f"{supabase_url}/storage/v1/object/public/{BUCKET_NAME}/{file_path}"


class ChatRequest(BaseModel):
    query: str


class CreateSessionRequest(BaseModel):
    title: str | None = None


class Selection(BaseModel):
    """A passage the student selected in a PDF, to ask about."""
    resource_id: uuid.UUID
    page: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=2000)
    page_text: str = Field("", max_length=8000)  # the page it is on, as the browser read it


class SendMessageRequest(BaseModel):
    query: str
    selection: Selection | None = None


class UpdateResourceRequest(BaseModel):
    filename: str


class CreateFolderRequest(BaseModel):
    name: str
    parent_id: uuid.UUID | None = None


class RenameFolderRequest(BaseModel):
    name: str


class MoveResourceRequest(BaseModel):
    folder_id: uuid.UUID | None = None


class BatchMoveItem(BaseModel):
    resource_id: uuid.UUID
    folder_id: uuid.UUID | None = None


def get_resource_response(resource: Resource):
    return {
        "id": resource.id,
        "filename": resource.filename,
        "file_size": resource.file_size,
        "resource_type": resource.resource_type,
        "indexed": resource.indexed,
        "created_at": resource.created_at,
        "classroom_id": resource.classroom_id,
        "folder_id": resource.folder_id,
        "file_url": resource.file_path,
    }


def _check_teacher_access(classroom_id: uuid.UUID, teacher_id: uuid.UUID, db: Session):
    from backend.models import ClassroomTeacher
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=404, detail="Classroom not found")
    if classroom.teacher_id == teacher_id:
        return classroom
    ct = db.query(ClassroomTeacher).filter(
        ClassroomTeacher.classroom_id == classroom_id,
        ClassroomTeacher.teacher_id == teacher_id
    ).first()
    if ct:
        return classroom
    raise HTTPException(status_code=403, detail="Access denied")


# ── Folder endpoints ──

@router.get("/{classroom_id}/folders")
async def list_folders(
    classroom_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=404, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=403, detail="Access denied")

    folders = db.query(Folder).filter(Folder.classroom_id == classroom_id).all()
    return {"folders": [{"id": f.id, "name": f.name, "parent_id": f.parent_id, "created_at": f.created_at} for f in folders]}


@router.post("/{classroom_id}/folders", status_code=201)
async def create_folder(
    classroom_id: uuid.UUID,
    request: CreateFolderRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    _check_teacher_access(classroom_id, teacher.id, db)
    folder = Folder(classroom_id=classroom_id, name=request.name, parent_id=request.parent_id)
    db.add(folder)
    db.commit()
    db.refresh(folder)
    return {"id": folder.id, "name": folder.name, "parent_id": folder.parent_id}


@router.put("/{classroom_id}/folders/{folder_id}")
async def rename_folder(
    classroom_id: uuid.UUID,
    folder_id: uuid.UUID,
    request: RenameFolderRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    _check_teacher_access(classroom_id, teacher.id, db)
    folder = db.query(Folder).filter(Folder.id == folder_id, Folder.classroom_id == classroom_id).first()
    if not folder:
        raise HTTPException(status_code=404, detail="Folder not found")
    folder.name = request.name
    db.commit()
    return {"message": "Folder renamed"}


@router.delete("/{classroom_id}/folders/{folder_id}")
async def delete_folder(
    classroom_id: uuid.UUID,
    folder_id: uuid.UUID,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    _check_teacher_access(classroom_id, teacher.id, db)
    folder = db.query(Folder).filter(Folder.id == folder_id, Folder.classroom_id == classroom_id).first()
    if not folder:
        raise HTTPException(status_code=404, detail="Folder not found")
    # Move all resources and sub-folders to parent (or root)
    db.query(Resource).filter(Resource.folder_id == folder_id).update({"folder_id": folder.parent_id})
    db.query(Folder).filter(Folder.parent_id == folder_id).update({"parent_id": folder.parent_id})
    db.delete(folder)
    db.commit()
    return {"message": "Folder deleted"}


# ── Resource move endpoints ──

@router.put("/{classroom_id}/resources/{resource_id}/move")
async def move_resource(
    classroom_id: uuid.UUID,
    resource_id: uuid.UUID,
    request: MoveResourceRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    _check_teacher_access(classroom_id, teacher.id, db)
    resource = db.query(Resource).filter(Resource.id == resource_id, Resource.classroom_id == classroom_id).first()
    if not resource:
        raise HTTPException(status_code=404, detail="Resource not found")
    resource.folder_id = request.folder_id
    db.commit()
    return {"message": "Resource moved"}


@router.put("/{classroom_id}/resources/move-batch")
async def move_resources_batch(
    classroom_id: uuid.UUID,
    request: list[BatchMoveItem],
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    _check_teacher_access(classroom_id, teacher.id, db)
    for item in request:
        resource = db.query(Resource).filter(Resource.id == item.resource_id, Resource.classroom_id == classroom_id).first()
        if resource:
            resource.folder_id = item.folder_id
    db.commit()
    return {"message": "Resources moved"}


@router.get("/{classroom_id}/resources/{resource_id}/annotations")
async def get_annotations(
    classroom_id: uuid.UUID,
    resource_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resource = db.query(Resource).filter(Resource.id == resource_id, Resource.classroom_id == classroom_id).first()
    if not resource:
        raise HTTPException(status_code=404, detail="Resource not found")
    if not resource.annotations_data:
        return {"annotations": None}
    import json
    return {"annotations": json.loads(resource.annotations_data)}


class SaveAnnotationsRequest(BaseModel):
    annotations: list


@router.put("/{classroom_id}/resources/{resource_id}/annotations")
async def save_annotations(
    classroom_id: uuid.UUID,
    resource_id: uuid.UUID,
    request: SaveAnnotationsRequest,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resource = db.query(Resource).filter(Resource.id == resource_id, Resource.classroom_id == classroom_id).first()
    if not resource:
        raise HTTPException(status_code=404, detail="Resource not found")
    import json
    resource.annotations_data = json.dumps(request.annotations)
    db.commit()
    return {"message": "Annotations saved"}


def _owned_classroom(db: Session, classroom_id: uuid.UUID, teacher: Users, folder_id: Optional[uuid.UUID]) -> Classroom:
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if folder_id:
        folder = db.query(Folder).filter(Folder.id == folder_id, Folder.classroom_id == classroom_id).first()
        if not folder:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Folder not found")
    return classroom


def _create_and_index(db: Session, classroom_id: uuid.UUID, folder_id: Optional[uuid.UUID], filename: str,
                      full_url: str, file_bytes: bytes, resource_type: str) -> Resource:
    """Save the Resource row, then index the PDF (PYQs use the QP chunker, notes/other the regular one)."""
    resource = Resource(
        classroom_id=classroom_id,
        folder_id=folder_id,
        filename=filename,
        file_path=full_url,
        file_size=len(file_bytes),
        resource_type=resource_type,
        indexed=False
    )
    db.add(resource)
    db.commit()
    db.refresh(resource)
    resource_id = resource.id
    # Indexing takes seconds to minutes (OCR or a vision model, embeddings). Give the database connection back to the
    # pool first: holding it that long, with several uploads at once, used up the pool and every other request timed out.
    db.close()

    indexed = False
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        indexed = index_resource(tmp_path, classroom_id, resource_id, resource_type, filename)
        os.remove(tmp_path)
    except Exception as e:
        print(f"[Resources] Error indexing resource: {e}")
        import traceback
        traceback.print_exc()

    resource = db.get(Resource, resource_id)   # db.close() above detached the first copy
    resource.indexed = indexed
    resource.indexed_at = datetime.utcnow() if indexed else None
    db.commit()
    return resource


@router.post("/{classroom_id}/resources/upload", status_code=status.HTTP_201_CREATED)
async def upload_resource(
    classroom_id: uuid.UUID,
    file: UploadFile = File(...),
    folder_id: Optional[uuid.UUID] = Form(None),
    resource_type: str = Form('notes'),
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    """Upload through the API. Fine locally; on Vercel bodies over ~4.5 MB are rejected, so the app uses
    upload-url + register below instead."""
    block_for_demo(teacher, "Uploading files")
    _owned_classroom(db, classroom_id, teacher, folder_id)

    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only PDF files are allowed")

    file_bytes = await file.read()
    consume_upload(db, classroom_id)
    timestamp = int(time.time() * 1000)
    file_path = f"public/{timestamp}-{file.filename}"

    full_url = _upload_to_supabase(file_bytes, file_path, "application/pdf")
    resource = await run_in_threadpool(_create_and_index, db, classroom_id, folder_id, file.filename, full_url, file_bytes, resource_type)

    return {
        "message": "Resource uploaded successfully",
        "resource": get_resource_response(resource)
    }


MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "50")) * 1024 * 1024


class UploadUrlRequest(BaseModel):
    filename: str


class RegisterResourceRequest(BaseModel):
    path: str
    filename: str
    folder_id: Optional[uuid.UUID] = None
    resource_type: str = "notes"


def _classroom_prefix(classroom_id: uuid.UUID) -> str:
    return f"public/c{classroom_id}/"


@router.post("/{classroom_id}/resources/upload-url")
async def create_upload_url(
    classroom_id: uuid.UUID,
    data: UploadUrlRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    """Step 1 of a direct upload: a one-time signed URL so the browser can send the PDF straight to
    Supabase Storage instead of through this API."""
    block_for_demo(teacher, "Uploading files")
    _owned_classroom(db, classroom_id, teacher, None)
    if not data.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only PDF files are allowed")

    check_upload(db, classroom_id)

    supabase = get_supabase_client()
    if not supabase:
        raise HTTPException(status_code=503, detail="Supabase not configured")

    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", data.filename)
    path = f"{_classroom_prefix(classroom_id)}{int(time.time() * 1000)}-{safe_name}"
    signed = supabase.storage.from_(BUCKET_NAME).create_signed_upload_url(path)
    return {"bucket": BUCKET_NAME, "path": path, "token": signed["token"]}


@router.post("/{classroom_id}/resources/register", status_code=status.HTTP_201_CREATED)
async def register_resource(
    classroom_id: uuid.UUID,
    data: RegisterResourceRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    """Step 2 of a direct upload: the PDF is already in Supabase Storage; save it and index it."""
    block_for_demo(teacher, "Uploading files")
    _owned_classroom(db, classroom_id, teacher, data.folder_id)
    if not data.path.startswith(_classroom_prefix(classroom_id)) or not data.path.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file path")

    supabase = get_supabase_client()
    if not supabase:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    try:
        file_bytes = supabase.storage.from_(BUCKET_NAME).download(data.path)
    except Exception:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uploaded file not found in storage")

    # The browser uploaded this, so check it really is a PDF of a sane size before spending embedding money on it.
    if not file_bytes.startswith(b"%PDF-") or len(file_bytes) > MAX_UPLOAD_BYTES:
        try:
            supabase.storage.from_(BUCKET_NAME).remove([data.path])
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File must be a PDF under {MAX_UPLOAD_BYTES // (1024 * 1024)} MB",
        )

    consume_upload(db, classroom_id)
    full_url = f"{os.getenv('SUPABASE_URL')}/storage/v1/object/public/{BUCKET_NAME}/{data.path}"
    resource = await run_in_threadpool(_create_and_index, db, classroom_id, data.folder_id, data.filename, full_url, file_bytes, data.resource_type)
    return {
        "message": "Resource uploaded successfully",
        "resource": get_resource_response(resource)
    }


@router.get("/{classroom_id}/resources")
async def list_resources(
    classroom_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    resources = db.query(Resource).filter(Resource.classroom_id == classroom_id).all()
    return {"resources": [get_resource_response(r) for r in resources]}


@router.get("/{classroom_id}/chat/sessions")
async def list_sessions(
    classroom_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    sessions = db.query(ChatSession).filter(
        ChatSession.classroom_id == classroom_id,
        ChatSession.user_id == user.id
    ).order_by(ChatSession.created_at.desc()).all()

    result = []
    for s in sessions:
        message_count = db.query(ChatMessage).filter(ChatMessage.session_id == s.id).count()
        last_message = db.query(ChatMessage).filter(ChatMessage.session_id == s.id).order_by(ChatMessage.created_at.desc()).first()
        result.append({
            "id": s.id,
            "title": s.title or "New Conversation",
            "message_count": message_count,
            "last_message_preview": last_message.content[:80] + "..." if last_message and len(last_message.content) > 80 else (last_message.content if last_message else None),
            "created_at": s.created_at.isoformat() if s.created_at else None,
        })

    return {"sessions": result}


@router.post("/{classroom_id}/chat/sessions")
async def create_session(
    classroom_id: uuid.UUID,
    request: CreateSessionRequest,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    session = ChatSession(
        classroom_id=classroom_id,
        user_id=user.id,
        title=request.title
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    return {
        "session": {
            "id": session.id,
            "title": session.title or "New Conversation",
            "message_count": 0,
            "created_at": session.created_at.isoformat() if session.created_at else None,
        }
    }


def _load_sources(raw):
    try:
        return json.loads(raw) if raw else []
    except ValueError:
        return []


def _shown(sources: list) -> list:
    """Sources as sent to the browser: without the page text kept for the model."""
    return [{k: v for k, v in s.items() if k != "page_text"} for s in sources]


def _attach_file_urls(db, classroom_id, sources):
    """Add the file URL of each cited resource so the UI can open it at the cited page."""
    ids = []
    for s in sources:
        try:
            ids.append(uuid.UUID(s["resource_id"]))
        except (TypeError, ValueError, KeyError):
            pass
    urls = {}
    if ids:
        for r in db.query(Resource).filter(Resource.id.in_(ids), Resource.classroom_id == classroom_id).all():
            urls[str(r.id)] = r.file_path
    return [{**s, "file_url": urls.get(s.get("resource_id"))} for s in sources if urls.get(s.get("resource_id"))]


@router.get("/{classroom_id}/chat/sessions/{session_id}")
async def get_session(
    classroom_id: uuid.UUID,
    session_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    session = db.query(ChatSession).filter(
        ChatSession.id == session_id,
        ChatSession.classroom_id == classroom_id,
        ChatSession.user_id == user.id
    ).first()

    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    messages = db.query(ChatMessage).filter(
        ChatMessage.session_id == session_id
    ).order_by(ChatMessage.created_at.asc()).all()

    return {
        "session": {
            "id": session.id,
            "title": session.title or "New Conversation",
            "created_at": session.created_at.isoformat() if session.created_at else None,
        },
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "sources": _shown(_load_sources(m.sources)),
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in messages
        ]
    }


def _selection_source(db: Session, classroom_id: uuid.UUID, selection: Selection) -> dict:
    """The selection in the same shape as a cited source, so it is stored and shown like one."""
    resource = db.query(Resource).filter(Resource.id == selection.resource_id, Resource.classroom_id == classroom_id).first()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    return {
        "kind": "selection",
        "resource_id": str(resource.id),
        "name": resource.filename,
        "file_url": resource.file_path,
        "page": selection.page,
        "quote": selection.text,
        "page_text": selection.page_text,
        "label": f"Your selection, p. {selection.page}",
    }


def _selected(message: ChatMessage) -> dict | None:
    """The PDF passage a question was asked about."""
    if message.role != "user":
        return None
    return next((s for s in _load_sources(message.sources) if s.get("kind") == "selection"), None)


def _history(messages: list[ChatMessage], new_selection: bool) -> list[dict]:
    """Earlier turns for the model. Questions keep their passages. To keep follow-ups possible without
    piling up pages, only the latest passage keeps its page, and none does when a new one is coming."""
    latest = None if new_selection else next((m for m in reversed(messages) if _selected(m)), None)
    turns = []
    for message in messages:
        selection = _selected(message)
        if selection and message is not latest:
            selection = {**selection, "page_text": ""}
        turns.append({"role": message.role, "content": with_passage(message.content, selection)})
    return turns


def _answer_into(out: queue.Queue, query: str, classroom_id: uuid.UUID, session_id: uuid.UUID, history: list, done: dict,
                 selection: dict | None = None, user_id: uuid.UUID | None = None):
    """Generate and save one tutor answer, putting its events on `out`.

    Runs on its own thread, so the answer is saved even if the browser stops reading.
    """
    try:
        answer, sources = "", []
        with budget.metering(user_id, "tutor"):
            for kind, value in stream_rag_response(query, classroom_id, history, selection):
                if kind == "token":
                    answer += value
                    out.put({"type": "token", "text": value})
                else:
                    sources = value

        db = SessionLocal()
        try:
            sources = _attach_file_urls(db, classroom_id, sources)
            message = ChatMessage(session_id=session_id, role="assistant", content=answer, sources=json.dumps(sources) if sources else None)
            db.add(message)
            db.commit()
            db.refresh(message)
            out.put({"type": "done", "message": {
                "id": str(message.id),
                "role": "assistant",
                "content": answer,
                "sources": sources,
                "created_at": message.created_at.isoformat() if message.created_at else None,
            }, **{**done, "usage": budget.status(db, db.get(Users, user_id))}})   # the allowance after this answer
        finally:
            db.close()
    except Exception as e:
        print(f"[Chat] Could not answer or save: {e}")
        out.put({"type": "error"})
    finally:
        out.put(None)


@router.post("/{classroom_id}/chat/sessions/{session_id}/messages/stream")
def send_message(
    classroom_id: uuid.UUID,
    session_id: uuid.UUID,
    request: SendMessageRequest,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    session = db.query(ChatSession).filter(
        ChatSession.id == session_id,
        ChatSession.classroom_id == classroom_id,
        ChatSession.user_id == user.id
    ).first()

    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    selection = _selection_source(db, classroom_id, request.selection) if request.selection else None

    budget.check_budget(db, user)

    # Read the history before saving the new question, so it holds exactly the earlier turns.
    past_messages = db.query(ChatMessage).filter(
        ChatMessage.session_id == session_id
    ).order_by(ChatMessage.created_at.asc()).all()
    history = _history(past_messages, selection is not None)

    db.add(ChatMessage(session_id=session_id, role="user", content=request.query,
                       sources=json.dumps([selection]) if selection else None))
    # Auto-title from the first question
    if not past_messages and not session.title:
        session.title = generate_conversation_title(request.query)
    db.commit()

    done = {
        "session": {"id": str(session_id), "title": session.title or "New Conversation"},
    }
    user_id = user.id
    db.close()  # the answer takes a while; do not hold a connection for it

    events: queue.Queue = queue.Queue()
    threading.Thread(target=_answer_into, args=(events, request.query, classroom_id, session_id, history, done, selection, user_id)).start()

    # Server-sent events: "token" pieces, then one "done" with the saved message and its sources.
    return StreamingResponse(
        (f"data: {json.dumps(event)}\n\n" for event in iter(events.get, None)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get("/{classroom_id}/chat/history")
async def get_chat_history(
    classroom_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    return {"messages": []}


@router.post("/{classroom_id}/chat")
async def chat_with_resources(
    classroom_id: uuid.UUID,
    request: ChatRequest,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        from backend.models import Enrollment
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    block_for_demo(user, "This endpoint")
    budget.check_budget(db, user)
    with budget.metering(user.id, "tutor"):
        response, _sources = generate_rag_response(request.query, classroom_id)
    return {"response": response}


@router.delete("/{classroom_id}/resources/{resource_id}")
async def delete_resource(
    classroom_id: uuid.UUID,
    resource_id: uuid.UUID,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    block_for_demo(teacher, "Deleting files")
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    resource = db.query(Resource).filter(
        Resource.id == resource_id,
        Resource.classroom_id == classroom_id
    ).first()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    try:
        supabase = get_supabase_client()
        if supabase and resource.file_path:
            marker = f"/object/public/{BUCKET_NAME}/"
            if marker in resource.file_path:
                storage_path = resource.file_path.split(marker)[-1]
                supabase.storage.from_(BUCKET_NAME).remove([storage_path])
    except Exception as e:
        print(f"[Resources] Failed to delete from Supabase: {e}")

    # Remove its vectors
    delete_resource_from_vectorstore(resource.classroom_id, resource.id)

    db.delete(resource)
    db.commit()
    return {"message": "Resource deleted successfully"}


@router.put("/{classroom_id}/resources/{resource_id}")
async def update_resource(
    classroom_id: uuid.UUID,
    resource_id: uuid.UUID,
    request: UpdateResourceRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    resource = db.query(Resource).filter(
        Resource.id == resource_id,
        Resource.classroom_id == classroom_id
    ).first()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    resource.filename = request.filename
    db.commit()
    db.refresh(resource)

    return {
        "message": "Resource updated successfully",
        "resource": get_resource_response(resource)
    }
