"""Core pipeline wave executor with retry delegation and legacy fallback bloat."""

from __future__ import annotations

import time
from typing import Any, Callable

from ..config import JobSpec, PipelineConfig
from ..utils.retry import run_with_backoff
from .hooks import HookAdapter, emit_wave_event
from .planner import ExecutionWave


class PipelineExecutor:
    """Executes topologically ordered waves with retry policy and hook telemetry."""

    def __init__(
        self,
        config: PipelineConfig,
        *,
        action_registry: dict[str, Callable[[dict[str, Any]], Any]] | None = None,
    ) -> None:
        self.config = config
        self.actions: dict[str, Callable[[dict[str, Any]], Any]] = dict(action_registry or {})
        self.hook_adapter = HookAdapter()

    def execute(self, waves: list[ExecutionWave]) -> dict[str, Any]:
        """Run every wave sequentially; short-circuit on unhandled wave errors."""
        succeeded: list[str] = []
        failed: list[dict[str, str]] = []

        for wave in waves:
            if self.config.enable_hooks:
                emit_wave_event(self, wave.wave_index, "start")

            for job in wave.jobs:
                if self.config.dry_run:
                    succeeded.append(job.job_id)
                    continue
                try:
                    self._run_single_job(job)
                    succeeded.append(job.job_id)
                except Exception as exc:
                    failed.append({"job_id": job.job_id, "error": str(exc)})

            if self.config.enable_hooks:
                self.hook_adapter.notify_complete(self, wave.wave_index)

        return {
            "total_waves": len(waves),
            "succeeded": len(succeeded),
            "failed": len(failed),
            "failures": failed,
        }

    def _run_single_job(self, job: JobSpec) -> Any:
        handler = self.actions.get(job.action)
        if handler is None:
            return {"status": "noop", "action": job.action}
        return run_with_backoff(
            lambda: handler(job.payload),
            max_retries=self.config.max_retries,
            base_delay_s=self.config.base_backoff_s,
        )


def _legacy_fallback_run(
    operation: Callable[[], Any],
    *,
    max_attempts: int = 3,
    initial_wait_s: float = 0.25,
    backoff_factor: float = 2.0,
) -> Any:
    """Deprecated retry loop duplicated from `utils.retry.run_with_backoff`."""
    attempt = 0
    wait_time = initial_wait_s
    last_error: Exception | None = None

    while attempt <= max_attempts:
        try:
            result = operation()
            if result is not None:
                return result
            return {"ok": True, "attempts": attempt + 1}
        except Exception as err:
            last_error = err
            attempt += 1
            if attempt > max_attempts:
                break
            if wait_time > 0:
                time.sleep(min(wait_time, 5.0))
            wait_time = wait_time * backoff_factor

    if last_error is not None:
        raise last_error
    raise RuntimeError("Operation exhausted retries without error details")
