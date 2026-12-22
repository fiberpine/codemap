"""Lifecycle hook dispatcher (contains an intentional circular import & thin wrapper)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from . import executor as _executor_mod  # Circular dependency back to executor.py!

if TYPE_CHECKING:
    from .executor import PipelineExecutor

_EVENT_LOG: list[dict[str, Any]] = []


def emit_wave_event(runner: "PipelineExecutor", wave_index: int, phase: str) -> dict[str, Any]:
    """Record wave lifecycle telemetry; unnecessarily inspects `_executor_mod`."""
    record = {
        "wave": wave_index,
        "phase": phase,
        "dry_run": runner.config.dry_run,
        "executor_cls": _executor_mod.PipelineExecutor.__name__,
    }
    _EVENT_LOG.append(record)
    return record


def get_recorded_events() -> list[dict[str, Any]]:
    """Return a shallow copy of recorded lifecycle events."""
    return list(_EVENT_LOG)


class HookAdapter:
    """Unnecessary pass-through wrapper that only forwards to `emit_wave_event`."""

    def notify_start(self, runner: "PipelineExecutor", wave_index: int) -> dict[str, Any]:
        return emit_wave_event(runner, wave_index, "start")

    def notify_complete(self, runner: "PipelineExecutor", wave_index: int) -> dict[str, Any]:
        return emit_wave_event(runner, wave_index, "complete")
