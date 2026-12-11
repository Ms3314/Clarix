import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List
from backend.auth import get_current_teacher, get_current_student, get_current_user
from backend.models import Users, Classroom, Quiz, QuizQuestion, QuizAttempt, Enrollment
from backend.Database import get_db
from pydantic import BaseModel, Field
from datetime import datetime
from typing import Literal, Optional
import json
from backend import budget
from backend.quiz_ai import generate_questions, retrieve_exam_hints, retrieve_notes

router = APIRouter(
    prefix="/classrooms",
    tags=["quizzes"]
)


def _ordered_questions(db: Session, quiz_id: uuid.UUID):
    """Stored answers are positional, so grading and review must use the same order."""
    return db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz_id).order_by(QuizQuestion.order).all()

class QuestionCreate(BaseModel):
    question: str
    options: List[str]
    correct_answer: int
    order: int = 0
    explanation: Optional[str] = None
    source_quote: Optional[str] = None
    source_name: Optional[str] = None
    source_page: Optional[int] = None

class QuizCreate(BaseModel):
    title: str
    description: str = ""
    questions: List[QuestionCreate]
    is_ai_generated: bool = False

class QuizUpdate(BaseModel):
    title: str = None
    description: str = None
    questions: List[QuestionCreate] = None

class QuizAttemptRequest(BaseModel):
    answers: List[int]

class QuizResponse(BaseModel):
    id: uuid.UUID
    title: str
    description: str
    is_ai_generated: bool
    created_at: datetime
    question_count: int

class GenerateQuizRequest(BaseModel):
    title: str
    topic: str = Field(min_length=1)
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    num_questions: int = Field(default=5, ge=1, le=20)
    include_past_papers: bool = False   # also write questions from past-paper questions, cited as such


@router.post("/{classroom_id}/quizzes", status_code=status.HTTP_201_CREATED)
async def create_quiz(
    classroom_id: uuid.UUID,
    quiz_data: QuizCreate,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    quiz = Quiz(
        classroom_id=classroom_id,
        title=quiz_data.title,
        description=quiz_data.description,
        created_by=teacher.id,
        is_ai_generated=quiz_data.is_ai_generated
    )
    db.add(quiz)
    db.commit()
    db.refresh(quiz)

    for q_data in quiz_data.questions:
        question = QuizQuestion(
            quiz_id=quiz.id,
            question=q_data.question,
            options=json.dumps(q_data.options),
            correct_answer=q_data.correct_answer,
            order=q_data.order
        )
        db.add(question)

    db.commit()

    return {
        "message": "Quiz created successfully",
        "quiz_id": quiz.id,
        "question_count": len(quiz_data.questions)
    }

@router.get("/{classroom_id}/quizzes")
async def list_quizzes(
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
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    quizzes = db.query(Quiz).filter(Quiz.classroom_id == classroom_id).all()

    # Teachers get how many attempted each quiz; students get their own score (None if not attempted).
    attempts = db.query(QuizAttempt.quiz_id, QuizAttempt.student_id, QuizAttempt.score).filter(
        QuizAttempt.quiz_id.in_([q.id for q in quizzes])
    ).all() if quizzes else []
    if user.role == "teacher":
        counts = {}
        for a in attempts:
            counts[a.quiz_id] = counts.get(a.quiz_id, 0) + 1
        extra = lambda quiz_id: {"attempt_count": counts.get(quiz_id, 0)}
    else:
        mine = {a.quiz_id: a.score for a in attempts if a.student_id == user.id}
        extra = lambda quiz_id: {"my_score": mine.get(quiz_id)}

    return {
        "quizzes": [
            {
                "id": q.id,
                "title": q.title,
                "description": q.description,
                "is_ai_generated": q.is_ai_generated,
                "created_at": q.created_at,
                "question_count": len(q.questions),
                **extra(q.id),
            } for q in quizzes
        ]
    }

@router.get("/{classroom_id}/quizzes/{quiz_id}")
async def get_quiz(
    classroom_id: uuid.UUID,
    quiz_id: uuid.UUID,
    user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    quiz = db.query(Quiz).filter(
        Quiz.id == quiz_id,
        Quiz.classroom_id == classroom_id
    ).first()
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")

    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()

    if user.role == "teacher" and classroom.teacher_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif user.role == "student":
        enrollment = db.query(Enrollment).filter(
            Enrollment.user_id == user.id,
            Enrollment.classroom_id == classroom_id,
            Enrollment.status == "approved"
        ).first()
        if not enrollment:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    is_teacher = user.role == "teacher"
    attempt = None if is_teacher else db.query(QuizAttempt).filter(
        QuizAttempt.quiz_id == quiz_id, QuizAttempt.student_id == user.id
    ).first()
    # The key, explanation and source quote would give the answers away before submitting.
    reveal = is_teacher or attempt is not None

    questions = []
    for q in _ordered_questions(db, quiz_id):
        questions.append({
            "id": q.id,
            "question": q.question,
            "options": json.loads(q.options),
            "correct_answer": q.correct_answer if reveal else None,
            "order": q.order,
            "explanation": q.explanation if reveal else None,
            "source_quote": q.source_quote if reveal else None,
            "source_name": q.source_name if reveal else None,
            "source_page": q.source_page if reveal else None,
        })

    response = {
        "id": quiz.id,
        "title": quiz.title,
        "description": quiz.description,
        "is_ai_generated": quiz.is_ai_generated,
        "created_at": quiz.created_at,
        "questions": questions
    }
    if is_teacher:
        response["attempt_count"] = db.query(QuizAttempt).filter(QuizAttempt.quiz_id == quiz_id).count()
    else:
        response["my_attempt"] = None if attempt is None else {
            "score": attempt.score,
            "correct_answers": round((attempt.score or 0) * attempt.total_questions / 100),
            "total_questions": attempt.total_questions,
            "answers": json.loads(attempt.answers or "[]"),
            "attempted_at": attempt.attempted_at,
        }
    return response

@router.post("/{classroom_id}/quizzes/{quiz_id}/attempt")
async def attempt_quiz(
    classroom_id: uuid.UUID,
    quiz_id: uuid.UUID,
    attempt_data: QuizAttemptRequest,
    student: Users = Depends(get_current_student),
    db: Session = Depends(get_db)
):
    quiz = db.query(Quiz).filter(
        Quiz.id == quiz_id,
        Quiz.classroom_id == classroom_id
    ).first()
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")

    enrollment = db.query(Enrollment).filter(
        Enrollment.user_id == student.id,
        Enrollment.classroom_id == classroom_id,
        Enrollment.status == "approved"
    ).first()
    if not enrollment:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enrolled in this classroom")
    
    existing_attempt = db.query(QuizAttempt).filter(QuizAttempt.quiz_id == quiz_id,QuizAttempt.student_id == student.id).first()

    if existing_attempt:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,detail="You have already attempted this quiz")

    questions = _ordered_questions(db, quiz_id)
    total_questions = len(questions)
    correct_answers = 0

    for i, q in enumerate(questions):
        if i < len(attempt_data.answers) and attempt_data.answers[i] == q.correct_answer:
            correct_answers += 1

    score = (correct_answers / total_questions) * 100 if total_questions > 0 else 0

    attempt = QuizAttempt(
        quiz_id=quiz_id,
        student_id=student.id,
        score=score,
        total_questions=total_questions,
        answers=json.dumps(attempt_data.answers)
    )
    db.add(attempt)
    db.commit()

    return {
        "message": "Quiz submitted successfully",
        "score": score,
        "correct_answers": correct_answers,
        "total_questions": total_questions
    }

@router.get("/{classroom_id}/quizzes/{quiz_id}/attempts")
async def get_quiz_attempts(
    classroom_id: uuid.UUID,
    quiz_id: uuid.UUID,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()
    if not classroom:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Classroom not found")

    if not db.query(Quiz).filter(Quiz.id == quiz_id, Quiz.classroom_id == classroom_id).first():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")

    attempts = db.query(QuizAttempt).filter(QuizAttempt.quiz_id == quiz_id).order_by(QuizAttempt.score.desc()).all()

    return {
        "attempts": [
            {
                "id": a.id,
                "student_id": a.student_id,
                "student_name": db.query(Users).filter(Users.id == a.student_id).first().username,
                "score": a.score,
                "total_questions": a.total_questions,
                "attempted_at": a.attempted_at
            } for a in attempts
        ]
    }


@router.get("/{classroom_id}/quizzes/{quiz_id}/leaderboard")
async def get_quiz_leaderboard(
    classroom_id: uuid.UUID,
    quiz_id: uuid.UUID,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    quiz = db.query(Quiz).filter(
        Quiz.id == quiz_id,
        Quiz.classroom_id == classroom_id
    ).first()

    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")
    
    attempts = db.query(QuizAttempt).filter(QuizAttempt.quiz_id == quiz_id).order_by(QuizAttempt.score.desc()).all()
    leaderboard = []
    for rank, attempt in enumerate(attempts, start=1):
        student = db.query(Users).filter(Users.id == attempt.student_id).first()

        leaderboard.append({
            "rank": rank,
            "student_id": attempt.student_id,
            "student_name": student.username,
            "score": attempt.score,
            "attempted_at": attempt.attempted_at
        })
    return {"quiz_id": quiz_id, "quiz_title": quiz.title, "leaderboard": leaderboard}



@router.post("/{classroom_id}/quizzes/generate")
async def generate_ai_quiz(
    classroom_id: uuid.UUID,
    data: GenerateQuizRequest,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()

    if not classroom:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Classroom not found"
        )

    budget.check_budget(db, teacher)
    docs = retrieve_notes(data.topic, classroom_id, data.num_questions, data.include_past_papers)
    if not docs:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No indexed notes found for this classroom. Upload notes, or wait for them to be indexed, then try again."
        )

    try:
        with budget.metering(teacher.id, "quiz"):
            questions, reason = generate_questions(
                data.topic, data.difficulty, data.num_questions, docs,
                exam_hints=retrieve_exam_hints(data.topic, classroom_id),
            )
    except Exception as e:   # bad model replies, missing key, provider errors
        print(f"[Quiz] Generation failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Quiz generation is unavailable right now. Please try again in a moment."
        )

    if not questions:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=reason or f'Could not write questions on "{data.topic}" that are supported by your notes.'
        )

    quiz = Quiz(
        classroom_id=classroom_id,
        title=data.title,
        description=f"AI generated from class notes on {data.topic}",
        created_by=teacher.id,
        is_ai_generated=True
    )

    db.add(quiz)
    db.commit()
    db.refresh(quiz)

    for index, q in enumerate(questions):

        question = QuizQuestion(
            quiz_id=quiz.id,
            question=q["question"],
            options=json.dumps(q["options"]),
            correct_answer=q["correct_answer"],
            order=index + 1,
            explanation=q["explanation"],
            source_quote=q["source_quote"],
            source_name=q["source_name"],
            source_page=q["source_page"]
        )

        db.add(question)

    db.commit()

    return {
        "message": "AI Quiz created successfully",
        "quiz_id": quiz.id,
        "question_count": len(questions),
        "requested_count": data.num_questions
    }

@router.put("/{classroom_id}/quizzes/{quiz_id}")
async def update_quiz(
    classroom_id: uuid.UUID,
    quiz_id: uuid.UUID,
    quiz_data: QuizUpdate,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()

    if not classroom:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Classroom not found"
        )

    quiz = db.query(Quiz).filter(
        Quiz.id == quiz_id,
        Quiz.classroom_id == classroom_id
    ).first()

    if not quiz:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Quiz not found"
        )

    # Replacing questions would leave stored (positional) answers pointing at the wrong ones.
    if quiz_data.questions is not None and db.query(QuizAttempt).filter(QuizAttempt.quiz_id == quiz_id).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Students have attempted this quiz, so its questions can no longer be changed."
        )

    # Update title
    if quiz_data.title is not None:
        quiz.title = quiz_data.title

    # Update description
    if quiz_data.description is not None:
        quiz.description = quiz_data.description

    # Update questions
    if quiz_data.questions is not None:

        # Delete existing questions
        db.query(QuizQuestion).filter(
            QuizQuestion.quiz_id == quiz_id
        ).delete()

        # Add new questions
        for q_data in quiz_data.questions:
            question = QuizQuestion(
                quiz_id=quiz.id,
                question=q_data.question,
                options=json.dumps(q_data.options),
                correct_answer=q_data.correct_answer,
                order=q_data.order,
                explanation=q_data.explanation,
                source_quote=q_data.source_quote,
                source_name=q_data.source_name,
                source_page=q_data.source_page
            )

            db.add(question)

    db.commit()

    return {
        "message": "Quiz updated successfully",
        "quiz_id": quiz.id
    }

@router.delete("/{classroom_id}/quizzes/{quiz_id}")
async def delete_quiz(
    classroom_id: uuid.UUID,
    quiz_id: uuid.UUID,
    teacher: Users = Depends(get_current_teacher),
    db: Session = Depends(get_db)
):
    classroom = db.query(Classroom).filter(
        Classroom.id == classroom_id,
        Classroom.teacher_id == teacher.id
    ).first()

    if not classroom:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Classroom not found"
        )

    quiz = db.query(Quiz).filter(
        Quiz.id == quiz_id,
        Quiz.classroom_id == classroom_id
    ).first()

    if not quiz:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Quiz not found"
        )

    # Delete quiz questions
    db.query(QuizQuestion).filter(
        QuizQuestion.quiz_id == quiz_id
    ).delete()

    # Delete quiz attempts
    db.query(QuizAttempt).filter(
        QuizAttempt.quiz_id == quiz_id
    ).delete()

    # Delete quiz
    db.delete(quiz)

    db.commit()

    return {
        "message": "Quiz deleted successfully"
    }

