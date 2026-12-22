"""CLI entrypoint for the mini-pipeline batch job runner."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from .config import JobSpec, PipelineConfig, load_config
from .pipeline.executor import PipelineExecutor
from .pipeline.planner import build_execution_plan


def parse_job_manifest(manifest_path: Path) -> list[JobSpec]:
    """Read a JSON job manifest and build typed JobSpec records."""
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    specs: list[JobSpec] = []
    for item in raw.get("jobs", []):
        specs.append(
            JobSpec(
                job_id=str(item["id"]),
                action=str(item["action"]),
                depends_on=tuple(item.get("depends_on", ())),
                timeout_s=float(item.get("timeout_s", 30.0)),
                payload=dict(item.get("payload", {})),
            )
        )
    return specs


def run_cli(argv: list[str] | None = None) -> int:
    """Coordinate config loading, DAG planning, and batch execution."""
    args = argv if argv is not None else sys.argv[1:]
    if not args:
        print("Usage: mini-pipeline <jobs.json> [config.json]", file=sys.stderr)
        return 2

    jobs = parse_job_manifest(Path(args[0]))
    cfg: PipelineConfig = load_config(Path(args[1]) if len(args) > 1 else None)
    plan = build_execution_plan(jobs, max_batch_size=cfg.max_batch_size)
    executor = PipelineExecutor(config=cfg)
    report: dict[str, Any] = executor.execute(plan)

    print(json.dumps(report, indent=2))
    return 0 if report.get("failed", 0) == 0 else 1
