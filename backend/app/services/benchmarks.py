from collections import Counter
from datetime import timedelta
from math import ceil, isclose, sqrt
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from app.db.benchmarks import Job, PolicyResult, Run, RunEvent, now
from app.schemas.benchmark import VERSION

METRICS = {
    "successRate": "Successful / arrived (fraction)",
    "throughput": "Successful per second from time zero through final terminal event (requests/s)",
    "median": "Nearest-rank median successful arrival-to-terminal latency (ms)",
    "p95": "Nearest-rank 95th percentile successful arrival-to-terminal latency (ms)",
    "queueWait": "Mean queued time over all arrivals, including zero waits (ms)",
    "imbalance": "Coefficient of variation of routes per service slot",
}
RETENTION = timedelta(days=30)


def serialize(run):
    return {key: getattr(run, key) for key in (
        "id", "status", "mode", "config", "engine_version", "created_at", "updated_at", "error"
    )}


def get_run(session, run_id, lock=False):
    query = select(Run).where(Run.id == run_id, Run.owner == "local")
    run = session.scalar(query.with_for_update() if lock else query)
    if run is None:
        raise HTTPException(404, detail="Run does not exist")
    return run


def create(session, config, run_id=None, mode="remote"):
    config = config.model_dump()
    run_id = run_id or str(uuid4())
    statement = insert(Run).values(
        id=run_id, owner="local", config=config, seed=str(config["workload"]["seed"]),
        schema_version=1, engine_version=VERSION, mode=mode,
        status="queued" if mode == "remote" else "completed",
    ).on_conflict_do_nothing().returning(Run.id)
    created = session.scalar(statement)
    run = get_run(session, run_id)
    if run.mode != mode or run.config != config:
        raise HTTPException(409, detail="Run ID already belongs to a different submission")
    if created and mode == "remote":
        session.add(Job(run_id=run.id))
    return run, bool(created)


def validate_snapshot(config, snapshot):
    total = config["workload"]["totalRequests"]
    expected = set(range(1, total + 1))
    results = {item.policy: item for item in snapshot.results}
    if len(results) != len(snapshot.results) or set(results) != set(config["policies"]):
        raise ValueError("Snapshot must contain exactly one result per selected policy")
    previous_time = -1
    arrivals = {policy: {} for policy in results}
    terminals = {policy: {} for policy in results}
    slots = {item["id"]: item["maxConcurrent"] for item in config["servers"]}
    routed = {policy: Counter() for policy in results}
    for sequence, event in enumerate(snapshot.events, 1):
        if event.sequence != sequence or event.time < previous_time or event.policy not in results:
            raise ValueError("Events must be sequential and ordered by time")
        if event.server is not None and event.server not in slots:
            raise ValueError("Event references an unknown server")
        previous_time = event.time
        if event.type == "route":
            if event.server is None:
                raise ValueError("Route event requires a server")
            routed[event.policy][event.server] += 1
        if event.type == "arrival":
            if event.request in arrivals[event.policy]:
                raise ValueError("Duplicate arrival")
            arrivals[event.policy][event.request] = event.time
        if event.type == "terminal":
            arrival = arrivals[event.policy].get(event.request)
            if (arrival is None or event.request in terminals[event.policy] or not event.outcome
                    or event.latency != event.time - arrival or event.latency > config["workload"]["timeoutMs"]):
                raise ValueError("Invalid terminal event")
            terminals[event.policy][event.request] = event
    reference = arrivals[config["policies"][0]]
    for policy, result in results.items():
        events = terminals[policy]
        if set(events) != expected or arrivals[policy] != reference or set(reference) != expected:
            raise ValueError("Every policy must account for the same arrival schedule")
        counts = Counter(event.outcome for event in events.values())
        latency = sorted(event.latency for event in events.values() if event.outcome == "success")
        last = max(event.time for event in events.values())
        for outcome, count in result.counts.model_dump().items():
            if counts[outcome] != count:
                raise ValueError("Outcome count does not match terminal events")
        server_rows = {item.id: item for item in result.servers}
        if set(server_rows) != set(slots) or len(server_rows) != len(result.servers):
            raise ValueError("Summary servers must match the topology")
        densities = []
        for server, capacity in slots.items():
            row = server_rows[server]
            count = routed[policy][server]
            density = count / capacity
            if row.routed != count or not isclose(row.routesPerSlot, density):
                raise ValueError("Server totals do not match route events")
            densities.append(density)
        mean = sum(densities) / len(densities)
        imbalance = sqrt(sum((density - mean) ** 2 for density in densities) / len(densities)) / mean if mean else 0
        metrics = [
            (result.imbalance, imbalance),
            (result.successRate, counts["success"] / total),
            (result.throughput, counts["success"] * 1000 / max(1, last)),
            (result.queueWait, sum(event.queueWait or 0 for event in events.values()) / total),
            (result.median, latency[ceil(len(latency) * .5) - 1] if latency else None),
            (result.p95, latency[ceil(len(latency) * .95) - 1] if latency else None),
        ]
        if any(a != b and (a is None or b is None or not isclose(a, b)) for a, b in metrics):
            raise ValueError("Summary metrics do not match events")


def store_snapshot(session, run, snapshot):
    validate_snapshot(run.config, snapshot)
    session.add_all(PolicyResult(
        run_id=run.id, policy=item.policy, policy_version=VERSION, model_version=item.modelVersion, payload=item.model_dump(),
    ) for item in snapshot.results)
    session.add_all(RunEvent(
        run_id=run.id, sequence=item.sequence, time=item.time, type=item.type, policy=item.policy,
        request=item.request, server=item.server, payload=item.model_dump(exclude_none=True),
    ) for item in snapshot.events)
    run.status = "completed"
    run.updated_at = now()


def purge_events(session):
    expired = select(Run.id).where(Run.status == "completed", Run.updated_at < now() - RETENTION)
    session.execute(delete(RunEvent).where(RunEvent.run_id.in_(expired)))
