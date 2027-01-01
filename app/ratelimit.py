"""Small in-process rate limiters for credential and recovery endpoints.

Two shapes are provided:

* :class:`FailureLimiter` — counts *failed* attempts per key and locks the key
  after too many failures inside a window (login, invite challenges).
* :class:`SlidingWindowLimiter` — counts *every* request per key inside a
  window (abuse throttling for forgot-password / signup).

Both are intentionally dependency-free. Behind multiple workers each process
keeps its own counters, so a shared Redis store is recommended once the app
runs horizontally scaled; for a single-node launch this removes trivial
brute-force and mailbox-bombing attempts without extra infrastructure.
"""

from __future__ import annotations

import threading
import time
from collections import deque

from app.config import get_settings

# Upper bound on tracked keys before stale buckets are swept, keeping memory
# usage flat even under a spray of random IPs/emails.
MAX_KEYS = 5_000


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

    def _sweep(self, now: float) -> None:
        if len(self._failures) <= MAX_KEYS:
            return
        cutoff = now - self.window_seconds
        stale = [
            key
            for key, bucket in self._failures.items()
            if not bucket or bucket[-1] < cutoff
        ]
        for key in stale:
            self._failures.pop(key, None)

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            return len(self._prune(key, now)) >= self.max_failures

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            self._prune(key, now).append(now)
            self._sweep(now)

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


class SlidingWindowLimiter:
    """Allow at most ``max_events`` hits per ``window_seconds`` for a key."""

    def __init__(self, max_events: int, window_seconds: int) -> None:
        self.max_events = max_events
        self.window_seconds = window_seconds
        self._events: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        bucket = self._events.setdefault(key, deque())
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        return bucket

    def _sweep(self, now: float) -> None:
        if len(self._events) <= MAX_KEYS:
            return
        cutoff = now - self.window_seconds
        stale = [
            key
            for key, bucket in self._events.items()
            if not bucket or bucket[-1] < cutoff
        ]
        for key in stale:
            self._events.pop(key, None)

    def allow(self, key: str) -> bool:
        """Record a hit and return True if it is within the limit, else False."""

        now = time.monotonic()
        with self._lock:
            bucket = self._prune(key, now)
            if len(bucket) >= self.max_events:
                return False
            bucket.append(now)
            self._sweep(now)
            return True

    def reset(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)


_settings = get_settings()
credential_limiter = FailureLimiter(
    max_failures=_settings.login_max_failures,
    window_seconds=_settings.login_failure_window_seconds,
)
# Throttle recovery emails: at most 8 requests per IP every 15 minutes.
recovery_limiter = SlidingWindowLimiter(max_events=8, window_seconds=900)
