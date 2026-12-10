import json
import logging
import os
import subprocess
import time
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from sqlalchemy import and_, or_, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.benchmarks import Job, Run, engine, now, transaction
from app.schemas.benchmark import Snapshot
from app.services.benchmarks import purge_events, store_snapshot

log = logging.getLogger("loadstream.worker")
LEASE = timedelta(seconds=90)
MAX_ATTEMPTS = 3
CLI = Path(__file__).resolve().parents[2] / "frontend/.benchmark/engine/cli.js"


def claim():
    with transaction() as session:
        instant = now()
        job = session.scalar(select(Job).where(or_(
            and_(Job.state == "queued", Job.available_at <= instant),
            and_(Job.state == "running", Job.expires_at <= instant),
        )).order_by(Job.available_at, Job.run_id).limit(1).with_for_update(skip_locked=True))
        if not job:
            return None
        run = session.get(Run, job.run_id, with_for_update=True)
        if job.attempts >= MAX_ATTEMPTS:
            job.state = run.status = "failed"
            run.error = job.last_failure = "Worker lease expired after the final attempt"
            job.lease = job.expires_at = None
            log.error("benchmark_failed run_id=%s attempts=%d", run.id, job.attempts)
            return None
        job.lease = str(uuid4())
        job.expires_at = instant + LEASE
        job.attempts += 1
        run.status = job.state = "running"
        return run.id, job.lease, run.config


def still_owned(run_id, lease):
    with transaction() as session:
        job = session.get(Job, run_id)
        return job and job.state == "running" and job.lease == lease and job.expires_at > now()


def finish(run_id, lease, snapshot=None, error=None):
    with transaction() as session:
        job = session.get(Job, run_id, with_for_update=True)
        if not job or job.lease != lease or job.state != "running" or job.expires_at <= now():
            return
        run = session.get(Run, run_id, with_for_update=True)
        job.lease = job.expires_at = None
        if snapshot is not None:
            store_snapshot(session, run, snapshot)
            job.state = "completed"
        else:
            job.last_failure = error[:500]
            run.status = job.state = "queued" if job.attempts < MAX_ATTEMPTS else "failed"
            job.available_at = now() + timedelta(seconds=2 ** job.attempts)
            if run.status == "failed":
                run.error = job.last_failure
            log.warning("benchmark_attempt_failed run_id=%s attempt=%d state=%s", run_id, job.attempts, job.state)


def execute(run_id, lease, config):
    start = time.monotonic()
    try:
        with subprocess.Popen(
            ["node", str(CLI)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        ) as process:
            try:
                payload = json.dumps(config).encode()
                while True:
                    try:
                        output, _ = process.communicate(payload, timeout=1)
                        break
                    except subprocess.TimeoutExpired:
                        payload = None
                        if not still_owned(run_id, lease):
                            return
                        if time.monotonic() - start >= 60:
                            raise TimeoutError("Simulator exceeded its execution budget")
                if process.returncode:
                    raise RuntimeError("Simulator process returned an error")
            finally:
                if process.poll() is None:
                    process.kill()
                    process.communicate()
        finish(run_id, lease, Snapshot.model_validate_json(output))
        log.info("benchmark_execution_finished run_id=%s duration_seconds=%.3f", run_id, time.monotonic() - start)
    except (RuntimeError, TimeoutError, ValueError, OSError) as error:
        finish(run_id, lease, error=str(error))


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if engine is None or os.getenv("LOADSTREAM_REMOTE_EXECUTION") != "1":
        raise SystemExit("Configure PostgreSQL and enable LOADSTREAM_REMOTE_EXECUTION")
    if not CLI.is_file():
        raise SystemExit("Compile frontend/tsconfig.benchmark.json before starting the worker")
    cleanup = 0.0
    while True:
        try:
            if time.monotonic() >= cleanup:
                with transaction() as session:
                    purge_events(session)
                cleanup = time.monotonic() + 3600
            job = claim()
            if job:
                execute(*job)
                continue
        except SQLAlchemyError:
            log.exception("benchmark_worker_database_error")
        time.sleep(1)


if __name__ == "__main__":
    main()
