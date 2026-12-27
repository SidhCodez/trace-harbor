"""M4: owner-scoped, bounded graph and independently paginated node inspection."""

import json
from collections import Counter
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from trace_harbor_api.config import ROOT, Settings
from trace_harbor_api.main import create_app
from trace_harbor_api.snapshot import load_fixture_snapshot
from trace_harbor_api.store import Repository

SCHEMA = json.loads((ROOT / "packages/contracts/schema.json").read_text())


@pytest.fixture
def map_client(tmp_path: Path):
    app = create_app(
        Settings(
            database_url=f"sqlite:///{tmp_path / 'map.sqlite3'}", local_mode=True, testing=True
        )
    )
    with TestClient(app) as client:
        assert client.post("/auth/local", json={}).status_code == 200
        repo_id = client.post("/demo", json={}).json()["repoId"]
        yield client, app, repo_id


def replace_snapshot(app, repo_id, snapshot):
    # Explicitly synthetic stress data; never imported as product/demo engine output.
    with app.state.store.sessions.begin() as db:
        repo = db.get(Repository, repo_id)
        repo.snapshot = snapshot


def assert_contract(name, response):
    assert response.status_code == 200, response.text
    Draft202012Validator({"$ref": f"#/$defs/{name}", "$defs": SCHEMA["$defs"]}).validate(
        response.json()
    )


def test_saved_map_and_node_details_match_real_engine_fixture(map_client):
    client, _, repo_id = map_client
    response = client.get(f"/repo/{repo_id}/graph")
    assert_contract("Graph", response)
    assert response.json() == json.loads((ROOT / "fixtures/web/graph.json").read_text())
    assert "private" in response.headers["cache-control"]
    assert (
        client.get(
            f"/repo/{repo_id}/graph", headers={"If-None-Match": response.headers["etag"]}
        ).status_code
        == 304
    )
    expected = json.loads((ROOT / "fixtures/web/nodes.json").read_text())
    for node_id, detail in expected.items():
        result = client.get(f"/repo/{repo_id}/node/{node_id}")
        assert_contract("NodeDetail", result)
        assert result.json() == detail
    main = next(v for v in expected.values() if v["node"]["name"] == "src/main.py::main")
    assert [(r["name"], r["kind"], r["confidence"]) for r in main["imports"]] == [
        ("src/helpers.py::greet", "CALLS", "EXTRACTED")
    ]
    assert main["confidence"] == {"EXTRACTED": 2, "INFERRED": 0, "AMBIGUOUS": 0}


@pytest.mark.parametrize("query", ["limit=0", "limit=1001", "limit=300.5", "limit=abc"])
def test_graph_limit_validation(map_client, query):
    client, _, repo_id = map_client
    response = client.get(f"/repo/{repo_id}/graph?{query}")
    assert response.status_code == 422 and "error" in response.json()


def test_node_and_edge_caps_exclude_dangling_endpoints(map_client):
    client, app, repo_id = map_client
    snapshot = load_fixture_snapshot()
    template = snapshot["nodes"][0]
    snapshot["nodes"] = [{**template, "id": f"n{i}", "name": f"file-{i:04}"} for i in range(1005)]
    edge = snapshot["edges"][0]
    snapshot["edges"] = [
        {**edge, "id": f"e{i}", "source": "n0", "target": "n1"} for i in range(2007)
    ]
    snapshot["edges"].insert(0, {**edge, "id": "outside", "source": "n0", "target": "n1004"})
    replace_snapshot(app, repo_id, snapshot)
    for limit in [300, 1000]:
        result = client.get(f"/repo/{repo_id}/graph?limit={limit}")
        assert_contract("Graph", result)
        data = result.json()
        assert len(data["nodes"]) == limit and data["nodeLimit"] == limit
        assert len(data["edges"]) == data["edgeLimit"] == 2000
        assert data["totalNodes"] == 1005 and data["totalEdges"] == 2008 and data["truncated"]
        ids = {n["id"] for n in data["nodes"]}
        assert all(e["source"] in ids and e["target"] in ids for e in data["edges"])
        assert len(result.content) < 1_048_576


def test_node_pages_are_independent_and_counts_cover_all_incident_edges(map_client):
    client, app, repo_id = map_client
    snapshot = load_fixture_snapshot()
    template = snapshot["nodes"][0]
    snapshot["nodes"] = [{**template, "id": f"n{i}", "name": f"symbol-{i}"} for i in range(189)]
    edge = snapshot["edges"][0]
    tags = ["EXTRACTED", "INFERRED", "AMBIGUOUS"]
    snapshot["edges"] = [
        {
            **edge,
            "id": f"out{i}",
            "source": "n0",
            "target": f"n{i + 1}",
            "kind": "CALLS",
            "confidence": tags[i % 3],
        }
        for i in range(105)
    ]
    snapshot["edges"] += [
        {
            **edge,
            "id": f"in{i}",
            "source": f"n{i + 106}",
            "target": "n0",
            "kind": "IMPORTS",
            "confidence": "EXTRACTED",
        }
        for i in range(83)
    ]
    snapshot["edges"] += [
        {
            **edge,
            "id": "self",
            "source": "n0",
            "target": "n0",
            "kind": "CALLS",
            "confidence": "AMBIGUOUS",
        },
        {
            **edge,
            "id": "defines",
            "source": "n0",
            "target": "n1",
            "kind": "DEFINES",
            "confidence": "EXTRACTED",
        },
    ]
    replace_snapshot(app, repo_id, snapshot)
    first = client.get(f"/repo/{repo_id}/node/n0")
    assert_contract("NodeDetail", first)
    data = first.json()
    assert len(data["imports"]) == len(data["dependents"]) == data["pageSize"] == 40
    assert data["importsTotal"] == 106 and data["dependentsTotal"] == 84
    assert data["confidence"] == dict(Counter(e["confidence"] for e in snapshot["edges"]))
    second = client.get(f"/repo/{repo_id}/node/n0?importsPage=2&dependentsPage=3")
    assert_contract("NodeDetail", second)
    assert second.json()["imports"][0]["nodeId"] == "n41"
    assert len(second.json()["dependents"]) == 4
    assert second.json()["confidence"] == data["confidence"]
    tail = client.get(f"/repo/{repo_id}/node/n0?importsPage=10000").json()
    assert tail["importsPage"] == 3 and len(tail["imports"]) == 26
    assert client.get(f"/repo/{repo_id}/node/n0?pageSize=101").status_code == 422
    assert client.get(f"/repo/{repo_id}/node/n0?importsPage=0").status_code == 422
    assert client.get(f"/repo/{repo_id}/node/missing").status_code == 404


def test_map_ownership_is_checked_before_cache_or_node_lookup(map_client):
    owner, app, repo_id = map_client
    graph = owner.get(f"/repo/{repo_id}/graph")
    node_id = graph.json()["nodes"][0]["id"]
    detail = owner.get(f"/repo/{repo_id}/node/{node_id}")
    stranger = TestClient(app)
    assert stranger.get(f"/repo/{repo_id}/graph").status_code == 401
    assert stranger.post("/auth/local", json={}).status_code == 200
    for suffix, etag in [
        ("graph", graph.headers["etag"]),
        (f"node/{node_id}", detail.headers["etag"]),
    ]:
        response = stranger.get(f"/repo/{repo_id}/{suffix}", headers={"If-None-Match": etag})
        assert response.status_code == 404
        assert "etag" not in response.headers


def test_oversized_graph_fails_with_safe_error_instead_of_an_unbounded_response(map_client):
    client, app, repo_id = map_client
    snapshot = load_fixture_snapshot()
    snapshot["nodes"][0]["name"] = "x" * 1_048_577
    replace_snapshot(app, repo_id, snapshot)
    result = client.get(f"/repo/{repo_id}/graph")
    assert result.status_code == 413
    assert result.json()["error"]["code"] == "RESULT_TOO_LARGE"
    assert len(result.content) < 1000
