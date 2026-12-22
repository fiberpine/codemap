"""Shared exponential-backoff retry utility."""

from __future__ import annotations

import time
from typing import Any, Callable


def run_with_backoff(
    fn: Callable[[], Any],
    *,
    max_retries: int = 3,
    base_delay_s: float = 0.25,
    multiplier: float = 2.0,
) -> Any:
    """Execute `fn` with bounded exponential backoff up to `max_retries` times."""
    tries = 0
    delay = base_delay_s
    last_exc: Exception | None = None

    while tries <= max_retries:
        try:
            outcome = fn()
            if outcome is not None:
                return outcome
            return {"ok": True, "attempts": tries + 1}
        except Exception as exc:
            last_exc = exc
            tries += 1
            if tries > max_retries:
                break
            if delay > 0:
                time.sleep(min(delay, 5.0))
            delay = delay * multiplier

    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Retry loop terminated unexpectedly")
