"""Single durable worker; request handlers enqueue, never run extraction."""

import asyncio
import json
import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from jsonschema import Draft202012Validator  # type: ignore[import-untyped]
from sqlalchemy import select

from .config import ROOT, Settings
from .engine import EngineError
from .engine import validate_url as validate_engine_url
from .errors import ApiError
from .snapshot import validate_snapshot
from .store import DailyUsage, JobRecord, Repository, Store, iso_now

log = logging.getLogger("trace_harbor.jobs")
Analysis = Callable[[str, Callable[[str], Awaitable[None]]], Awaitable[dict[str, Any]]]
SCHEMA = json.loads((ROOT / "packages/contracts/schema.json").read_text())
SNAPSHOT_VALIDATOR = Draft202012Validator(SCHEMA)


def validate_url(url: str) -> str:
    try:
        validate_engine_url(url)
    except EngineError as exc:
        raise ApiError(
            422,
            "INVALID_REPOSITORY_URL",
            "Enter a public GitHub repository URL.",
            "Use https://github.com/owner/repo without query parameters or extra paths.",
        ) from exc
    return url


def public_job(job: JobRecord) -> dict[str, Any]:
    data = dict(job.data)
    start = data.get("startedAt")
    end = data.get("finishedAt")
    if start:
        last = datetime.fromisoformat(end).timestamp() if end else time.time()
        data["elapsedSeconds"] = max(0, int(last - datetime.fromisoformat(start).timestamp()))
    return data


def prepare_snapshot(snapshot: dict[str, Any], repo_id: str) -> dict[str, Any]:
    snapshot["repo"]["id"] = repo_id
    if len(json.dumps(snapshot, allow_nan=False).encode()) > 25 * 1024 * 1024:
        raise ApiError(422, "RESULT_TOO_LARGE", "Analysis output exceeds the storage limit.")
    if not SNAPSHOT_VALIDATOR.is_valid(snapshot):
        raise ApiError(
            500, "INVALID_ENGINE_OUTPUT", "The engine output did not match the read model."
        )
    try:
        validate_snapshot(snapshot)
    except ValueError as exc:
        raise ApiError(
            500, "INVALID_ENGINE_OUTPUT", "The engine output was incomplete or inconsistent."
        ) from exc
    return snapshot


class Jobs:
    def __init__(self, settings: Settings, store: Store, analyze: Analysis | None = None) -> None:
        self.settings = settings
        self.store = store
        self.analyze = analyze
        self.wake = asyncio.Event()
        self.worker: asyncio.Task[None] | None = None
        self.current_task: asyncio.Task[None] | None = None
        self.current_id: str | None = None

    async def start(self) -> None:
        self.worker = asyncio.create_task(self._loop())
        self.wake.set()

    async def stop(self) -> None:
        if self.worker:
            self.worker.cancel()
        if self.current_task:
            self.current_task.cancel()
            await asyncio.gather(self.current_task, return_exceptions=True)
        if self.worker:
            await asyncio.gather(self.worker, return_exceptions=True)

    def enqueue(self, owner_id: str, url: str, repo_id: str | None = None) -> dict[str, str]:
        url = validate_url(url)
        with self.store.lock, self.store.sessions.begin() as db:
            active = db.scalar(
                select(JobRecord.id)
                .where(JobRecord.owner_id == owner_id, JobRecord.state.in_(["queued", "running"]))
                .limit(1)
            )
            if active:
                raise ApiError(
                    409, "JOB_ALREADY_ACTIVE", "You already have an analysis in progress."
                )
            today = datetime.now(UTC).date().isoformat()
            usage = db.get(DailyUsage, (owner_id, today))
            count = usage.count if usage else 0
            if count >= self.settings.daily_jobs:
                raise ApiError(
                    429,
                    "DAILY_LIMIT",
                    "Your daily analysis limit has been reached.",
                    "Try again after midnight UTC.",
                )
            if repo_id:
                repo = db.scalar(
                    select(Repository).where(
                        Repository.id == repo_id, Repository.owner_id == owner_id
                    )
                )
                if repo is None:
                    raise ApiError(404, "NOT_FOUND", "Repository not found.")
            else:
                repo = Repository(
                    id=secrets.token_hex(16),
                    owner_id=owner_id,
                    url=url,
                    name="/".join(url.split("/")[-2:]),
                    snapshot=None,
                )
                db.add(repo)
                db.flush()
            if usage:
                usage.count += 1
            else:
                db.add(DailyUsage(user_id=owner_id, day=today, count=1))
            job_id = secrets.token_hex(16)
            data = {
                "id": job_id,
                "repoId": repo.id,
                "repoName": repo.name,
                "url": url,
                "state": "queued",
                "startedAt": None,
                "finishedAt": None,
                "elapsedSeconds": 0,
                "error": None,
                "steps": [
                    {"key": "clone", "label": "Cloning public repository", "state": "pending"},
                    {"key": "extract", "label": "Analyzing code and history", "state": "pending"},
                    {"key": "export", "label": "Saving verified results", "state": "pending"},
                ],
            }
            db.add(
                JobRecord(
                    id=job_id,
                    owner_id=owner_id,
                    repo_id=repo.id,
                    state="queued",
                    created=time.time(),
                    data=data,
                )
            )
            result = {"jobId": job_id, "repoId": repo.id}
        self.wake.set()
        return result

    async def cancel_repo(self, owner_id: str, repo_id: str) -> None:
        ids: list[str] = []
        with self.store.sessions.begin() as db:
            jobs = db.scalars(
                select(JobRecord).where(
                    JobRecord.owner_id == owner_id,
                    JobRecord.repo_id == repo_id,
                    JobRecord.state.in_(["queued", "running"]),
                )
            ).all()
            for job in jobs:
                ids.append(job.id)
                job.state = "cancelled"
                job.data = {**job.data, "state": "cancelled", "finishedAt": iso_now()}
        if self.current_id in ids and self.current_task:
            self.current_task.cancel()
            await asyncio.gather(self.current_task, return_exceptions=True)

    async def _loop(self) -> None:
        while True:
            await self.wake.wait()
            self.wake.clear()
            while True:
                with self.store.session() as db:
                    job = db.scalar(
                        select(JobRecord)
                        .where(JobRecord.state == "queued")
                        .order_by(JobRecord.created)
                        .limit(1)
                    )
                    job_id = job.id if job else None
                if job_id is None:
                    break
                self.current_id = job_id
                self.current_task = asyncio.create_task(self._run(job_id))
                await asyncio.gather(self.current_task, return_exceptions=True)
                self.current_id, self.current_task = None, None

    async def _run(self, job_id: str) -> None:
        with self.store.sessions.begin() as db:
            job = db.get(JobRecord, job_id)
            if job is None or job.state != "queued":
                return
            job.state = "running"
            job.data = {**job.data, "state": "running", "startedAt": iso_now()}
            url = str(job.data["url"])
        log.info("job_started id=%s", job_id)

        async def progress(key: str) -> None:
            if key not in {"clone", "extract", "export"}:
                return
            with self.store.sessions.begin() as db:
                job = db.get(JobRecord, job_id)
                if job is None or job.state != "running":
                    raise asyncio.CancelledError
                active = ["clone", "extract", "export"].index(key)
                steps = [
                    {
                        **step,
                        "state": "done" if i < active else "active" if i == active else "pending",
                    }
                    for i, step in enumerate(job.data["steps"])
                ]
                job.data = {**job.data, "steps": steps}

        try:
            if self.analyze:
                snapshot = await self.analyze(url, progress)
            elif self.settings.worker_isolation in {"linux", "android"}:
                from .sandbox import run_isolated

                snapshot = await run_isolated(self.settings, url, progress)
            else:
                from .engine import analyze_repository

                snapshot = await analyze_repository(url, progress)
            with self.store.sessions.begin() as db:
                job = db.get(JobRecord, job_id)
                if job is None or job.state != "running":
                    return
                repo = db.get(Repository, job.repo_id)
                if repo is None:
                    return
                # Snapshot replacement and completed state commit together.
                repo.snapshot = prepare_snapshot(snapshot, repo.id)
                job.state = "completed"
                job.data = {
                    **job.data,
                    "state": "completed",
                    "finishedAt": iso_now(),
                    "steps": [{**step, "state": "done"} for step in job.data["steps"]],
                }
            log.info("job_completed id=%s", job_id)
        except asyncio.CancelledError:
            self._fail(job_id, "WORKER_STOPPED", "Analysis was interrupted.", "Retry the analysis.")
            raise
        except Exception as exc:
            if isinstance(exc, (EngineError, ApiError)):
                self._fail(job_id, exc.code, exc.message, exc.hint)
            else:
                self._fail(
                    job_id,
                    "ANALYSIS_FAILED",
                    "The analysis could not finish.",
                    "Retry or analyze a smaller repository.",
                )
            log.info("job_failed id=%s", job_id)

    def _fail(self, job_id: str, code: str, message: str, hint: str) -> None:
        with self.store.sessions.begin() as db:
            job = db.get(JobRecord, job_id)
            if job is None or job.state != "running":
                return
            job.state = "failed"
            job.data = {
                **job.data,
                "state": "failed",
                "finishedAt": iso_now(),
                "error": {"code": code, "message": message, "hint": hint},
                "steps": [
                    {**step, "state": "failed" if step["state"] == "active" else step["state"]}
                    for step in job.data["steps"]
                ],
            }
