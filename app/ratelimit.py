"""Small in-process failure limiter for credential endpoints.

A production deployment behind multiple workers should back this with Redis;
for a private family PWA the in-process guard removes trivial brute-force
attempts without extra infrastructure.
"""

from __future__ import annotations

import threading
import time
from collections import deque

from app.config import get_settings


class FailureLimiter:
    def __init__(self, max_failures: int, window_seconds: int) -> None:
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        bucket = self._failures.setdefault(key, deque())
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        return bucket

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            return len(self._prune(key, now)) >= self.max_failures

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            self._prune(key, now).append(now)

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


_settings = get_settings()
credential_limiter = FailureLimiter(
    max_failures=_settings.login_max_failures,
    window_seconds=_settings.login_failure_window_seconds,
)
