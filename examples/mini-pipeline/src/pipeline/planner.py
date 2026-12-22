"""Topological DAG planner that slices jobs into deterministic execution waves."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass

from ..config import JobSpec


@dataclass(frozen=True)
class ExecutionWave:
    """A batch of independent jobs whose upstream dependencies are satisfied."""

    wave_index: int
    jobs: tuple[JobSpec, ...]


def validate_dependencies(jobs: list[JobSpec]) -> dict[str, JobSpec]:
    """Index jobs by ID and reject duplicates or dangling dependency references."""
    by_id: dict[str, JobSpec] = {}
    for job in jobs:
        if job.job_id in by_id:
            raise ValueError(f"Duplicate job_id: {job.job_id!r}")
        by_id[job.job_id] = job

    for job in jobs:
        for dep in job.depends_on:
            if dep not in by_id:
                raise ValueError(f"Job {job.job_id!r} depends on unknown job {dep!r}")
    return by_id


def build_execution_plan(jobs: list[JobSpec], *, max_batch_size: int = 8) -> list[ExecutionWave]:
    """Run Kahn's topological sort and chunk each ready frontier by `max_batch_size`."""
    by_id = validate_dependencies(jobs)
    in_degree: dict[str, int] = {jid: 0 for jid in by_id}
    dependents: dict[str, list[str]] = {jid: [] for jid in by_id}

    for job in jobs:
        for dep in job.depends_on:
            in_degree[job.job_id] += 1
            dependents[dep].append(job.job_id)

    frontier = deque(sorted(jid for jid, deg in in_degree.items() if deg == 0))
    waves: list[ExecutionWave] = []
    visited = 0

    while frontier:
        level_ids: list[str] = []
        for _ in range(len(frontier)):
            level_ids.append(frontier.popleft())

        # Slice large frontiers into bounded waves to cap worker memory pressure
        for offset in range(0, len(level_ids), max_batch_size):
            chunk = tuple(by_id[jid] for jid in level_ids[offset : offset + max_batch_size])
            waves.append(ExecutionWave(wave_index=len(waves), jobs=chunk))

        next_ready: list[str] = []
        for jid in level_ids:
            visited += 1
            for child in dependents[jid]:
                in_degree[child] -= 1
                if in_degree[child] == 0:
                    next_ready.append(child)
        for nxt in sorted(next_ready):
            frontier.append(nxt)

    if visited != len(by_id):
        stuck = sorted(jid for jid, deg in in_degree.items() if deg > 0)
        raise ValueError(f"Cycle detected in job DAG involving: {stuck}")

    return waves
