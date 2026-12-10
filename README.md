# LoadStream

LoadStream benchmarks routing policies against the same synthetic traffic and incident schedule. The Arena shows requests moving through arrival, routing, service, queues, and terminal outcomes. Scenarios contains runnable presets, Runs contains saved benchmarks, and API Lab sends live requests or displays labeled examples.

## Local startup

Install Node.js 22+, Python 3.11+, and PostgreSQL 16. For a disposable database with Docker:

```sh
docker run --name loadstream-postgres -e POSTGRES_USER=loadstream -e POSTGRES_PASSWORD=local-dev -e POSTGRES_DB=loadstream -p 127.0.0.1:5432:5432 -d postgres:16
docker exec loadstream-postgres pg_isready -U loadstream -d loadstream
```

In the frontend directory, install and compile the shared simulator for the worker.

```sh
npm ci
npx tsc -p tsconfig.benchmark.json
npm run dev
```

In the backend directory, install the API dependencies. Set these variables in both the API and worker shells, replacing the example connection values with your own. The API and worker read their process environment. The setting names are also listed in `backend/.env.example`.

| Variable | Local example |
| --- | --- |
| `LOADSTREAM_DATABASE_URL` | `postgresql+psycopg://loadstream:local-dev@127.0.0.1:5432/loadstream` |
| `LOADSTREAM_LOCAL_MODE` | `1` |
| `LOADSTREAM_REMOTE_EXECUTION` | `1` |
| `LOADSTREAM_CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` |
| `LOADSTREAM_MODEL_PATH` | Optional absolute path to a model JSON file, shared by the API and worker |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000`, configured in the frontend environment |

In PowerShell, set variables with `$env:VARIABLE = "value"`. On POSIX shells, use `export VARIABLE=value`.

```sh
python -m pip install -r requirements.txt
python -m alembic upgrade head
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Start the worker from the backend directory in a separate shell with the same environment.

```sh
python -m app.benchmark_worker
```

Use `backend/alembic.ini` as the benchmark schema migration entry point. The older infrastructure SQL in `database/` is independent. Run `GET /api/health` for liveness and `GET /api/ready` for database readiness. The frontend can run browser benchmarks independently of the API. Local mode grants all callers access to the single local workspace. Keep the API bound to loopback. A public multi-user deployment requires an identity provider and ownership enforcement before enabling storage.

## Reproducible demo

1. Open `/simulate/scenarios` and choose **Sudden spike**. Confirm seed 42, Round Robin, and Least Connections, then run in the browser.
2. Pause and step to an event. Take Server 1 offline. The incident is applied to both policies at the displayed simulated timestamp. Inspect affected request IDs below the timeline.
3. Show the final state. Compare exact outcome counts and successful latency. Save to this browser, reload, and reopen the replay from **Runs**. Repeat at a different playback speed.
4. Duplicate the configuration and queue a server benchmark. Runs polls until the server finishes. Open its replay or cancel it while queued or running. The same configuration and engine version produce the same baseline results.
5. In **API Lab**, send a Live health request and inspect its response. Stop the API and repeat to see the connection failure. Example mode labels its responses as fixtures.

## Simulation contract

The run configuration contains the engine schema version, seed, workload, topology, primary, policies and ordered incidents. The browser and Node worker execute the same TypeScript module. Every policy gets the same generated arrivals and an independent topology. Random routing uses its own seed stream. Topology order breaks scoring and least-connections ties and establishes Round Robin order. The queue is FIFO per server and can hold two waiting requests per service slot.

At a given simulated time, the engine resolves completions and deadlines first, then incidents in configuration order, queued dispatch, and new arrivals. A completion at the deadline succeeds. A node failure terminates active and queued requests; recovery admits new work. No Balancer stays pinned to the primary. Policy order and each policy's event order break ties in the global event log.

| Metric | Definition |
| --- | --- |
| Outcome counts | Exactly one of success, timeout, overload, or server failure per arrival |
| Success rate | Successful requests divided by all arrivals |
| Throughput | Successful requests divided by simulated seconds from time zero to the policy's last terminal outcome |
| Median and p95 | Nearest-rank arrival-to-terminal latency for successful requests, unavailable with zero successes |
| Mean queue wait | Time spent queued across all arrivals, including arrivals that queued for zero milliseconds |
| Imbalance | Coefficient of variation of routed requests per modeled service slot |

## Persistence and operations

The API stores immutable configuration, provenance, policy summaries, and ordered events. Browser imports remain browser-computed. Runs are listed newest first with an exclusive run ID cursor. Replay uses an exclusive event sequence cursor starting at zero. The API supports at most 1,000 requests, 12 servers, 100 incidents, 45,000 retained events, and a 10 MB request body. Replay retention is 30 days, with expired events removed by the worker. Summaries remain readable after expiry.

A PostgreSQL job is created with the remote run in one transaction. Workers lock jobs with `SKIP LOCKED`, use 90-second leases, and retry up to three attempts. The worker checks lease ownership during execution and again before committing summaries and the completed state together. Cancellation is durable. Supply a UUID `Idempotency-Key` header when retrying the same remote submission. Reuse of a browser snapshot ID also avoids duplicate writes. Worker logs include run IDs, attempt failures, and execution durations. `GET /api/v1/operations` reports job states, queue depth, and retry counts.

## Trained PPO

The adaptive heuristic remains a separate policy. Trained PPO uses a shared linear categorical policy. Each available server supplies a five-value observation consisting of a bias, occupied-slot fraction, queue occupancy fraction, base latency divided by 100 ms, and estimated compute time divided by 400 ms. The last two inputs are clipped to one. The available nodes form the action space. Offline nodes are masked and an empty action set yields server failure. Inference selects the largest probability with ties resolved in topology order. Training samples from the masked distribution and optimizes the clipped PPO objective against a moving reward baseline. The per-request reward is `1 - latency / deadline` for success and `-1` for other outcomes.

From `frontend/`:

```sh
npx tsc -p tsconfig.benchmark.json
node .benchmark/engine/training.js train ../benchmarks/model.json
node .benchmark/engine/training.js evaluate ../benchmarks/model.json ../benchmarks/evaluation.json
```

Set `LOADSTREAM_MODEL_PATH` to the absolute path of `benchmarks/model.json`. The API advertises trained PPO only when it can read a compatible artifact. Model load errors fail the worker execution, with no implicit fallback. Route events record the artifact version and selected action probability. The checked-in evaluation holds out three seeds across each of the steady, spike, and outage scenarios on the heterogeneous preset topology. It reports all baseline summaries and the win, tie, or loss for each comparison, ordered by success rate, p95, and throughput.

## Checks

From `frontend/`:

```sh
npm run lint
npx tsc --noEmit
npm run build
npx tsc -p tsconfig.benchmark.json
node --test tests/engine.test.mjs
```

From `backend/`, with the disposable PostgreSQL database configured:

```sh
python -m pip install -r requirements.txt pytest httpx
python -m alembic upgrade head
python -m pytest
```

The database tests cover import replay, duplicate submission, lease recovery, and cancellation with stale completion. They skip when PostgreSQL is not configured.
