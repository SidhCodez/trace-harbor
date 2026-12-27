import asyncio
import copy
import io
import json
import threading
import time
import zipfile
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from sqlalchemy import select

from trace_harbor_api.config import ROOT, Settings
from trace_harbor_api.errors import ApiError
from trace_harbor_api.jobs import validate_url
from trace_harbor_api.main import create_app
from trace_harbor_api.snapshot import load_fixture_snapshot
from trace_harbor_api.store import JobRecord, Store

HEADERS = {"Content-Type": "application/json"}
SCHEMA = json.loads((ROOT / "packages/contracts/schema.json").read_text())


def settings(tmp_path: Path, **kwargs: Any) -> Settings:
    return Settings(
        database_url=f"sqlite:///{tmp_path / 'data.sqlite3'}",
        local_mode=True,
        testing=True,
        **kwargs,
    )


def login(client: TestClient) -> dict[str, Any]:
    response = client.post("/auth/local", json={})
    assert response.status_code == 200
    assert response.json()["user"]["login"] == "Local tester"
    return response.json()


def contract(name: str, data: Any) -> None:
    Draft202012Validator({"$ref": f"#/$defs/{name}", "$defs": SCHEMA["$defs"]}).validate(data)


def wait_terminal(client: TestClient, job_id: str) -> dict[str, Any]:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        data = client.get(f"/job/{job_id}").json()
        if data["state"] in {"completed", "failed", "cancelled"}:
            return data
        time.sleep(0.01)
    raise AssertionError("Job did not reach a terminal state within 5 seconds")


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/owner/repo",
        "https://evil.com/owner/repo",
        "https://github.com@evil.com/owner/repo",
        "file:///tmp/repo",
        "ssh://git@github.com/owner/repo",
        "https://github.com/owner/repo/tree/main",
        "https://github.com/owner/repo?x=y",
        "https://github.com/owner/..",
        "https://github.com/owner/repo\n",
        "https://github.com/owner/repo/",
        "https://github.com/../repo",
        "https://github.com/owner/" + "r" * 101,
    ],
)
def test_url_validation_rejects_noncanonical_inputs(url: str) -> None:
    with pytest.raises(ApiError):
        validate_url(url)


@pytest.mark.parametrize("name", [".github", "_tools", "-example", "Hello-World"])
def test_api_and_worker_accept_the_same_repository_names(name: str) -> None:
    from trace_harbor_api.engine import validate_url as validate_engine_url

    url = f"https://github.com/octocat/{name}"
    assert validate_url(url) == url
    assert validate_engine_url(url) == ("octocat", name)


def test_auth_scope_csrf_and_session_cleanup(tmp_path: Path) -> None:
    application = create_app(settings(tmp_path))
    with TestClient(application) as client:
        assert client.get("/jobs/recent").status_code == 401
        assert client.post("/auth/local").status_code == 415
        assert (
            client.post(
                "/auth/local", json={}, headers={"Origin": "https://evil.example"}
            ).status_code
            == 403
        )
        payload = login(client)
        contract("Session", payload)
        assert client.cookies.get("th_session")
        assert client.get("/github/repos").json()["error"]["code"] == "GITHUB_SIGN_IN_REQUIRED"
        assert client.post("/auth/logout", json={}).json() == {"ok": True}
        assert client.get("/session").json()["user"] is None


def test_local_session_is_unavailable_to_remote_or_production(tmp_path: Path) -> None:
    real_settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'other.sqlite3'}",
        local_mode=True,
        worker_isolation="local",
    )
    with TestClient(create_app(real_settings), base_url="http://evil.example") as client:
        assert client.post("/auth/local", json={}).status_code == 400
        assert client.get("/session").status_code == 400
    production = Settings(
        database_url=f"sqlite:///{tmp_path / 'production.sqlite3'}",
        local_mode=False,
        session_secret="x" * 40,
        frontend_url="https://example.org",
        callback_url="https://example.org/api/auth/github/callback",
        testing=True,
    )
    with TestClient(create_app(production), base_url="https://example.org") as client:
        assert client.post("/auth/local", json={}).status_code == 404


def test_fixture_routes_contracts_and_cross_user_access(tmp_path: Path) -> None:
    application = create_app(settings(tmp_path))
    with TestClient(application) as owner:
        login(owner)
        result = owner.post("/demo", json={})
        assert result.status_code == 200, result.text
        repo_id = result.json()["repoId"]
        summary = owner.get(f"/repo/{repo_id}/summary")
        assert summary.json()["stats"]["sourceDefinitions"] == 3
        assert summary.json()["repo"]["origin"] == "fixture"
        contract("Summary", summary.json())
        assert "private" in summary.headers["cache-control"]
        assert (
            owner.get(
                f"/repo/{repo_id}/summary", headers={"If-None-Match": summary.headers["etag"]}
            ).status_code
            == 304
        )
        assert owner.post("/demo", json={}).json()["repoId"] == repo_id
        graph = owner.get(f"/repo/{repo_id}/graph?limit=2").json()
        contract("Graph", graph)
        assert len(graph["nodes"]) == 2 and graph["truncated"]
        graph = owner.get(f"/repo/{repo_id}/graph").json()
        node_id = graph["nodes"][0]["id"]
        contract("NodeDetail", owner.get(f"/repo/{repo_id}/node/{node_id}").json())
        hotpaths = owner.get(f"/repo/{repo_id}/hotpaths?pageSize=1").json()
        assert len(hotpaths["items"]) == 1
        row_id = hotpaths["items"][0]["id"]
        contract("HotpathDetail", owner.get(f"/repo/{repo_id}/hotpaths/{row_id}").json())
        contract("Archaeology", owner.get(f"/repo/{repo_id}/archaeology").json())
        contract("Files", owner.get(f"/repo/{repo_id}/files").json())
        contract(
            "FileDetail",
            owner.get(f"/repo/{repo_id}/file", params={"path": "src/helpers.py"}).json(),
        )
        assert owner.get(f"/repo/{repo_id}/files", params={"parent": "../"}).status_code == 422
        brief = owner.get(f"/repo/{repo_id}/artifacts/AGENT_BRIEF").json()
        contract("Artifact", brief)
        downloaded = owner.get(f"/repo/{repo_id}/artifacts.zip")
        with zipfile.ZipFile(io.BytesIO(downloaded.content)) as archive:
            assert archive.read("docs/codebase/AGENT_BRIEF.md").decode() == brief["markdown"]
            assert len(archive.namelist()) == 17
        stranger = TestClient(application)
        login(stranger)
        for suffix in [
            "summary",
            "graph",
            "archaeology",
            "files",
            "artifacts.zip",
            "artifacts",
            "artifacts/AGENT_BRIEF",
        ]:
            assert stranger.get(f"/repo/{repo_id}/{suffix}").status_code == 404
        assert stranger.delete(f"/repo/{repo_id}", headers=HEADERS).status_code == 404
        assert stranger.post(f"/repo/{repo_id}/reanalyze", json={}).status_code == 404
        assert owner.delete(f"/repo/{repo_id}", headers=HEADERS).status_code == 200
        assert owner.get(f"/repo/{repo_id}/summary").status_code == 404


def test_job_lifecycle_atomic_reanalysis_and_daily_limit(tmp_path: Path) -> None:
    calls = 0

    async def analyze(url: str, progress: Any) -> dict[str, Any]:
        nonlocal calls
        calls += 1
        await progress("clone")
        await progress("extract")
        if calls == 2:
            raise RuntimeError("secret repository content must not leak")
        await progress("export")
        data = copy.deepcopy(load_fixture_snapshot())
        data["repo"].update(origin="live", url=url)
        return data

    application = create_app(settings(tmp_path, daily_jobs=2), analyze)
    with TestClient(application) as client:
        login(client)
        assert client.post("/analyze", json={"url": "https://evil.example/x/y"}).status_code == 422
        started = client.post("/analyze", json={"url": "https://github.com/octocat/Hello-World"})
        assert started.status_code == 202
        data = started.json()
        result = wait_terminal(client, data["jobId"])
        assert result["state"] == "completed", result
        contract("Job", result)
        assert all(step["state"] == "done" for step in result["steps"])
        repo_id = data["repoId"]
        old = client.get(f"/repo/{repo_id}/summary").json()
        rerun = client.post(f"/repo/{repo_id}/reanalyze", json={}).json()
        failed = wait_terminal(client, rerun["jobId"])
        assert failed["state"] == "failed"
        assert "secret" not in json.dumps(failed)
        assert client.get(f"/repo/{repo_id}/summary").json() == old
        assert (
            client.post(f"/repo/{repo_id}/reanalyze", json={}).json()["error"]["code"]
            == "DAILY_LIMIT"
        )
        stranger = TestClient(application)
        login(stranger)
        assert stranger.get(f"/job/{data['jobId']}").status_code == 404
        assert stranger.get("/jobs/recent").json()["items"] == []
        assert client.delete("/account", headers=HEADERS).status_code == 200
        assert client.get("/jobs/recent").status_code == 401


def test_one_active_job_and_delete_cancels_work(tmp_path: Path) -> None:
    started = threading.Event()
    cleaned_up = threading.Event()

    async def slow(_url: str, progress: Any) -> dict[str, Any]:
        await progress("clone")
        started.set()
        try:
            await asyncio.sleep(60)
            return load_fixture_snapshot()
        finally:
            cleaned_up.set()

    application = create_app(settings(tmp_path), slow)
    with TestClient(application) as client:
        login(client)
        job = client.post("/analyze", json={"url": "https://github.com/octocat/Hello-World"}).json()
        assert started.wait(2)
        busy = client.post("/analyze", json={"url": "https://github.com/octocat/Hello-World"})
        assert busy.status_code == 409
        assert client.delete(f"/repo/{job['repoId']}", headers=HEADERS).status_code == 200
        assert cleaned_up.is_set()
        assert client.get(f"/job/{job['jobId']}").status_code == 404
        assert client.get("/jobs/recent").json()["total"] == 0


def test_queued_job_resumes_after_application_restart(tmp_path: Path) -> None:
    configured = settings(tmp_path)
    application = create_app(configured)
    with TestClient(application) as client:
        owner_id = login(client)["user"]["id"]
        cookies = dict(client.cookies)

    # Persist after shutdown, so the first worker never observes this queued job.
    queued = application.state.jobs.enqueue(owner_id, "https://github.com/octocat/Hello-World")
    application.state.store.engine.dispose()

    async def analyze(_url: str, progress: Any) -> dict[str, Any]:
        await progress("clone")
        await progress("extract")
        await progress("export")
        return load_fixture_snapshot()

    with TestClient(create_app(configured, analyze)) as resumed:
        resumed.cookies.update(cookies)
        result = wait_terminal(resumed, queued["jobId"])
        contract("Job", result)
        assert result["state"] == "completed"
        assert result["finishedAt"] is not None
        assert resumed.get(f"/repo/{queued['repoId']}/summary").status_code == 200


def test_shutdown_cancels_active_worker_and_persists_failure(tmp_path: Path) -> None:
    started = threading.Event()
    cleaned_up = threading.Event()

    async def analyze(_url: str, progress: Any) -> dict[str, Any]:
        await progress("clone")
        started.set()
        try:
            await asyncio.sleep(60)
            return load_fixture_snapshot()
        finally:
            cleaned_up.set()

    configured = settings(tmp_path)
    with TestClient(create_app(configured, analyze)) as client:
        login(client)
        job = client.post("/analyze", json={"url": "https://github.com/octocat/Hello-World"}).json()
        assert started.wait(2)
    assert cleaned_up.is_set()
    store = Store(configured.database_url)
    with store.session() as db:
        record = db.get(JobRecord, job["jobId"])
        assert record is not None
        assert record.state == "failed"
        assert record.data["error"]["code"] == "WORKER_STOPPED"
        assert record.data["steps"][0]["state"] == "failed"
        contract("Job", record.data)
    store.engine.dispose()


def test_invalid_output_fails_without_storing_and_worker_continues(tmp_path: Path) -> None:
    calls = 0

    async def analyze(_url: str, progress: Any) -> dict[str, Any]:
        nonlocal calls
        calls += 1
        await progress("export")
        data = load_fixture_snapshot()
        if calls == 1:
            data["confidence"]["EXTRACTED"] = -1
        return data

    with TestClient(create_app(settings(tmp_path), analyze)) as client:
        login(client)
        failed = client.post(
            "/analyze", json={"url": "https://github.com/octocat/Hello-World"}
        ).json()
        result = wait_terminal(client, failed["jobId"])
        contract("Job", result)
        assert result["state"] == "failed"
        assert result["error"]["code"] == "INVALID_ENGINE_OUTPUT"
        assert client.get(f"/repo/{failed['repoId']}/summary").status_code == 409
        retry = client.post(f"/repo/{failed['repoId']}/reanalyze", json={}).json()
        assert wait_terminal(client, retry["jobId"])["state"] == "completed"


def test_stored_snapshot_switches_atomically_and_survives_restart(tmp_path: Path) -> None:
    """Two explicitly crafted generations verify publication, not engine analysis claims."""
    exporting = threading.Event()
    release = threading.Event()
    calls = 0

    async def analyze(url: str, progress: Any) -> dict[str, Any]:
        nonlocal calls
        calls += 1
        data = load_fixture_snapshot()
        data["repo"].update(origin="live", url=url)
        await progress("export")
        if calls == 2:
            exporting.set()
            async with asyncio.timeout(10):
                while not release.is_set():
                    await asyncio.sleep(0.01)
            data["repo"]["analyzedCommit"] = "b" * 40
            data["repo"]["analyzedAt"] = "2026-12-27T12:00:00Z"
            data["files"] = [f for f in data["files"] if f["path"] != "notes.xyz"]
            data["stats"]["unsupportedFiles"] = 0
            for artifact in data["artifacts"]:
                artifact["analyzedCommit"] = "b" * 40
                artifact["markdown"] += "\nSecond synthetic test generation.\n"
        elif calls == 3:
            # Schema-valid output, but a broken reference must roll back publication.
            data["edges"][0]["target"] = "missing-node"
        return data

    configured = settings(tmp_path)
    with TestClient(create_app(configured, analyze)) as client:
        login(client)
        cookies = dict(client.cookies)
        first = client.post(
            "/analyze", json={"url": "https://github.com/octocat/Hello-World"}
        ).json()
        assert wait_terminal(client, first["jobId"])["state"] == "completed"
        base = f"/repo/{first['repoId']}"
        before = client.get(base + "/summary")
        original_brief = client.get(base + "/artifacts/AGENT_BRIEF").json()
        second = client.post(base + "/reanalyze", json={}).json()
        try:
            assert exporting.wait(2)
            assert client.get(f"/job/{second['jobId']}").json()["state"] == "running"
            assert client.get(base + "/summary").json() == before.json()
            assert client.get(base + "/artifacts/AGENT_BRIEF").json() == original_brief
            assert client.get(base + "/file", params={"path": "notes.xyz"}).status_code == 200
        finally:
            release.set()
        assert wait_terminal(client, second["jobId"])["state"] == "completed"
        after = client.get(base + "/summary", headers={"If-None-Match": before.headers["etag"]})
        assert after.status_code == 200
        assert after.json()["repo"]["analyzedCommit"] == "b" * 40
        assert after.json()["stats"]["unsupportedFiles"] == 0
        brief = client.get(base + "/artifacts/AGENT_BRIEF").json()
        assert brief["analyzedCommit"] == after.json()["repo"]["analyzedCommit"]
        assert brief["markdown"].endswith("Second synthetic test generation.\n")
        assert client.get(base + "/file", params={"path": "notes.xyz"}).status_code == 404
        assert (
            client.get(
                base + "/summary", headers={"If-None-Match": after.headers["etag"]}
            ).status_code
            == 304
        )
        third = client.post(base + "/reanalyze", json={}).json()
        failed = wait_terminal(client, third["jobId"])
        assert failed["error"]["code"] == "INVALID_ENGINE_OUTPUT"
        assert client.get(base + "/summary").json() == after.json()
        assert client.get(base + "/artifacts/AGENT_BRIEF").json() == brief

    async def engine_must_not_run(_url: str, _progress: Any) -> dict[str, Any]:
        raise AssertionError("Stored reads must not invoke extraction")

    with TestClient(create_app(configured, engine_must_not_run)) as restarted:
        restarted.cookies.update(cookies)
        assert restarted.get(base + "/summary").json() == after.json()
        assert restarted.get(base + "/artifacts/AGENT_BRIEF").json() == brief
        for suffix, schema_name in [
            ("graph", "Graph"),
            ("hotpaths", "Hotpaths"),
            ("archaeology", "Archaeology"),
            ("files", "Files"),
        ]:
            response = restarted.get(base + "/" + suffix)
            assert response.status_code == 200
            contract(schema_name, response.json())


def test_restart_marks_running_jobs_failed(tmp_path: Path) -> None:
    database = settings(tmp_path).database_url
    application = create_app(settings(tmp_path), analyze=None)
    with TestClient(application) as client:
        login(client)
        # Insert a durable queued job without waking the worker, then simulate a crash state.
        with application.state.store.sessions.begin() as db:
            user_id = client.get("/session").json()["user"]["id"]
            from trace_harbor_api.store import Repository

            db.add(
                Repository(
                    id="repo",
                    owner_id=user_id,
                    url="https://github.com/o/r",
                    name="o/r",
                    snapshot=None,
                )
            )
            db.flush()
            db.add(
                JobRecord(
                    id="job",
                    owner_id=user_id,
                    repo_id="repo",
                    state="running",
                    created=time.time(),
                    data={"state": "running", "steps": [{"state": "active"}], "startedAt": None},
                )
            )
    recovered = Store(database)
    recovered.initialize()
    with recovered.session() as db:
        record = db.scalar(select(JobRecord).where(JobRecord.id == "job"))
        assert record is not None and record.state == "failed"
        assert record.data["error"]["code"] == "WORKER_RESTARTED"
        assert record.data["steps"][0]["state"] == "failed"
    recovered.engine.dispose()


def test_deleting_results_does_not_reset_daily_quota(tmp_path: Path) -> None:
    async def completed(url: str, progress: Any) -> dict[str, Any]:
        await progress("export")
        data = load_fixture_snapshot()
        data["repo"].update(origin="live", url=url)
        return data

    with TestClient(create_app(settings(tmp_path, daily_jobs=1), completed)) as client:
        login(client)
        url = "https://github.com/octocat/Hello-World"
        created = client.post("/analyze", json={"url": url}).json()
        assert wait_terminal(client, created["jobId"])["state"] == "completed"
        client.delete(f"/repo/{created['repoId']}", headers=HEADERS)
        assert client.post("/analyze", json={"url": url}).json()["error"]["code"] == "DAILY_LIMIT"


def test_oauth_state_mismatch_is_rejected_before_network(tmp_path: Path) -> None:
    configured = settings(
        tmp_path,
        github_client_id="test-client",
        github_client_secret="test-secret",
        session_secret="x" * 40,
    )
    with TestClient(create_app(configured), follow_redirects=False) as client:
        response = client.get("/auth/github")
        assert response.status_code == 302
        assert response.headers["location"].startswith("https://github.com/login/oauth/authorize?")
        assert "code_challenge=" in response.headers["location"]
        assert "HttpOnly" in response.headers["set-cookie"]
        callback = client.get("/auth/github/callback?code=not-real&state=wrong")
        assert callback.status_code == 400
        assert callback.json()["error"]["code"] == "INVALID_OAUTH_STATE"


def test_oversized_chunked_body_is_rejected(tmp_path: Path) -> None:
    with TestClient(create_app(settings(tmp_path))) as client:
        login(client)
        response = client.post(
            "/analyze", content=iter([b'{"url":"', b"x" * 20_000, b'"}']), headers=HEADERS
        )
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"
