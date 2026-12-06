from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from dotenv import load_dotenv
import os
load_dotenv()

SQLALCHEMY_DATABASE_URL = os.getenv("DATABASE_URL")
if not SQLALCHEMY_DATABASE_URL:
    raise RuntimeError("DATABASE_URL must be set (use the Supabase Postgres connection string)")

_engine_options = {}
if not SQLALCHEMY_DATABASE_URL.startswith("sqlite"):
    _engine_options["pool_pre_ping"] = True   # drop connections the database has closed
    if os.getenv("VERCEL"):
        # Serverless instances come and go; let Supabase's pooler do the pooling instead of holding connections here.
        from sqlalchemy.pool import NullPool
        _engine_options["poolclass"] = NullPool

engine = create_engine(SQLALCHEMY_DATABASE_URL, **_engine_options)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
