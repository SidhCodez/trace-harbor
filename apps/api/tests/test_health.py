import json
from pathlib import Path

from fastapi.testclient import TestClient
from jsonschema import validate

from trace_harbor_api.main import app


def test_health_matches_shared_contract():
    schema = json.loads(
        (Path(__file__).parents[3] / "packages/contracts/health.schema.json").read_text()
    )
    response = TestClient(app, base_url="http://localhost:5173").get("/health")
    assert response.status_code == 200
    validate(response.json(), schema)
