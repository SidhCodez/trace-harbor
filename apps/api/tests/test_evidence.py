"""M5 stored evidence, independent pagination, privacy and owner boundaries."""

import copy
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from trace_harbor_api.config import ROOT, Settings
from trace_harbor_api.main import create_app
from trace_harbor_api.read_model import file_detail, hotpath_detail
from trace_harbor_api.snapshot import load_fixture_snapshot
from trace_harbor_api.store import Repository

SCHEMA = json.loads((ROOT / "packages/contracts/schema.json").read_text())
EVIDENCE = json.loads((ROOT / "fixtures/web/evidence.json").read_text())


@pytest.fixture
def evidence_client(tmp_path: Path):
    app = create_app(
        Settings(
            database_url=f"sqlite:///{tmp_path / 'evidence.sqlite3'}", local_mode=True, testing=True
        )
    )
    with TestClient(app) as client:
        client.post("/auth/local", json={})
        repo_id = client.post("/demo", json={}).json()["repoId"]
        yield client, app, repo_id


def replace_snapshot(app, repo_id, snapshot):
    with app.state.store.sessions.begin() as db:
        db.get(Repository, repo_id).snapshot = snapshot


def validate(name, response):
    assert response.status_code == 200, response.text
    data = response.json()
    Draft202012Validator({"$ref": f"#/$defs/{name}", "$defs": SCHEMA["$defs"]}).validate(data)
    return data


def test_saved_m5_responses_match_real_fixture_and_cache(evidence_client):
    client, _, repo = evidence_client
    cases = [
        ("Hotpaths", "hotpaths", EVIDENCE["hotpaths"]),
        ("Archaeology", "archaeology", EVIDENCE["archaeology"]),
        *[
            ("HotpathDetail", f"hotpaths/{key}?pageSize=20", value)
            for key, value in EVIDENCE["details"].items()
        ],
        *[("FileDetail", f"file?path={key}", value) for key, value in EVIDENCE["files"].items()],
        *[("Files", f"files?parent={key}", value) for key, value in EVIDENCE["tree"].items()],
    ]
    for name, suffix, expected in cases:
        response = client.get(f"/repo/{repo}/{suffix}")
        assert validate(name, response) == expected
        assert "private" in response.headers["cache-control"]
        assert (
            client.get(
                f"/repo/{repo}/{suffix}", headers={"If-None-Match": response.headers["etag"]}
            ).status_code
            == 304
        )
        assert "@" not in response.text


def test_definitions_are_actual_edges_and_projection_does_not_mutate_snapshot():
    snapshot = load_fixture_snapshot()
    original = copy.deepcopy(snapshot)
    detail = file_detail(snapshot, "src/helpers.py")
    assert len(detail["symbols"]) == len(detail["definitions"]) == 3
    assert {e["kind"] for e in detail["definitions"]} == {"DEFINES"}
    assert {e["confidence"] for e in detail["definitions"]} == {"EXTRACTED"}
    assert detail["history"]["busFactor"] == 1
    assert detail["history"]["authors"][0]["sharePercent"] == 100
    assert file_detail(snapshot, "src/main.py")["history"]["unavailableReason"] == "not_exported"
    assert file_detail(snapshot, "notes.xyz")["definitions"] == []
    assert snapshot == original
    # Synthetic uncertainty verifies preservation; absent evidence never gains a tag.
    definition = next(e for e in snapshot["edges"] if e["kind"] == "DEFINES")
    definition["confidence"] = "AMBIGUOUS"
    matching = next(n for n in snapshot["nodes"] if n["id"] == definition["source"])
    assert "AMBIGUOUS" in {
        e["confidence"] for e in file_detail(snapshot, matching["path"])["definitions"]
    }
    snapshot["edges"] = [e for e in snapshot["edges"] if e["kind"] != "DEFINES"]
    assert file_detail(snapshot, "src/helpers.py")["definitions"] == []


@pytest.mark.parametrize("sort", ["callers", "EXTRACTED", "INFERRED", "AMBIGUOUS"])
def test_thousand_symbols_sort_filter_and_clamped_pages(evidence_client, sort):
    client, app, repo = evidence_client
    snapshot = load_fixture_snapshot()
    row = snapshot["hotpaths"][0]
    # Explicit synthetic stress data, never published as engine evidence.
    rows = [
        {
            **row,
            "id": f"row-{i}",
            "name": f"symbol-{i:04}",
            "callers": i,
            "language": "python" if i % 2 else "javascript",
            "confidence": {"EXTRACTED": 1000 - i, "INFERRED": i % 7, "AMBIGUOUS": i % 3},
        }
        for i in range(1000)
    ]
    snapshot["hotpaths"] = rows
    replace_snapshot(app, repo, snapshot)
    expected = sorted(
        [r for r in rows if r["language"] == "python"],
        key=lambda r: (-(r["callers"] if sort == "callers" else r["confidence"][sort]), r["name"]),
    )
    data = validate(
        "Hotpaths",
        client.get(f"/repo/{repo}/hotpaths?sort={sort}&language=python&page=2&pageSize=25"),
    )
    assert data["items"] == expected[25:50] and data["total"] == 500
    tail = client.get(f"/repo/{repo}/hotpaths?page=10000").json()
    assert tail["page"] == 40 and len(tail["items"]) == 25
    empty = client.get(f"/repo/{repo}/hotpaths?language=unknown&page=10000").json()
    assert empty["items"] == [] and empty["page"] == 1


def test_hotpath_pages_preserve_identity_totals_and_history_scope(evidence_client):
    client, app, repo = evidence_client
    snapshot = load_fixture_snapshot()
    row = snapshot["hotpaths"][0]
    node = snapshot["nodes"][0]
    snapshot["nodes"] += [{**node, "id": f"extra{i}", "name": f"extra{i}"} for i in range(45)]
    edge = snapshot["edges"][0]
    snapshot["edges"] += [
        {
            **edge,
            "id": f"in{i}",
            "source": f"extra{i}",
            "target": row["id"],
            "kind": "CALLS",
            "confidence": "AMBIGUOUS",
        }
        for i in range(45)
    ]
    snapshot["edges"] += [
        {
            **edge,
            "id": f"out{i}",
            "source": row["id"],
            "target": f"extra{i}",
            "kind": "CALLS",
            "confidence": "INFERRED",
        }
        for i in range(25)
    ]
    history = next(f["history"] for f in snapshot["files"] if f["path"] == row["path"])
    history["totalCommits"] = 100
    history["recentCommitsTruncated"] = True
    replace_snapshot(app, repo, snapshot)
    data = validate(
        "HotpathDetail",
        client.get(
            f"/repo/{repo}/hotpaths/{row['id']}?callersPage=2&calleesPage=3&commitsPage=2&pageSize=2"
        ),
    )
    assert data["symbol"] == row
    assert data["callersTotal"] == 46 and len(data["callers"]) == 2
    assert data["calleesTotal"] == 25 and len(data["callees"]) == 2
    assert data["commitsTotal"] == 3 and len(data["commits"]) == 1
    assert data["callersPage"] == data["commitsPage"] == 2 and data["calleesPage"] == 3
    assert data["historyTotalCommits"] == 100 and data["recentCommitsTruncated"]
    assert hotpath_detail(snapshot, row["id"], callers_page=10000)["callersPage"] == 2
    history.pop("recentCommitsTruncated")
    assert hotpath_detail(snapshot, row["id"])["recentCommitsTruncated"] is None
    for reason in ["not_exported", "no_history_in_window"]:
        history.update(available=False, unavailableReason=reason, totalCommits=0, commits=[])
        detail = hotpath_detail(snapshot, row["id"])
        assert not detail["historyAvailable"] and detail["historyUnavailableReason"] == reason


def test_all_m5_queries_check_owner_before_cache_or_lookup(evidence_client):
    owner, app, repo = evidence_client
    row = EVIDENCE["hotpaths"]["items"][0]
    stranger = TestClient(app)
    suffixes = [
        "hotpaths",
        f"hotpaths/{row['id']}",
        "archaeology",
        "files",
        "file?path=src/main.py",
    ]
    for suffix in suffixes:
        assert stranger.get(f"/repo/{repo}/{suffix}").status_code == 401
    stranger.post("/auth/local", json={})
    for suffix in suffixes:
        response = owner.get(f"/repo/{repo}/{suffix}")
        denied = stranger.get(
            f"/repo/{repo}/{suffix}", headers={"If-None-Match": response.headers["etag"]}
        )
        assert denied.status_code == 404 and "etag" not in denied.headers


@pytest.mark.parametrize(
    "query", ["pageSize=101", "callersPage=0", "calleesPage=abc", "commitsPage=1.5"]
)
def test_hotpath_query_validation(evidence_client, query):
    client, _, repo = evidence_client
    row = EVIDENCE["hotpaths"]["items"][0]
    response = client.get(f"/repo/{repo}/hotpaths/{row['id']}?{query}")
    assert response.status_code == 422 and "error" in response.json()
