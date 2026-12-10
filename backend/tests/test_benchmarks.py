import json
import os
import subprocess
import sys
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.benchmark_worker import claim, finish
from app.db.benchmarks import Job, now, transaction
from app.main import app
from app.schemas.benchmark import Snapshot

ROOT = Path(__file__).resolve().parents[2]
client = TestClient(app)
DB = bool(os.getenv("LOADSTREAM_DATABASE_URL") and os.getenv("LOADSTREAM_LOCAL_MODE") == "1")
CLI = ROOT / "frontend/.benchmark/engine/cli.js"
CONFIG = {
    "version": 1, "primary": "first",
    "servers": [{
        "id": "first", "name": "First", "region": "local", "cpuCores": 4, "memoryGb": 8,
        "maxConcurrent": 1, "weight": 2, "baseLatencyMs": 10, "status": "healthy",
    }],
    "workload": {
        "totalRequests": 8, "requestsPerSecond": 40, "concurrentUsers": 4, "pattern": "spike",
        "complexity": "mixed", "seed": 0, "timeoutMs": 200,
    },
    "policies": ["round_robin", "random"], "incidents": [{"time": 70, "type": "failure", "server": "first"}],
}


def test_health_and_validation():
    assert client.get("/api/health").json() == {
        "status": "healthy", "service": "LoadStream Backend", "version": "1.0.0",
    }
    assert client.post("/api/v1/runs", json={}).status_code == 422
    assert client.post("/api/v1/runs", content=b"x" * 10_000_001).status_code == 413
    response = client.options("/api/health", headers={
        "Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET",
    })
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


def test_model_artifact_readiness(tmp_path, monkeypatch):
    from app.model_artifact import model_version
    artifact = tmp_path / "model.json"
    monkeypatch.setenv("LOADSTREAM_MODEL_PATH", str(artifact))
    assert model_version() is None
    artifact.write_text("{broken")
    assert model_version() is None
    artifact.write_text(json.dumps({"format": "loadstream-ppo-linear-v1", "version": "test", "weights": [0] * 5}))
    assert model_version() == "test"


def run_snapshot():
    completed = subprocess.run(["node", str(CLI)], input=json.dumps(CONFIG), text=True, capture_output=True, check=True)
    return Snapshot.model_validate_json(completed.stdout)


@pytest.mark.skipif(not DB, reason="Disposable PostgreSQL is required")
def test_remote_duplicate_lease_recovery_and_cancel():
    assert client.get("/api/ready").status_code == 200
    key = str(uuid4())
    headers = {"Idempotency-Key": key}
    for _ in range(2):
        response = client.post("/api/v1/runs", json=CONFIG, headers=headers)
        assert response.status_code == 202, response.text
        assert response.json()["id"] == key
    crashed = subprocess.run([
        sys.executable, "-c",
        "import os; from app.benchmark_worker import claim; job = claim(); "
        "print(job[0], job[1], flush=True); os._exit(23)",
    ], text=True, capture_output=True, check=False)
    assert crashed.returncode == 23, crashed.stderr
    first = crashed.stdout.strip().split()
    assert first[0] == key
    with transaction() as session:
        session.get(Job, key).expires_at = now() - timedelta(seconds=1)
    second = claim()
    assert second[0] == key and second[1] != first[1]
    snapshot = run_snapshot()
    finish(key, first[1], snapshot)
    assert client.get(f"/api/v1/runs/{key}").json()["status"] == "running"
    finish(key, second[1], snapshot)
    finish(key, second[1], snapshot)
    assert client.get(f"/api/v1/runs/{key}").json()["status"] == "completed"
    assert len(client.get(f"/api/v1/runs/{key}/results").json()["results"]) == 2
    batch = client.get(f"/api/v1/runs/{key}/events?limit=2").json()
    assert batch["next_cursor"] == 2
    assert client.get(f"/api/v1/runs/{key}/events?cursor=2").json()["items"][0]["sequence"] == 3
    cancelled = client.post("/api/v1/runs", json=CONFIG).json()["id"]
    attempt = claim()
    assert attempt[0] == cancelled
    assert client.post(f"/api/v1/runs/{cancelled}/cancel").json()["status"] == "cancelled"
    finish(cancelled, attempt[1], snapshot)
    assert client.post(f"/api/v1/runs/{cancelled}/cancel").json()["status"] == "cancelled"


@pytest.mark.skipif(not DB, reason="Disposable PostgreSQL is required")
def test_browser_import_round_trip():
    key = str(uuid4())
    snapshot = run_snapshot()
    data = {"id": key, "date": "2026-01-01", "config": CONFIG, "snapshot": snapshot.model_dump()}
    for _ in range(2):
        response = client.post("/api/v1/run-imports", json=data)
        assert response.status_code == 201, response.text
        assert response.json()["mode"] == "browser"
    with TestClient(app) as reopened:
        assert reopened.get(f"/api/v1/runs/{key}").json()["config"]["incidents"] == CONFIG["incidents"]
        assert len(reopened.get(f"/api/v1/runs/{key}/events").json()["items"]) == len(snapshot.events)
