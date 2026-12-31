"""Session-scoped web API. Engine execution belongs exclusively to Jobs."""

import json
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, TypedDict
from urllib.parse import urlsplit

from fastapi import FastAPI, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict, StrictStr
from sqlalchemy import delete, func, select
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware

from .artifacts import bundle_manifest, bundle_zip
from .auth import STATE_COOKIE, Auth, digest
from .body_limit import BodyLimitMiddleware
from .config import Settings
from .errors import ApiError
from .jobs import Analysis, Jobs, prepare_snapshot, public_job
from .read_model import file_children, file_detail, graph, hotpath_detail, node_detail, page
from .store import DailyUsage, JobRecord, LoginSession, Repository, Store, User


class HealthResponse(TypedDict):
    status: Literal["ok"]


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: StrictStr


def create_app(settings: Settings | None = None, analyze: Analysis | None = None) -> FastAPI:
    settings = settings or Settings()
    store = Store(settings.database_url)
    auth = Auth(settings, store)
    jobs = Jobs(settings, store, analyze)

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        if not settings.local_mode and len(settings.session_secret) < 32:
            raise RuntimeError("Configure SESSION_SECRET or explicitly enable loopback LOCAL_MODE")
        settings.validate_deployment()
        if settings.worker_isolation == "linux" and not settings.testing:
            from .sandbox import require_runtime

            require_runtime()
        if settings.worker_isolation == "android" and not settings.testing:
            from .sandbox import require_android_runtime

            require_android_runtime()
        try:
            store.acquire_runtime()
            store.initialize()
            await jobs.start()
            yield
        finally:
            await jobs.stop()
            store.release_runtime()
            store.engine.dispose()

    application = FastAPI(
        title="Trace Harbor",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    application.state.store = store
    application.state.jobs = jobs
    application.state.settings = settings
    application.add_middleware(GZipMiddleware, minimum_size=1000)
    application.add_middleware(BodyLimitMiddleware)

    @application.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(exc.payload(), status_code=exc.status)

    @application.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, _exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            ApiError(
                422,
                "INVALID_REQUEST",
                "The request is not valid.",
                "Check the input and pagination values.",
            ).payload(),
            status_code=422,
        )

    @application.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(
            ApiError(
                exc.status_code,
                "NOT_FOUND" if exc.status_code == 404 else "REQUEST_FAILED",
                "Requested action is unavailable.",
            ).payload(),
            status_code=exc.status_code,
        )

    @application.exception_handler(Exception)
    async def unexpected(_: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            ApiError(
                500, "INTERNAL_ERROR", "The request could not finish.", "Please retry."
            ).payload(),
            status_code=500,
        )

    @application.middleware("http")
    async def request_guard(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        try:
            allowed_hosts = {
                urlsplit(settings.frontend_url).hostname,
                urlsplit(settings.callback_url).hostname,
            }
            if settings.local_mode:
                allowed_hosts.update({"localhost", "127.0.0.1", "::1"})
            if settings.testing:
                allowed_hosts.add("testserver")
            if request.url.hostname not in allowed_hosts:
                raise ApiError(400, "HOST_REJECTED", "This request host is not allowed.")
            auth.verify_mutation(request)
            content_length = request.headers.get("content-length")
            if content_length and int(content_length) > 16_384:
                raise ApiError(413, "REQUEST_TOO_LARGE", "The request is too large.")
            response = await call_next(request)
        except (ValueError, ApiError) as exc:
            error = (
                exc
                if isinstance(exc, ApiError)
                else ApiError(400, "INVALID_REQUEST", "Invalid request.")
            )
            response = JSONResponse(error.payload(), status_code=error.status)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if not settings.local_mode:
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        if response.status_code == 429:
            response.headers["Retry-After"] = "60"
        response.headers.setdefault("Cache-Control", "no-store")
        return response

    def current_user(request: Request) -> User:
        user = auth.current_user(request)
        assert user is not None
        auth.rate_limit("read:" + user.id, 240)
        return user

    def get_repo(request: Request, repo_id: str) -> Repository:
        user = current_user(request)
        with store.session() as db:
            repo = db.scalar(
                select(Repository).where(Repository.id == repo_id, Repository.owner_id == user.id)
            )
            if repo is None:
                raise ApiError(404, "NOT_FOUND", "Repository not found.")
            return repo

    def snapshot(request: Request, repo_id: str) -> dict[str, Any]:
        repo = get_repo(request, repo_id)
        if repo.snapshot is None:
            raise ApiError(
                409, "ANALYSIS_PENDING", "This repository has no completed analysis yet."
            )
        return repo.snapshot

    def cached(request: Request, payload: dict[str, Any]) -> Response:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
        if len(body) > 1_048_576:
            raise ApiError(
                413,
                "RESULT_TOO_LARGE",
                "This view exceeds the response size limit.",
                "Use a smaller graph or a paginated view.",
            )
        etag = '"' + digest(body.decode()) + '"'
        headers = {
            "ETag": etag,
            "Cache-Control": "private, max-age=0, must-revalidate",
            "Vary": "Cookie, Accept-Encoding",
        }
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers=headers)
        return Response(body, media_type="application/json", headers=headers)

    @application.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return {"status": "ok"}

    @application.get("/session")
    def session(request: Request) -> dict[str, Any]:
        return auth.session_payload(request)

    @application.post("/auth/local")
    def local_login(request: Request, response: Response) -> dict[str, Any]:
        return auth.local_login(request, response)

    @application.get("/auth/github")
    def github_login(request: Request) -> Response:
        auth.rate_limit(f"oauth:{request.client.host if request.client else 'unknown'}", 20)
        response = RedirectResponse("/", status_code=302)
        response.headers["location"] = auth.begin_oauth(response)
        return response

    @application.get("/auth/github/callback")
    async def github_callback(
        request: Request,
        code: str = Query(default="", max_length=512),
        state: str = Query(default="", max_length=128),
    ) -> Response:
        auth.rate_limit(f"callback:{request.client.host if request.client else 'unknown'}", 40)
        user = await auth.finish_oauth(request, code, state)
        response = RedirectResponse(settings.frontend_url, status_code=302)
        auth.clear_session(request, response)
        auth.set_session(response, user)
        response.delete_cookie(STATE_COOKIE, path="/")
        return response

    @application.post("/auth/logout")
    def logout(request: Request, response: Response) -> dict[str, bool]:
        auth.clear_session(request, response)
        return {"ok": True}

    @application.delete("/account")
    async def delete_account(request: Request, response: Response) -> dict[str, bool]:
        user = current_user(request)
        with store.session() as db:
            ids = list(db.scalars(select(Repository.id).where(Repository.owner_id == user.id)))
        for repo_id in ids:
            await jobs.cancel_repo(user.id, repo_id)
        with store.sessions.begin() as db:
            db.execute(delete(JobRecord).where(JobRecord.owner_id == user.id))
            db.execute(delete(Repository).where(Repository.owner_id == user.id))
            db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
            db.execute(delete(DailyUsage).where(DailyUsage.user_id == user.id))
            db.execute(delete(User).where(User.id == user.id))
        response.delete_cookie("th_session", path="/")
        return {"ok": True}

    @application.get("/account/summary")
    def account_summary(request: Request) -> dict[str, Any]:
        user = current_user(request)
        with store.session() as db:
            repositories = db.scalars(
                select(Repository).where(Repository.owner_id == user.id).order_by(Repository.name)
            ).all()
            jobs = db.scalars(
                select(JobRecord)
                .where(JobRecord.owner_id == user.id)
                .order_by(JobRecord.created.desc())
            ).all()

        latest_state: dict[str, str] = {}
        for job in jobs:
            latest_state.setdefault(job.repo_id, str(job.state))
        repo_rows: list[dict[str, Any]] = []
        commits_total = files_total = symbols_total = analyzed = 0
        activity_counts: dict[str, int] = {}
        for repository in repositories:
            snapshot = repository.snapshot if isinstance(repository.snapshot, dict) else None
            stats = snapshot.get("stats", {}) if snapshot else {}
            archaeology = snapshot.get("archaeology", {}) if snapshot else {}
            commits = int(stats.get("commits", 0)) if isinstance(stats, dict) else 0
            files = int(stats.get("supportedSourceFiles", 0)) if isinstance(stats, dict) else 0
            symbols = int(stats.get("graphSymbolNodes", 0)) if isinstance(stats, dict) else 0
            if snapshot:
                analyzed += 1
                commits_total += commits
                files_total += files
                symbols_total += symbols
                commit_rows = (
                    archaeology.get("commits", []) if isinstance(archaeology, dict) else []
                )
                for commit in commit_rows:
                    if isinstance(commit, dict) and isinstance(commit.get("date"), str):
                        day = commit["date"][:10]
                        activity_counts[day] = activity_counts.get(day, 0) + 1
            repo_rows.append(
                {
                    "id": repository.id,
                    "name": repository.name,
                    "url": repository.url,
                    "analyzedAt": snapshot.get("repo", {}).get("analyzedAt") if snapshot else None,
                    "state": "analyzed" if snapshot else latest_state.get(repository.id, "queued"),
                    "commits": commits,
                    "files": files,
                    "symbols": symbols,
                }
            )
        today = datetime.now(UTC).date()
        activity = [
            {
                "date": (today - timedelta(days=offset)).isoformat(),
                "count": activity_counts.get(
                    (today - timedelta(days=offset)).isoformat(), 0
                ),
            }
            for offset in range(83, -1, -1)
        ]
        return {
            "repositories": repo_rows,
            "repositoryTotal": len(repo_rows),
            "analyzedRepositories": analyzed,
            "commits": commits_total,
            "files": files_total,
            "symbols": symbols_total,
            "activity": activity,
        }

    @application.post("/demo")
    async def demo(request: Request) -> dict[str, str]:
        user = current_user(request)
        if not auth.local_allowed(request):
            raise ApiError(
                404, "NOT_FOUND", "Saved fixture is available only in local testing mode."
            )
        auth.rate_limit(user.id)
        from .snapshot import load_fixture_snapshot

        data = load_fixture_snapshot()
        with store.sessions.begin() as db:
            # Reuse the owner's fixture record instead of accumulating demo copies.
            existing = db.scalars(select(Repository).where(Repository.owner_id == user.id)).all()
            for repo in existing:
                if repo.snapshot and repo.snapshot["repo"]["origin"] == "fixture":
                    return {"repoId": repo.id}
            repo_id = secrets.token_hex(16)
            data = prepare_snapshot(data, repo_id)
            db.add(
                Repository(
                    id=repo_id,
                    owner_id=user.id,
                    url=data["repo"]["url"],
                    name=f"{data['repo']['owner']}/{data['repo']['name']}",
                    snapshot=data,
                )
            )
            return {"repoId": repo_id}

    @application.post("/analyze", status_code=202)
    async def analyze_repository(request: Request, body: AnalyzeRequest) -> dict[str, str]:
        user = current_user(request)
        auth.rate_limit(user.id)
        return jobs.enqueue(user.id, body.url)

    @application.post("/repo/{repo_id}/reanalyze", status_code=202)
    async def reanalyze(request: Request, repo_id: str) -> dict[str, str]:
        repo = get_repo(request, repo_id)
        auth.rate_limit(repo.owner_id)
        if repo.snapshot and repo.snapshot["repo"]["origin"] == "fixture":
            raise ApiError(
                422,
                "FIXTURE_REANALYSIS",
                "This is a saved fixture, not a remote repository.",
                "Paste a public GitHub URL to start a live analysis.",
            )
        return jobs.enqueue(repo.owner_id, repo.url, repo.id)

    @application.get("/job/{job_id}")
    def job_status(request: Request, job_id: str) -> dict[str, Any]:
        user = current_user(request)
        with store.session() as db:
            job = db.scalar(
                select(JobRecord).where(JobRecord.id == job_id, JobRecord.owner_id == user.id)
            )
            if job is None:
                raise ApiError(404, "NOT_FOUND", "Job not found.")
            return public_job(job)

    @application.get("/jobs/recent")
    def recent_jobs(
        request: Request,
        page_number: int = Query(1, alias="page", ge=1, le=10000),
        page_size: int = Query(20, alias="pageSize", ge=1, le=100),
    ) -> dict[str, Any]:
        user = current_user(request)
        with store.session() as db:
            total = db.scalar(
                select(func.count()).select_from(JobRecord).where(JobRecord.owner_id == user.id)
            )
            rows = db.scalars(
                select(JobRecord)
                .where(JobRecord.owner_id == user.id)
                .order_by(JobRecord.created.desc())
                .offset((page_number - 1) * page_size)
                .limit(page_size)
            ).all()
            return {
                "items": [public_job(job) for job in rows],
                "total": total or 0,
                "page": page_number,
                "pageSize": page_size,
            }

    @application.get("/github/repos")
    async def github_repos(
        request: Request,
        page_number: int = Query(1, alias="page", ge=1, le=10000),
        page_size: int = Query(20, alias="pageSize", ge=1, le=100),
        search: str = Query(default="", max_length=100),
    ) -> dict[str, Any]:
        user = current_user(request)
        auth.rate_limit(f"github:{user.id}", 30)
        return await auth.github_repositories(user, page_number, page_size, search)

    @application.delete("/repo/{repo_id}")
    async def delete_repo(request: Request, repo_id: str) -> dict[str, bool]:
        repo = get_repo(request, repo_id)
        await jobs.cancel_repo(repo.owner_id, repo.id)
        with store.sessions.begin() as db:
            db.execute(
                delete(JobRecord).where(
                    JobRecord.repo_id == repo.id, JobRecord.owner_id == repo.owner_id
                )
            )
            db.execute(
                delete(Repository).where(
                    Repository.id == repo.id, Repository.owner_id == repo.owner_id
                )
            )
        return {"ok": True}

    @application.get("/repo/{repo_id}/summary")
    def summary(request: Request, repo_id: str) -> Response:
        data = snapshot(request, repo_id)
        return cached(
            request,
            {
                "repo": data["repo"],
                "stats": data["stats"],
                "confidence": data["confidence"],
                "topHotpaths": data["hotpaths"][:5],
                "warnings": data["warnings"],
            },
        )

    @application.get("/repo/{repo_id}/graph")
    def repo_graph(
        request: Request, repo_id: str, limit: int = Query(300, ge=1, le=1000)
    ) -> Response:
        return cached(request, graph(snapshot(request, repo_id), limit))

    @application.get("/repo/{repo_id}/node/{node_id}")
    def repo_node(
        request: Request,
        repo_id: str,
        node_id: str,
        imports_page: int = Query(1, alias="importsPage", ge=1, le=10000),
        dependents_page: int = Query(1, alias="dependentsPage", ge=1, le=10000),
        page_size: int = Query(40, alias="pageSize", ge=1, le=100),
    ) -> Response:
        return cached(
            request,
            node_detail(
                snapshot(request, repo_id),
                node_id,
                imports_page,
                dependents_page,
                page_size,
            ),
        )

    @application.get("/repo/{repo_id}/hotpaths")
    def hotpaths(
        request: Request,
        repo_id: str,
        page_number: int = Query(1, alias="page", ge=1, le=10000),
        page_size: int = Query(25, alias="pageSize", ge=1, le=100),
        sort: str = "callers",
        language: str = "",
    ) -> Response:
        data = snapshot(request, repo_id)
        rows = [row for row in data["hotpaths"] if not language or row["language"] == language]
        if sort in {"EXTRACTED", "INFERRED", "AMBIGUOUS"}:
            rows.sort(key=lambda row: (-row["confidence"][sort], row["name"]))
        elif sort == "callers":
            rows.sort(key=lambda row: (-row["callers"], row["name"]))
        else:
            raise ApiError(422, "INVALID_SORT", "Choose callers or a confidence count to sort.")
        actual_page = min(page_number, max(1, (len(rows) + page_size - 1) // page_size))
        return cached(request, page(rows, actual_page, page_size))

    @application.get("/repo/{repo_id}/hotpaths/{row_id}")
    def repo_hotpath_detail(
        request: Request,
        repo_id: str,
        row_id: str,
        callers_page: int = Query(1, alias="callersPage", ge=1, le=10000),
        callees_page: int = Query(1, alias="calleesPage", ge=1, le=10000),
        commits_page: int = Query(1, alias="commitsPage", ge=1, le=10000),
        page_size: int = Query(40, alias="pageSize", ge=1, le=100),
    ) -> Response:
        return cached(
            request,
            hotpath_detail(
                snapshot(request, repo_id),
                row_id,
                callers_page,
                callees_page,
                commits_page,
                page_size,
            ),
        )

    @application.get("/repo/{repo_id}/archaeology")
    def archaeology(request: Request, repo_id: str) -> Response:
        return cached(request, snapshot(request, repo_id)["archaeology"])

    @application.get("/repo/{repo_id}/files")
    def files(request: Request, repo_id: str, parent: str = "") -> Response:
        return cached(request, file_children(snapshot(request, repo_id), parent))

    @application.get("/repo/{repo_id}/file")
    def file(request: Request, repo_id: str, path: str = "") -> Response:
        return cached(request, file_detail(snapshot(request, repo_id), path))

    @application.get("/repo/{repo_id}/artifacts")
    def artifact_bundle(request: Request, repo_id: str) -> Response:
        return cached(request, bundle_manifest(snapshot(request, repo_id)))

    @application.get("/repo/{repo_id}/artifacts.zip")
    def artifacts_zip(request: Request, repo_id: str) -> Response:
        return Response(
            bundle_zip(snapshot(request, repo_id)),
            media_type="application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="trace-harbor-artifacts.zip"',
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @application.get("/repo/{repo_id}/artifacts/{name}")
    def artifact(request: Request, repo_id: str, name: str) -> Response:
        data = snapshot(request, repo_id)
        found = next((item for item in data["artifacts"] if item["name"] == name), None)
        if found is None:
            raise ApiError(404, "ARTIFACT_MISSING", "This artifact was not generated.")
        return cached(request, found)

    return application


app = create_app()
