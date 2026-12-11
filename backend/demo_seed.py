"""Sample data for the shared demo accounts.

Run from the repo root (reads DATABASE_URL and the Supabase keys from backend/.env):

    python3 -m backend.demo_seed                 # create / top up the demo data
    python3 -m backend.demo_seed --index         # also embed the sample PDFs into the vector table (needs a working OpenRouter key)
    python3 -m backend.demo_seed --reset         # wipe what visitors left behind and restore the sample data

Everything here is clearly sample content written for the demo. No real student data, no real credentials:
the demo accounts get random passwords that nobody knows (visitors enter through an emailed link).
"""
import argparse
import json
import os
import secrets
import uuid
from datetime import datetime, timedelta

import bcrypt
from dotenv import load_dotenv
from sqlalchemy.orm import Session

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

from backend.demo import DEMO_EMAIL_DOMAIN, DEMO_USERNAMES  # noqa: E402
from backend.models import (  # noqa: E402
    Announcement, ChatMessage, ChatSession, Classroom, Enrollment, Folder, Quiz, QuizAttempt, QuizQuestion,
    Resource, Users,
)

CLASSROOM_NAME = "Data Structures and Algorithms (Demo)"

NOTES_FILENAME = "DSA lecture notes (sample).pdf"
PYQ_FILENAME = "DSA question paper 2023 (sample).pdf"

ANNOUNCEMENTS = [
    ("Welcome to the demo classroom", "This is a sample classroom. The notes and the question paper are short documents written for the demo. Ask the tutor anything about them and watch the answers cite their sources."),
    ("Quiz 1 is open", "Quiz 1 covers stacks, queues and trees. It is multiple choice and you can attempt it once."),
]
SEED_ANNOUNCEMENT_TITLES = {t for t, _ in ANNOUNCEMENTS}

QUIZ_TITLE = "Quiz 1: Stacks, queues and trees"
QUIZ_QUESTIONS = [
    ("Which data structure follows last in, first out?", ["Queue", "Stack", "Linked list", "Heap"], 1,
     "A stack removes the most recently added element first.", 2),
    ("What is the time complexity of enqueue in a queue implemented with a linked list that keeps a tail pointer?", ["O(1)", "O(log n)", "O(n)", "O(n log n)"], 0,
     "With a tail pointer the new node is attached directly at the tail.", 2),
    ("An in-order traversal of a binary search tree visits the keys in which order?", ["Random", "Descending", "Ascending", "Level by level"], 2,
     "Left subtree, node, right subtree gives sorted order in a BST.", 3),
    ("What is the worst-case time complexity of quicksort?", ["O(n log n)", "O(n)", "O(n^2)", "O(log n)"], 2,
     "A bad pivot on every step, for example an already sorted array with the first element as pivot, gives O(n^2).", 4),
    ("Which sort is stable and always O(n log n)?", ["Quicksort", "Merge sort", "Selection sort", "Heap sort"], 1,
     "Merge sort keeps equal keys in order and splits evenly on every step.", 4),
]

# One page of text per notes page. Written for the demo.
NOTES_PAGES = [
    ("Arrays and linked lists",
     "SAMPLE NOTES written for the Clarix demo.\n\n"
     "An array stores elements in contiguous memory, so reading element i takes O(1) time. Inserting or deleting in the middle "
     "takes O(n) because later elements must shift.\n\n"
     "A singly linked list stores each element in a node that points to the next node. Inserting or deleting after a known node "
     "takes O(1), but finding the k-th element takes O(k) because the list must be walked from the head.\n\n"
     "Rule of thumb: choose an array when you read by index often, and a linked list when you insert and delete often."),
    ("Stacks and queues",
     "A stack is last in, first out (LIFO). Its operations are push, pop and peek, each in O(1). Stacks are used for function "
     "calls, undo, and matching brackets.\n\n"
     "A queue is first in, first out (FIFO). Its operations are enqueue at the tail and dequeue at the head, each in O(1) when it "
     "is built on a linked list with a tail pointer or on a circular array. Queues are used for scheduling and breadth-first search.\n\n"
     "A deque allows insertion and removal at both ends."),
    ("Trees and binary search trees",
     "A binary tree gives every node at most two children. A binary search tree (BST) keeps smaller keys in the left subtree and "
     "larger keys in the right subtree.\n\n"
     "Search, insert and delete take O(h) time, where h is the height. A balanced tree has h = O(log n); a tree built from sorted "
     "input degenerates into a list with h = n.\n\n"
     "In-order traversal (left, node, right) of a BST visits keys in ascending order. Pre-order and post-order are used to copy and "
     "to delete trees. Level-order traversal uses a queue."),
    ("Sorting and complexity",
     "Merge sort splits the array in half, sorts each half and merges them. It is stable and always O(n log n), but needs O(n) extra space.\n\n"
     "Quicksort picks a pivot, partitions the array and sorts each side. It is O(n log n) on average and O(n^2) in the worst case, "
     "for example with a poor pivot on already sorted input. It sorts in place.\n\n"
     "Selection sort and insertion sort are O(n^2). Insertion sort is fast on nearly sorted data. Heap sort is O(n log n) in place "
     "but not stable."),
]

PYQ_PAGE = (
    "DATA STRUCTURES AND ALGORITHMS: SAMPLE QUESTION PAPER 2023\n"
    "(Sample paper written for the Clarix demo. Time: 3 hours.)\n\n"
    "Q1. (5 marks) Explain the difference between a stack and a queue. Give one use of each.\n\n"
    "Q2. (5 marks) Compare an array and a singly linked list for insertion in the middle and for access by index.\n\n"
    "Q3. (10 marks) Define a binary search tree. Insert the keys 50, 30, 70, 20, 40, 60, 80 and write the in-order traversal.\n\n"
    "Q4. (10 marks) Explain quicksort. When does it degrade to O(n^2) and how can that be avoided?\n\n"
    "Q5. (5 marks) Why is merge sort called stable? What is its space cost?\n\n"
    "Q6. (5 marks) What is the height of a BST built from sorted input? What does that do to search time?\n"
)

CHAT = [
    ("When does quicksort become O(n^2) and how do I avoid it?",
     "Quicksort degrades to **O(n^2)** when the pivot is chosen badly on every step. The notes give the example of a poor pivot on "
     "already sorted input, where each partition removes only one element.\n\n"
     "The notes describe it as O(n log n) on average and in place. To avoid the worst case, pick the pivot more carefully, for example "
     "a random element or the median of three, instead of always taking the first or last element.\n\n"
     "This question has also appeared in the past paper (Q4).",
     [("notes", 4, "Sorting and complexity"), ("pyq", None, "Q4")]),
    ("What is the difference between a stack and a queue?",
     "A **stack** is last in, first out: the most recent element comes out first. A **queue** is first in, first out: the oldest "
     "element comes out first.\n\n"
     "- Stack operations: push, pop and peek, each O(1). Used for function calls, undo and bracket matching.\n"
     "- Queue operations: enqueue at the tail and dequeue at the head, each O(1). Used for scheduling and breadth-first search.",
     [("notes", 2, "Stacks and queues"), ("pyq", None, "Q1")]),
]


def _hash(plain: str) -> str:
    return bcrypt.hashpw(plain.encode(), bcrypt.gensalt()).decode()


def _make_pdf(pages: list[tuple[str, str]]) -> bytes:
    import fitz
    doc = fitz.open()
    for title, body in pages:
        page = doc.new_page()
        page.insert_text((56, 72), title, fontsize=16)
        page.insert_textbox(fitz.Rect(56, 96, 540, 780), body, fontsize=11, lineheight=1.35)
    data = doc.tobytes()
    doc.close()
    return data


def _ensure_user(db: Session, role: str) -> Users:
    username = DEMO_USERNAMES[role]
    user = db.query(Users).filter(Users.username == username).first()
    if not user:
        user = Users(
            username=username, email=f"{username}@{DEMO_EMAIL_DOMAIN}", role=role,
            hashed_password=_hash(secrets.token_urlsafe(32)),   # random and never shown: entry is by emailed link only
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    return user


def _upload(path: str, data: bytes) -> str:
    from backend.resources import BUCKET_NAME, get_supabase_client
    supabase = get_supabase_client()
    if not supabase:
        raise SystemExit("Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_KEY).")
    supabase.storage.from_(BUCKET_NAME).upload(path, data, {"content-type": "application/pdf", "upsert": "true"})
    return f"{os.getenv('SUPABASE_URL')}/storage/v1/object/public/{BUCKET_NAME}/{path}"


def _ensure_resource(db, classroom, folder, filename, kind, pages, index) -> Resource:
    res = db.query(Resource).filter(Resource.classroom_id == classroom.id, Resource.filename == filename).first()
    if res:
        if index and not res.indexed:   # seeded earlier without --index
            _index(db, classroom, res, kind)
        return res
    data = _make_pdf(pages)
    from backend.resources import _classroom_prefix
    url = _upload(f"{_classroom_prefix(classroom.id)}demo-{uuid.uuid4().hex[:8]}-{filename.replace(' ', '_')}", data)
    res = Resource(classroom_id=classroom.id, folder_id=folder.id, filename=filename, file_path=url,
                   file_size=len(data), resource_type=kind)
    db.add(res)
    db.commit()
    db.refresh(res)
    if index:
        _index(db, classroom, res, kind)
    return res


def _index(db, classroom, res: Resource, kind: str) -> None:
    from backend.rag_service import index_resource_from_url
    ok = index_resource_from_url(res.file_path, classroom.id, res.id, kind, res.filename)
    res.indexed = bool(ok)
    res.indexed_at = datetime.utcnow() if ok else None
    db.commit()
    print(f"[Demo] Indexed {res.filename}: {ok}")


def _seed_chat(db, student, classroom, notes: Resource | None, pyq: Resource | None) -> None:
    base = datetime.utcnow() - timedelta(days=1)   # yesterday, so seeded questions do not use up the daily cap
    for i, (question, answer, cites) in enumerate(CHAT):
        session = ChatSession(classroom_id=classroom.id, user_id=student.id, title=question[:40], created_at=base + timedelta(minutes=i * 5))
        db.add(session)
        db.flush()
        sources = []
        for kind, page, label in cites:
            res = notes if kind == "notes" else pyq
            if not res:
                continue
            sources.append({
                "resource_id": str(res.id), "name": res.filename, "kind": kind, "page": page,
                "label": f"{res.filename}, p. {page}" if kind == "notes" else f"{res.filename} (2023, {label})",
            })
        db.add(ChatMessage(session_id=session.id, role="user", content=question, created_at=session.created_at))
        db.add(ChatMessage(session_id=session.id, role="assistant", content=answer, sources=json.dumps(sources),
                           created_at=session.created_at + timedelta(seconds=6)))
    db.commit()


def _seed_quiz_attempt(db, student, quiz) -> None:
    if db.query(QuizAttempt).filter(QuizAttempt.quiz_id == quiz.id, QuizAttempt.student_id == student.id).first():
        return
    questions = db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz.id).order_by(QuizQuestion.order).all()
    answers = {str(q.id): (q.correct_answer if i != 3 else 0) for i, q in enumerate(questions)}   # gets one wrong
    correct = sum(1 for q in questions if answers[str(q.id)] == q.correct_answer)
    db.add(QuizAttempt(quiz_id=quiz.id, student_id=student.id, score=correct, total_questions=len(questions), answers=json.dumps(answers)))
    db.commit()


def seed_demo(db: Session, index: bool = False, chat: bool = True) -> dict:
    teacher, student = _ensure_user(db, "teacher"), _ensure_user(db, "student")

    classroom = db.query(Classroom).filter(Classroom.teacher_id == teacher.id, Classroom.name == CLASSROOM_NAME).first()
    if not classroom:
        classroom = Classroom(
            name=CLASSROOM_NAME, subject="Computer Science", icon="sigma", teacher_id=teacher.id,
            description="Sample classroom for the Clarix demo. The notes and the question paper are short documents written for it.",
            syllabus="- Arrays and linked lists\n- Stacks and queues\n- Trees and binary search trees\n- Sorting and complexity",
        )
        db.add(classroom)
        db.commit()
        db.refresh(classroom)

    if not db.query(Enrollment).filter(Enrollment.user_id == student.id, Enrollment.classroom_id == classroom.id).first():
        db.add(Enrollment(user_id=student.id, classroom_id=classroom.id, status="approved"))
        db.commit()

    def folder(name):
        f = db.query(Folder).filter(Folder.classroom_id == classroom.id, Folder.name == name).first()
        if not f:
            f = Folder(classroom_id=classroom.id, name=name)
            db.add(f)
            db.commit()
            db.refresh(f)
        return f

    notes = _ensure_resource(db, classroom, folder("Lecture notes"), NOTES_FILENAME, "notes", NOTES_PAGES, index)
    pyq = _ensure_resource(db, classroom, folder("Question papers"), PYQ_FILENAME, "pyq", [("Sample question paper 2023", PYQ_PAGE)], index)

    for title, content in ANNOUNCEMENTS:
        if not db.query(Announcement).filter(Announcement.classroom_id == classroom.id, Announcement.title == title).first():
            db.add(Announcement(classroom_id=classroom.id, teacher_id=teacher.id, title=title, content=content))
    db.commit()

    quiz = db.query(Quiz).filter(Quiz.classroom_id == classroom.id, Quiz.title == QUIZ_TITLE).first()
    if not quiz:
        quiz = Quiz(classroom_id=classroom.id, title=QUIZ_TITLE, created_by=teacher.id, is_ai_generated=False,
                    description="Five questions from the sample notes.")
        db.add(quiz)
        db.flush()
        for i, (q, options, correct, why, page) in enumerate(QUIZ_QUESTIONS):
            db.add(QuizQuestion(quiz_id=quiz.id, question=q, options=json.dumps(options), correct_answer=correct, order=i,
                                explanation=why, source_name=NOTES_FILENAME, source_page=page))
        db.commit()
        db.refresh(quiz)
    _seed_quiz_attempt(db, student, quiz)

    if chat and not db.query(ChatSession).filter(ChatSession.user_id == student.id).first():
        _seed_chat(db, student, classroom, notes, pyq)
    return {"classroom_id": str(classroom.id)}


def reset_demo(db: Session) -> dict:
    """Remove what visitors left behind, then restore the sample chat history and quiz attempt."""
    teacher, student = _ensure_user(db, "teacher"), _ensure_user(db, "student")
    removed = {}

    for user in (teacher, student):
        sessions = db.query(ChatSession).filter(ChatSession.user_id == user.id).all()
        removed["chat_sessions"] = removed.get("chat_sessions", 0) + len(sessions)
        for s in sessions:
            db.delete(s)   # messages cascade
    db.query(QuizAttempt).filter(QuizAttempt.student_id == student.id).delete()

    keep_class = db.query(Classroom).filter(Classroom.teacher_id == teacher.id, Classroom.name == CLASSROOM_NAME).first()
    others = db.query(Classroom).filter(Classroom.teacher_id == teacher.id)
    if keep_class:
        others = others.filter(Classroom.id != keep_class.id)
    extra = others.all()
    removed["extra_classrooms"] = len(extra)
    for c in extra:
        db.delete(c)

    if keep_class:
        for a in db.query(Announcement).filter(Announcement.classroom_id == keep_class.id).all():
            if a.title not in SEED_ANNOUNCEMENT_TITLES:
                db.delete(a)
        for q in db.query(Quiz).filter(Quiz.classroom_id == keep_class.id).all():
            if q.title != QUIZ_TITLE:
                db.delete(q)
        for r in db.query(Resource).filter(Resource.classroom_id == keep_class.id).all():
            if r.filename not in (NOTES_FILENAME, PYQ_FILENAME):
                db.delete(r)
    db.commit()
    seed_demo(db)
    return {"status": "reset", "removed": removed}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--index", action="store_true", help="embed the sample PDFs into the vector table")
    parser.add_argument("--reset", action="store_true")
    args = parser.parse_args()
    from backend import models
    from backend.Database import SessionLocal, engine
    models.Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    try:
        print(reset_demo(session) if args.reset else seed_demo(session, index=args.index))
    finally:
        session.close()
