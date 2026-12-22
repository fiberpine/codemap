"""Configuration dataclasses and defaults for mini-pipeline."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_MAX_RETRIES = 3
DEFAULT_BACKOFF_S = 0.25
DEFAULT_BATCH_SIZE = 8


@dataclass(frozen=True)
class JobSpec:
    """Immutable description of one executable unit in a pipeline DAG."""

    job_id: str
    action: str
    depends_on: tuple[str, ...] = ()
    timeout_s: float = 30.0
    payload: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class PipelineConfig:
    """Runtime execution policy shared by planner and executor."""

    max_retries: int = DEFAULT_MAX_RETRIES
    base_backoff_s: float = DEFAULT_BACKOFF_S
    max_batch_size: int = DEFAULT_BATCH_SIZE
    enable_hooks: bool = True
    dry_run: bool = False


def load_config(path: Path | None = None) -> PipelineConfig:
    """Load PipelineConfig from optional JSON file with environment overrides."""
    data: dict[str, Any] = {}
    if path is not None and path.is_file():
        data = json.loads(path.read_text(encoding="utf-8"))

    max_retries = int(os.environ.get("PIPELINE_MAX_RETRIES", data.get("max_retries", DEFAULT_MAX_RETRIES)))
    backoff = float(os.environ.get("PIPELINE_BACKOFF_S", data.get("base_backoff_s", DEFAULT_BACKOFF_S)))
    batch_size = int(os.environ.get("PIPELINE_BATCH_SIZE", data.get("max_batch_size", DEFAULT_BATCH_SIZE)))
    dry_run = bool(data.get("dry_run", os.environ.get("PIPELINE_DRY_RUN") == "1"))

    if max_retries < 0:
        raise ValueError("max_retries must be >= 0")
    if batch_size < 1:
        raise ValueError("max_batch_size must be >= 1")

    return PipelineConfig(
        max_retries=max_retries,
        base_backoff_s=backoff,
        max_batch_size=batch_size,
        enable_hooks=bool(data.get("enable_hooks", True)),
        dry_run=dry_run,
    )
