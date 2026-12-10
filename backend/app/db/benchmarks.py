import os
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy import (
    CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, create_engine,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

DATABASE_URL = os.getenv("LOADSTREAM_DATABASE_URL")
LOCAL_MODE = os.getenv("LOADSTREAM_LOCAL_MODE") == "1"
engine = create_engine(DATABASE_URL, pool_pre_ping=True) if DATABASE_URL else None
Session = sessionmaker(bind=engine, expire_on_commit=False)


def now():
    return datetime.now(UTC)


@contextmanager
def transaction():
    with Session.begin() as session:
        yield session


class Base(DeclarativeBase):
    pass


class Run(Base):
    __tablename__ = "simulation_runs"
    __table_args__ = (
        CheckConstraint("status in ('queued','running','completed','cancelled','failed')"),
        CheckConstraint("mode in ('remote','browser')"),
        Index("ix_runs_recent", "owner", "created_at", "id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner: Mapped[str] = mapped_column(String(40), default="local")
    status: Mapped[str] = mapped_column(String(12))
    mode: Mapped[str] = mapped_column(String(12))
    config: Mapped[dict] = mapped_column(JSONB)
    seed: Mapped[int] = mapped_column(String(10))
    schema_version: Mapped[int] = mapped_column(Integer)
    engine_version: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
    error: Mapped[str | None] = mapped_column(String(500))


class PolicyResult(Base):
    __tablename__ = "run_policy_results"
    run_id: Mapped[str] = mapped_column(ForeignKey("simulation_runs.id", ondelete="CASCADE"), primary_key=True)
    policy: Mapped[str] = mapped_column(String(32), primary_key=True)
    policy_version: Mapped[str] = mapped_column(String(32))
    model_version: Mapped[str | None] = mapped_column(String(64))
    payload: Mapped[dict] = mapped_column(JSONB)


class RunEvent(Base):
    __tablename__ = "run_events"
    run_id: Mapped[str] = mapped_column(ForeignKey("simulation_runs.id", ondelete="CASCADE"), primary_key=True)
    sequence: Mapped[int] = mapped_column(Integer, primary_key=True)
    time: Mapped[int] = mapped_column(Integer)
    policy: Mapped[str] = mapped_column(String(32))
    type: Mapped[str] = mapped_column(String(32))
    request: Mapped[int | None] = mapped_column(Integer)
    server: Mapped[str | None] = mapped_column(String(40))
    payload: Mapped[dict] = mapped_column(JSONB)


class Job(Base):
    __tablename__ = "run_jobs"
    __table_args__ = (
        CheckConstraint("state in ('queued','running','completed','cancelled','failed')"),
        Index("ix_jobs_ready", "state", "available_at"),
    )
    run_id: Mapped[str] = mapped_column(ForeignKey("simulation_runs.id", ondelete="CASCADE"), primary_key=True)
    state: Mapped[str] = mapped_column(String(12), default="queued")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    lease: Mapped[str | None] = mapped_column(String(36))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_failure: Mapped[str | None] = mapped_column(Text)
