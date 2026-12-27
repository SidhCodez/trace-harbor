"""Opt-in PostgreSQL test: each test owns and drops only its random schema."""

import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.schema import CreateSchema, DropSchema
from test_platform import login, wait_terminal

from trace_harbor_api.config import Settings
from trace_harbor_api.main import create_app
from trace_harbor_api.snapshot import load_fixture_snapshot

pytestmark = pytest.mark.postgres


@pytest.fixture
def postgres_settings():
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set TEST_POSTGRES_URL to an explicitly disposable PostgreSQL database")
    schema = "trace_test_" + uuid.uuid4().hex
    admin = create_engine(url, hide_parameters=True)
    with admin.begin() as connection:
        connection.execute(CreateSchema(schema))
    scoped = make_url(url).update_query_dict({"options": "-csearch_path=" + schema})
    try:
        yield Settings(
            database_url=scoped.render_as_string(hide_password=False), local_mode=True, testing=True
        )
    finally:
        with admin.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True))
        admin.dispose()


def test_postgres_jobs_atomic_replacement_owner_isolation_restart_and_delete(postgres_settings):
    calls = 0

    async def analyze(url, progress):
        nonlocal calls
        calls += 1
        await progress("extract")
        data = load_fixture_snapshot()
        data["repo"].update(origin="live", url=url)
        if calls == 2:
            data["edges"][0]["target"] = "missing"
        return data

    app = create_app(postgres_settings, analyze)
    with TestClient(app) as owner:
        login(owner)
        cookies = dict(owner.cookies)
        job = owner.post("/analyze", json={"url": "https://github.com/octocat/Hello-World"}).json()
        assert wait_terminal(owner, job["jobId"])["state"] == "completed"
        base = "/repo/" + job["repoId"]
        original = owner.get(base + "/summary").json()
        repeat = owner.post(base + "/reanalyze", json={}).json()
        assert wait_terminal(owner, repeat["jobId"])["state"] == "failed"
        assert owner.get(base + "/summary").json() == original
        stranger = TestClient(app)
        login(stranger)
        assert stranger.get(base + "/artifacts.zip").status_code == 404
        assert stranger.request("DELETE", "/account", json={}).status_code == 200
        with pytest.raises(RuntimeError, match="Another Trace Harbor"):
            with TestClient(create_app(postgres_settings)):
                pass
    with TestClient(create_app(postgres_settings)) as owner:
        owner.cookies.update(cookies)
        assert owner.get(base + "/summary").json() == original
        assert owner.request("DELETE", "/account", json={}).status_code == 200
        assert owner.get(base + "/summary").status_code == 401
