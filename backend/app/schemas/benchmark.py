from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

VERSION = "1.0.0"
MAX_EVENTS = 45000
Policy = Literal["no_balancer", "round_robin", "random", "least_connections", "weighted_round_robin", "ppo", "trained_ppo"]
Identifier = Annotated[str, Field(min_length=1, max_length=40)]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Workload(Contract):
    totalRequests: int = Field(ge=1, le=1000)
    requestsPerSecond: int = Field(ge=1, le=1000)
    concurrentUsers: int = Field(ge=1, le=1000)
    pattern: Literal["constant", "spike", "burst", "random", "ramp_up"]
    complexity: Literal["mixed", "light", "medium", "heavy"]
    seed: int = Field(ge=0, le=4294967295)
    timeoutMs: int = Field(ge=1, le=60000)


class Server(Contract):
    id: Identifier
    name: Identifier
    region: Identifier
    cpuCores: int = Field(ge=1, le=256)
    memoryGb: int = Field(ge=1, le=4096)
    maxConcurrent: int = Field(ge=1, le=100)
    weight: int = Field(ge=1, le=256)
    baseLatencyMs: int = Field(ge=0, le=60000)
    status: Literal["healthy", "degraded", "offline"]
    isManualFailed: bool = False


class Incident(Contract):
    time: int = Field(ge=0, le=10000000)
    server: Identifier
    type: Literal["failure", "recovery"]


class RunConfig(Contract):
    version: Literal[1]
    workload: Workload
    servers: list[Server] = Field(min_length=1, max_length=12)
    primary: Identifier
    policies: list[Policy] = Field(min_length=1, max_length=7)
    incidents: list[Incident] = Field(max_length=100)

    @model_validator(mode="after")
    def validate_references(self):
        ids = {server.id for server in self.servers}
        if len(ids) != len(self.servers):
            raise ValueError("Server IDs must be unique")
        if self.primary not in ids or any(item.server not in ids for item in self.incidents):
            raise ValueError("Primary and incident server IDs must reference the topology")
        if len(set(self.policies)) != len(self.policies):
            raise ValueError("Policies must be unique")
        return self


class Event(Contract):
    sequence: int = Field(ge=1)
    time: int = Field(ge=0)
    policy: Policy
    type: Literal["arrival", "route", "queue", "start", "terminal", "failure", "recovery", "spike", "saturation"]
    request: int | None = Field(default=None, ge=1)
    server: Identifier | None = None
    outcome: Literal["success", "timeout", "overloaded", "server_failed"] | None = None
    queueWait: int | None = Field(default=None, ge=0)
    serviceTime: int | None = Field(default=None, ge=0)
    latency: int | None = Field(default=None, ge=0)
    modelVersion: str | None = Field(default=None, max_length=64)
    rationale: str | None = Field(default=None, max_length=200)


class Counts(Contract):
    success: int = Field(ge=0)
    timeout: int = Field(ge=0)
    overloaded: int = Field(ge=0)
    server_failed: int = Field(ge=0)


class ServerSummary(Contract):
    id: Identifier
    routed: int = Field(ge=0)
    routesPerSlot: float = Field(ge=0)


class Result(Contract):
    policy: Policy
    modelVersion: str | None = Field(default=None, max_length=64)
    counts: Counts
    servers: list[ServerSummary] = Field(max_length=12)
    successRate: float = Field(ge=0, le=1)
    throughput: float = Field(ge=0)
    median: int | None = Field(ge=0)
    p95: int | None = Field(ge=0)
    queueWait: float = Field(ge=0)
    imbalance: float = Field(ge=0)


class Snapshot(Contract):
    engineVersion: Literal["1.0.0"]
    events: list[Event] = Field(max_length=MAX_EVENTS)
    results: list[Result] = Field(min_length=1, max_length=7)


class RunImport(Contract):
    id: UUID
    date: str = Field(max_length=40)
    config: RunConfig
    snapshot: Snapshot



class RunResponse(Contract):
    id: UUID
    status: Literal["queued", "running", "completed", "cancelled", "failed"]
    mode: Literal["remote", "browser"]
    config: RunConfig
    engine_version: str
    created_at: datetime
    updated_at: datetime
    error: str | None


class RunPage(Contract):
    items: list[RunResponse]
    next_cursor: UUID | None


class EventPage(Contract):
    items: list[Event]
    next_cursor: int | None
    replay_available: bool


class ResultsResponse(Contract):
    results: list[Result]
    definitions: dict[str, str]
