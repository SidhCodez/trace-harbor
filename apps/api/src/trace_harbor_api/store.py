"""Durable owner-scoped metadata and atomic JSON read-model snapshots."""

import threading
import time
from pathlib import Path
from typing import Any

from sqlalchemy import JSON, Float, ForeignKey, String, create_engine, delete, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    login: Mapped[str] = mapped_column(String(100))
    avatar: Mapped[str | None] = mapped_column(String(600), nullable=True)
    provider: Mapped[str] = mapped_column(String(20))
    token: Mapped[str | None] = mapped_column(String, nullable=True)


class LoginSession(Base):
    __tablename__ = "sessions"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    expires: Mapped[float] = mapped_column(Float)


class OAuthState(Base):
    __tablename__ = "oauth_states"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires: Mapped[float] = mapped_column(Float)

    verifier: Mapped[str] = mapped_column(String(100))


class DailyUsage(Base):
    __tablename__ = "daily_usage"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    count: Mapped[int] = mapped_column(default=0)


class Repository(Base):
    __tablename__ = "repositories"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    url: Mapped[str] = mapped_column(String(300))
    name: Mapped[str] = mapped_column(String(210))
    snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)


class JobRecord(Base):
    __tablename__ = "jobs"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    repo_id: Mapped[str] = mapped_column(ForeignKey("repositories.id"), index=True)
    state: Mapped[str] = mapped_column(String(20), index=True)
    created: Mapped[float] = mapped_column(Float)
    data: Mapped[dict[str, Any]] = mapped_column(JSON)


class Store:
    def __init__(self, url: str) -> None:
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        options: dict[str, Any] = {"pool_pre_ping": True, "hide_parameters": True}
        if url.startswith("sqlite"):
            options["connect_args"] = {"check_same_thread": False}
            if ":memory:" in url:
                options["poolclass"] = StaticPool
            else:
                path = url.split("///", 1)[-1]
                Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.engine: Engine = create_engine(url, **options)
        self.sessions = sessionmaker(self.engine, expire_on_commit=False)
        self.lock = threading.RLock()

    def initialize(self) -> None:
        Base.metadata.create_all(self.engine)
        with self.sessions.begin() as db:
            # Running subprocesses cannot survive a server restart; queued work can.
            running = db.scalars(select(JobRecord).where(JobRecord.state == "running")).all()
            for job in running:
                data = dict(job.data)
                data["state"] = "failed"
                data["finishedAt"] = iso_now()
                data["error"] = {
                    "code": "WORKER_RESTARTED",
                    "message": "The analysis worker restarted before this job finished.",
                    "hint": "Retry the analysis.",
                }
                data["steps"] = [
                    {**step, "state": "failed" if step["state"] == "active" else step["state"]}
                    for step in data["steps"]
                ]
                job.state = "failed"
                job.data = data
            db.execute(delete(LoginSession).where(LoginSession.expires < time.time()))
            db.execute(delete(OAuthState).where(OAuthState.expires < time.time()))

    def session(self) -> Session:
        return self.sessions()


def iso_now() -> str:
    from datetime import UTC, datetime

    return datetime.now(UTC).isoformat()
