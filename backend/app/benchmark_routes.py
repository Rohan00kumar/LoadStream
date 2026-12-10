import os
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Query
from sqlalchemy import func, select, text, tuple_
from sqlalchemy.exc import SQLAlchemyError

from app.db.benchmarks import Job, PolicyResult, Run, RunEvent, engine, LOCAL_MODE, now, transaction
from app.benchmark_telemetry import error_counts
from app.model_artifact import model_version
from app.schemas.benchmark import EventPage, ResultsResponse, RunConfig, RunImport, RunPage, RunResponse, VERSION
from app.services.benchmarks import METRICS, RETENTION, create, get_run, serialize, store_snapshot

router = APIRouter()
REMOTE = os.getenv("LOADSTREAM_REMOTE_EXECUTION") == "1"


def require_storage():
    if not LOCAL_MODE:
        raise HTTPException(403, detail="Run storage requires explicitly configured single-user local mode")
    if engine is None:
        raise HTTPException(503, detail="No benchmark database configured")


@router.get("/api/health")
def health():
    return {"status": "healthy", "service": "LoadStream Backend", "version": VERSION}


@router.get("/api/ready")
def ready():
    if engine is not None:
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1 FROM simulation_runs LIMIT 1"))
        except SQLAlchemyError as error:
            raise HTTPException(503, detail="Benchmark database is unavailable or migrations are pending") from error
    elif LOCAL_MODE:
        raise HTTPException(503, detail="No benchmark database configured")
    return {"status": "ready"}


@router.get("/api/v1/capabilities")
def capabilities():
    persistence = LOCAL_MODE and engine is not None
    trained_version = model_version() if persistence and REMOTE else None
    return {
        "persistence": persistence, "remote_execution": persistence and REMOTE,
        "event_streaming": False, "trained_ppo": bool(trained_version), "model_version": trained_version, "engine_versions": [VERSION],
    }


@router.post("/api/v1/runs", status_code=202, response_model=RunResponse)
def queue(config: RunConfig, idempotency_key: UUID | None = Header(default=None)):
    require_storage()
    if not REMOTE:
        raise HTTPException(503, detail="Remote execution is disabled")
    if "trained_ppo" in config.policies and not model_version():
        raise HTTPException(422, detail="A compatible trained PPO artifact is unavailable")
    with transaction() as session:
        run, _ = create(session, config, str(idempotency_key) if idempotency_key else None)
        return serialize(run)


@router.get("/api/v1/runs", response_model=RunPage)
def list_runs(cursor: UUID | None = None, limit: int = Query(25, ge=1, le=100)):
    """List local runs newest first with the last returned run ID as the exclusive cursor."""
    require_storage()
    with transaction() as session:
        query = select(Run).where(Run.owner == "local").order_by(Run.created_at.desc(), Run.id.desc()).limit(limit + 1)
        if cursor:
            previous = get_run(session, str(cursor))
            query = query.where(tuple_(Run.created_at, Run.id) < (previous.created_at, previous.id))
        runs = list(session.scalars(query))
        return {"items": [serialize(run) for run in runs[:limit]], "next_cursor": runs[limit - 1].id if len(runs) > limit else None}


@router.get("/api/v1/runs/{run_id}", response_model=RunResponse)
def detail(run_id: UUID):
    require_storage()
    with transaction() as session:
        return serialize(get_run(session, str(run_id)))


@router.get("/api/v1/runs/{run_id}/results", response_model=ResultsResponse)
def results(run_id: UUID):
    require_storage()
    with transaction() as session:
        run = get_run(session, str(run_id))
        rows = session.scalars(select(PolicyResult).where(PolicyResult.run_id == run.id))
        by_policy = {row.policy: row.payload for row in rows}
        return {"results": [by_policy[policy] for policy in run.config["policies"] if policy in by_policy], "definitions": METRICS}


@router.get("/api/v1/runs/{run_id}/events", response_model=EventPage, response_model_exclude_unset=True)
def events(run_id: UUID, cursor: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=1000)):
    """Replay events after the exclusive sequence cursor, starting at zero."""
    require_storage()
    with transaction() as session:
        run = get_run(session, str(run_id))
        if run.updated_at < now() - RETENTION:
            return {"items": [], "next_cursor": None, "replay_available": False}
        rows = list(session.scalars(select(RunEvent).where(
            RunEvent.run_id == run.id, RunEvent.sequence > cursor
        ).order_by(RunEvent.sequence).limit(limit + 1)))
        return {
            "items": [row.payload for row in rows[:limit]],
            "next_cursor": rows[limit - 1].sequence if len(rows) > limit else None,
            "replay_available": run.status == "completed",
        }


@router.post("/api/v1/runs/{run_id}/cancel", response_model=RunResponse)
def cancel(run_id: UUID):
    require_storage()
    with transaction() as session:
        job = session.get(Job, str(run_id), with_for_update=True)
        run = get_run(session, str(run_id), lock=True)
        if run.status in ("queued", "running"):
            run.status = "cancelled"
            if job:
                job.state = "cancelled"
                job.lease = None
                job.expires_at = None
        return serialize(run)


@router.post("/api/v1/run-imports", status_code=201, response_model=RunResponse)
def import_run(data: RunImport):
    require_storage()
    try:
        with transaction() as session:
            run, created = create(session, data.config, str(data.id), mode="browser")
            if created:
                store_snapshot(session, run, data.snapshot)
            else:
                rows = session.scalars(select(PolicyResult).where(PolicyResult.run_id == run.id))
                stored = {row.policy: row.payload for row in rows}
                if stored != {item.policy: item.model_dump() for item in data.snapshot.results}:
                    raise HTTPException(409, detail="Import ID already belongs to a different snapshot")
            return serialize(run)
    except ValueError as error:
        raise HTTPException(422, detail=str(error)) from error


@router.get("/api/v1/operations")
def operations():
    require_storage()
    with transaction() as session:
        states = dict(session.execute(select(Job.state, func.count()).group_by(Job.state)).all())
        retries = session.scalar(select(func.coalesce(func.sum(func.greatest(Job.attempts - 1, 0)), 0)))
        return {"queue_depth": states.get("queued", 0), "jobs": states, "retries": retries, "api_errors_since_start": error_counts()}
