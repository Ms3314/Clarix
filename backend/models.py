from backend.Database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Text, Float, Uuid, Index
from sqlalchemy.orm import relationship
from datetime import datetime
import uuid

class Users(Base):
    __tablename__ = 'users'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    username = Column(String, unique=True, index=True)
    email = Column(String, unique=True, index=True)
    hashed_password = Column(String)
    role = Column(String, default='student')  # 'teacher' or 'student'
    unique_id = Column(String, unique=True, default=lambda: str(uuid.uuid4())[:8])
    is_active = Column(Boolean, default=True)
    profile_picture_url = Column(String, nullable=True)
    profile_picture_updated_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    classrooms_created = relationship("Classroom", back_populates="teacher")
    co_teaching_links = relationship("ClassroomTeacher", back_populates="teacher")
    enrollments = relationship("Enrollment", back_populates="student")
    quiz_attempts = relationship("QuizAttempt", back_populates="student")
    quizzes_created = relationship("Quiz", back_populates="creator")
    announcements_made = relationship("Announcement", back_populates="teacher")

class ClassroomTeacher(Base):
    __tablename__ = 'classroom_teachers'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    teacher_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)

    classroom = relationship("Classroom", back_populates="co_teacher_links")
    teacher = relationship("Users", back_populates="co_teaching_links")


class Classroom(Base):
    __tablename__ = 'classrooms'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    name = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    subject = Column(String, nullable=True)
    syllabus = Column(Text, nullable=True)
    icon = Column(String, default='sigma')
    banner = Column(String, nullable=True)
    banner_color = Column(String, nullable=True)
    is_public = Column(Boolean, default=False)
    resources_enabled = Column(Boolean, default=True)
    quizzes_enabled = Column(Boolean, default=True)
    announcements_enabled = Column(Boolean, default=True)
    teacher_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)
    invite_code = Column(String, unique=True, default=lambda: str(uuid.uuid4())[:6].upper())
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    teacher = relationship("Users", back_populates="classrooms_created")
    co_teacher_links = relationship("ClassroomTeacher", back_populates="classroom", cascade="all, delete-orphan")
    enrollments = relationship("Enrollment", back_populates="classroom", cascade="all, delete-orphan")
    resources = relationship("Resource", back_populates="classroom", cascade="all, delete-orphan")
    folders = relationship("Folder", back_populates="classroom", cascade="all, delete-orphan")
    quizzes = relationship("Quiz", back_populates="classroom", cascade="all, delete-orphan")
    announcements = relationship("Announcement", back_populates="classroom", cascade="all, delete-orphan")

class Enrollment(Base):
    __tablename__ = 'enrollments'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    user_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    status = Column(String, default='approved')  # 'pending', 'approved', 'rejected'
    enrolled_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    student = relationship("Users", back_populates="enrollments")
    classroom = relationship("Classroom", back_populates="enrollments")

class Folder(Base):
    __tablename__ = 'folders'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    name = Column(String, nullable=False)
    parent_id = Column(Uuid(as_uuid=True), ForeignKey('folders.id'), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    classroom = relationship("Classroom")
    parent = relationship("Folder", remote_side=[id], back_populates="children")
    children = relationship("Folder", back_populates="parent", cascade="all, delete-orphan")
    resources = relationship("Resource", back_populates="folder", cascade="all, delete-orphan")


class Resource(Base):
    __tablename__ = 'resources'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    folder_id = Column(Uuid(as_uuid=True), ForeignKey('folders.id'), nullable=True)
    filename = Column(String, nullable=False)
    file_path = Column(String, nullable=False)
    file_size = Column(Integer, nullable=True)
    resource_type = Column(String, default='notes')  # 'notes', 'pyq', 'other'
    indexed = Column(Boolean, default=False)
    indexed_at = Column(DateTime, nullable=True)
    personal_copy_of = Column(Uuid(as_uuid=True), ForeignKey('resources.id'), nullable=True)
    owner_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=True)
    annotations_data = Column(Text, nullable=True)
    summary = Column(Text, nullable=True)  # <=30 words, made at index time; the router shows it next to the file name
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    classroom = relationship("Classroom", back_populates="resources")
    folder = relationship("Folder", back_populates="resources")
    owner = relationship("Users", backref="personal_resources")
    original = relationship("Resource", remote_side=[id], backref="personal_copies")

class Quiz(Base):
    __tablename__ = 'quizzes'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    created_by = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)
    is_ai_generated = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    classroom = relationship("Classroom", back_populates="quizzes")
    creator = relationship("Users", back_populates="quizzes_created")
    questions = relationship("QuizQuestion", back_populates="quiz", cascade="all, delete-orphan")
    attempts = relationship("QuizAttempt", back_populates="quiz", cascade="all, delete-orphan")

class QuizQuestion(Base):
    __tablename__ = 'quiz_questions'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    quiz_id = Column(Uuid(as_uuid=True), ForeignKey('quizzes.id'), nullable=False)
    question = Column(Text, nullable=False)
    options = Column(Text, nullable=False)  # JSON string of options
    correct_answer = Column(Integer, nullable=False)  # Index of correct option
    order = Column(Integer, default=0)
    # Where an AI question came from; shown to teachers only, since the quote can give away the answer
    explanation = Column(Text, nullable=True)
    source_quote = Column(Text, nullable=True)
    source_name = Column(String, nullable=True)
    source_page = Column(Integer, nullable=True)

    # Relationships
    quiz = relationship("Quiz", back_populates="questions")

class QuizAttempt(Base):
    __tablename__ = 'quiz_attempts'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    quiz_id = Column(Uuid(as_uuid=True), ForeignKey('quizzes.id'), nullable=False)
    student_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)
    score = Column(Float, nullable=True)
    total_questions = Column(Integer, nullable=False)
    answers = Column(Text, nullable=True)  # JSON string of student answers
    attempted_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    quiz = relationship("Quiz", back_populates="attempts")
    student = relationship("Users", back_populates="quiz_attempts")

class Announcement(Base):
    __tablename__ = 'announcements'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    teacher_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)
    title = Column(String, nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    classroom = relationship("Classroom", back_populates="announcements")
    teacher = relationship("Users", back_populates="announcements_made")

class ChatSession(Base):
    __tablename__ = 'chat_sessions'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    classroom_id = Column(Uuid(as_uuid=True), ForeignKey('classrooms.id'), nullable=False)
    user_id = Column(Uuid(as_uuid=True), ForeignKey('users.id'), nullable=False)
    title = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    classroom = relationship("Classroom")
    user = relationship("Users")
    messages = relationship("ChatMessage", back_populates="session", cascade="all, delete-orphan")

class ChatMessage(Base):
    __tablename__ = 'chat_messages'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    session_id = Column(Uuid(as_uuid=True), ForeignKey('chat_sessions.id'), nullable=False)
    role = Column(String, nullable=False)  # 'user' or 'assistant'
    content = Column(Text, nullable=False)
    sources = Column(Text, nullable=True)  # JSON list: cited passages (assistant), or the selected PDF passage (user)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    session = relationship("ChatSession", back_populates="messages")


class UsageCounter(Base):
    """Uses of a paid feature by one scope (e.g. "tutor:<user id>") on one UTC day. See backend/limits.py."""
    __tablename__ = 'usage_counters'

    scope = Column(String, primary_key=True)
    day = Column(String(10), primary_key=True)   # YYYY-MM-DD, UTC
    used = Column(Integer, nullable=False, default=0)


class UsageLedger(Base):
    """One AI call and what it cost, for the per-person daily and monthly allowance (backend/budget.py)."""
    __tablename__ = 'usage_ledger'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False)   # no foreign key: the ledger outlives the account
    kind = Column(String, nullable=False)                   # 'tutor' or 'quiz'
    model = Column(String, nullable=True)
    prompt_tokens = Column(Integer, nullable=False, default=0)
    completion_tokens = Column(Integer, nullable=False, default=0)
    cost_usd = Column(Float, nullable=False, default=0.0)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    __table_args__ = (Index('usage_ledger_user_time_idx', 'user_id', 'created_at'),)


class DemoLead(Base):
    """Someone who asked for demo access (e.g. an employer). One row per email."""
    __tablename__ = 'demo_leads'

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=True)
    company = Column(String, nullable=True)
    requests = Column(Integer, default=0)            # how many links were requested in total
    last_requested_at = Column(DateTime, nullable=True)
    entries = Column(Integer, default=0)             # how many times a link was used to enter
    last_entered_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
