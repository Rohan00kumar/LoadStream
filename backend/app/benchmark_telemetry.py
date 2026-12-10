import logging
from collections import Counter
from threading import Lock

log = logging.getLogger("uvicorn.error")
_counts = Counter()
_lock = Lock()


def record(status, method, path, duration_ms):
    if status >= 400:
        with _lock:
            _counts[status] += 1
    log.info("http_request method=%s path=%s status=%d duration_ms=%.2f", method, path, status, duration_ms)


def error_counts():
    with _lock:
        return dict(_counts)
