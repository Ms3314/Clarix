import uuid
from datetime import timedelta, datetime
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from backend import models
from starlette import status as starlette_status
from backend.Database import SessionLocal
from backend.models import Users
import bcrypt
import hashlib
import os
import httpx
from fastapi.security import OAuth2PasswordRequestForm, OAuth2PasswordBearer
from jose import jwt, JWTError
from fastapi import Request, Response
import os
from dotenv import load_dotenv

load_dotenv()

router = APIRouter(
    prefix="/auth",
    tags=["auth"]
)

# No built-in fallback on Vercel: a key that is public in the repo would let anyone forge login tokens.
SECRET_KEY = os.getenv("SECRET_KEY") or (None if os.getenv("VERCEL") else "342e8he8eenu32329h293he293e23ec2ec98uc93h49cbf984arqy8940vryq34r")
if not SECRET_KEY:
    raise RuntimeError("SECRET_KEY must be set")
ALGORITHM = "HS256"

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="auth/token")

class UserCreate(BaseModel):
    username: str
    email: EmailStr
    password: str
    role: str = "student"  # 'teacher' or 'student'

class UserLogin(BaseModel):
    username: str
    password: str

class UserResponse(BaseModel):
    id: uuid.UUID
    username: str
    email: str
    role: str
    unique_id: str
    is_active: bool
    profile_picture_url: str | None = None

class Token(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

db_dependency = Annotated[Session, Depends(get_db)]

async def get_current_user(request: Request, db: db_dependency):
    token = request.cookies.get("clarix_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        raw_id = payload.get("id")
        if username is None or raw_id is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
        try:
            user_id = uuid.UUID(str(raw_id))
        except ValueError:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

        user = db.query(Users).filter(Users.id == user_id).first()
        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
        return user
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

async def get_current_teacher(request: Request, db: db_dependency):
    user = await get_current_user(request, db)
    if user.role != "teacher":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Teacher access required")
    return user

async def get_current_student(request: Request, db: db_dependency):
    user = await get_current_user(request, db)
    if user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Student access required")
    return user

def authenticate_user(username: str, password: str, db: Session):
    from sqlalchemy import func, or_
    identifier = username.strip()
    user = db.query(Users).filter(
        or_(Users.username == identifier, func.lower(Users.email) == identifier.lower())
    ).first()
    if not user:
        return False
    if not bcrypt.checkpw(password.encode('utf-8'), user.hashed_password.encode('utf-8')):
        return False
    return user

def create_access_token(username: str, user_id: uuid.UUID, role: str, expires_delta: timedelta):
    encode = {'sub': username, 'id': str(user_id), 'role': role}
    expires = datetime.utcnow() + expires_delta
    encode.update({'exp': expires})
    return jwt.encode(encode, SECRET_KEY, algorithm=ALGORITHM)


# this is the route for signin
@router.post("/signup", status_code=status.HTTP_201_CREATED)
async def create_user(db: db_dependency, create_user_request: UserCreate):
    # Check if username already exists
    existing_user = db.query(Users).filter(Users.username == create_user_request.username).first()
    if existing_user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username already exists")

    # Check if email already exists
    existing_email = db.query(Users).filter(Users.email == create_user_request.email).first()
    if existing_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email already exists")

    hashed_password = bcrypt.hashpw(create_user_request.password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
    create_user_model = Users(
        username=create_user_request.username,
        email=create_user_request.email,
        hashed_password=hashed_password,
        role=create_user_request.role,
    )

    db.add(create_user_model)
    db.commit()
    db.refresh(create_user_model)

    return {
        "message": "User created successfully",
        "user": {
            "id": create_user_model.id,
            "username": create_user_model.username,
            "email": create_user_model.email,
            "role": create_user_model.role,
            "unique_id": create_user_model.unique_id
        }
    }


# this is the route for login
@router.post("/login", response_model=Token)
async def login_for_access_token(login_request: UserLogin,
                                  db: db_dependency, response: Response):
    print("do pring statements not work over here")
    user = authenticate_user(login_request.username, login_request.password, db)
    print("we got an user here",user)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Could not validate user.")
    token = create_access_token(user.username, user.id, user.role, timedelta(minutes=20))

    response.set_cookie(key="clarix_token", value=token, httponly=True, max_age=1200, samesite="lax")

    return {
        'access_token': token,
        'token_type': 'bearer',
        'user': {
            'id': user.id,
            'username': user.username,
            'email': user.email,
            'role': user.role,
            'unique_id': user.unique_id,
            'is_active': user.is_active
        }
    }

RESET_TOKEN_MINUTES = 30
MIN_PASSWORD_LENGTH = 8
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


def _password_fingerprint(user: Users) -> str:
    """Changes whenever the password changes, so a reset link stops working once it has been used."""
    return hashlib.sha256(user.hashed_password.encode("utf-8")).hexdigest()[:16]


def create_reset_token(user: Users) -> str:
    claims = {
        "sub": str(user.id),
        "purpose": "password_reset",
        "pw": _password_fingerprint(user),
        "exp": datetime.utcnow() + timedelta(minutes=RESET_TOKEN_MINUTES),
    }
    return jwt.encode(claims, SECRET_KEY, algorithm=ALGORITHM)


def _send_via_smtp(to_email: str, subject: str, body: str) -> None:
    """Plain SMTP, e.g. a Gmail account with an app password: no domain needed."""
    import smtplib
    from email.message import EmailMessage

    user = os.getenv("SMTP_USER")
    message = EmailMessage()
    message["From"] = os.getenv("EMAIL_FROM") or f"Clarix <{user}>"
    message["To"] = to_email
    message["Subject"] = subject
    message.set_content(body)
    with smtplib.SMTP(os.getenv("SMTP_HOST", "smtp.gmail.com"), int(os.getenv("SMTP_PORT", "587")), timeout=15) as server:
        server.starttls()
        server.login(user, os.getenv("SMTP_PASSWORD", ""))
        server.send_message(message)


def _send_reset_email(to_email: str, link: str) -> None:
    if os.getenv("SMTP_USER"):
        try:
            _send_via_smtp(
                to_email,
                "Reset your Clarix password",
                f"Use this link to choose a new password. It works for {RESET_TOKEN_MINUTES} minutes and once only.\n\n{link}\n\nIf you did not ask for this, ignore this email.",
            )
        except Exception as e:
            print(f"[Auth] Could not send password reset email over SMTP: {e}")
        return
    api_key = os.getenv("RESEND_API_KEY")
    if not api_key:
        # Local development only: show the link in the server console. Never on Vercel.
        if not os.getenv("VERCEL"):
            print(f"[Auth] Password reset link for {to_email}: {link}")
        else:
            print("[Auth] RESEND_API_KEY is not set; password reset email not sent")
        return
    try:
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "from": os.getenv("EMAIL_FROM", "Clarix <onboarding@resend.dev>"),
                "to": [to_email],
                "subject": "Reset your Clarix password",
                "text": f"Use this link to choose a new password. It works for {RESET_TOKEN_MINUTES} minutes and once only.\n\n{link}\n\nIf you did not ask for this, ignore this email.",
            },
            timeout=15.0,
        )
        if response.status_code >= 400:
            # Resend explains the problem in the body, e.g. testing senders may only mail the account owner.
            print(f"[Auth] Resend refused the password reset email ({response.status_code}): {response.text}")
    except Exception as e:
        print(f"[Auth] Could not send password reset email: {e}")


@router.post("/forgot-password")
async def forgot_password(data: ForgotPasswordRequest, db: db_dependency):
    """Always answers the same way, so it cannot be used to find out which emails have accounts."""
    user = db.query(Users).filter(Users.email == data.email).first()
    if user and user.is_active:
        _send_reset_email(user.email, f"{FRONTEND_URL}/reset-password?token={create_reset_token(user)}")
    return {"message": "If an account exists for that email, a reset link has been sent."}


@router.post("/reset-password")
async def reset_password(data: ResetPasswordRequest, db: db_dependency):
    invalid = HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This reset link is invalid or has expired.")
    if len(data.new_password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail=f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    try:
        claims = jwt.decode(data.token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise invalid
    if claims.get("purpose") != "password_reset":
        raise invalid
    try:
        user_id = uuid.UUID(str(claims.get("sub")))
    except ValueError:
        raise invalid
    user = db.query(Users).filter(Users.id == user_id).first()
    if not user or claims.get("pw") != _password_fingerprint(user):
        raise invalid
    user.hashed_password = bcrypt.hashpw(data.new_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
    db.commit()
    return {"message": "Password updated. You can sign in now."}


# this is the route for gettin current user
@router.get("/me")
async def get_me(user: dict = Depends(get_current_user)):
    return {
        'id': user.id,
        'username': user.username,
        'email': user.email,
        'role': user.role,
        'unique_id': user.unique_id,
        'is_active': user.is_active,
        'profile_picture_url': user.profile_picture_url
    }
