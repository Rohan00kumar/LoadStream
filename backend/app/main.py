import logging
import os
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from app.benchmark_routes import router
from app.benchmark_telemetry import record

log = logging.getLogger("uvicorn.error")
app = FastAPI(title="LoadStream API", version="1.0.0")


class LimitBody:
    def __init__(self, app, limit=10_000_000):
        self.app = app
        self.limit = limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            await self.app(scope, receive, send)
            return
        chunks = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            size += len(chunk)
            if size > self.limit:
                await JSONResponse({"detail": "Request body exceeds 10 MB"}, status_code=413)(scope, receive, send)
                return
            chunks.append(chunk)
            if not message.get("more_body"):
                break
        body = b"".join(chunks)
        delivered = False

        async def replay():
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": body}

        await self.app(scope, replay, send)


app.add_middleware(LimitBody)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("LOADSTREAM_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Idempotency-Key"],
)
app.include_router(router)


@app.middleware("http")
async def observe(request: Request, call_next):
    started = perf_counter()
    response = await call_next(request)
    record(response.status_code, request.method, request.url.path, (perf_counter() - started) * 1000)
    return response


@app.exception_handler(OperationalError)
async def database_unavailable(_request: Request, error: OperationalError):
    log.error("benchmark_storage_unavailable error_type=%s", type(error).__name__)
    return JSONResponse({"detail": "Benchmark storage unavailable"}, status_code=503)


@app.get("/")
def root():
    return {"service": "LoadStream API", "version": app.version}
