"""Offline artifact delivery, provenance, safety and owner isolation."""

import copy
import io
import json
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_platform import contract, login, settings

from trace_harbor_api.artifacts import (
    MAX_SHIM_BYTES,
    SHIM_PATHS,
    bundle_manifest,
    bundle_zip,
    capture_shims,
    existing_shims,
)
from trace_harbor_api.errors import ApiError
from trace_harbor_api.jobs import prepare_snapshot
from trace_harbor_api.main import create_app
from trace_harbor_api.snapshot import load_fixture_snapshot


def test_download_is_owner_scoped_and_preserves_every_stored_byte(tmp_path):
    application = create_app(settings(tmp_path))
    with TestClient(application) as owner:
        login(owner)
        repo_id = owner.post("/demo", json={}).json()["repoId"]
        base = f"/repo/{repo_id}"
        manifest = owner.get(base + "/artifacts").json()
        contract("ArtifactBundle", manifest)
        assert manifest["shimStatus"] == "captured"
        assert manifest["shimSource"] == "fixture_probe"
        assert set(manifest["shimPaths"]) == set(SHIM_PATHS)
        downloaded = owner.get(base + "/artifacts.zip")
        assert downloaded.headers["content-type"] == "application/zip"
        assert downloaded.headers["cache-control"] == "private, no-store"
        saved = load_fixture_snapshot()
        with zipfile.ZipFile(io.BytesIO(downloaded.content)) as archive:
            assert len(archive.namelist()) == 17
            assert json.loads(archive.read("trace-harbor-manifest.json")) == manifest
            for artifact in saved["artifacts"]:
                response = owner.get(base + "/artifacts/" + artifact["name"])
                assert response.json()["markdown"] == artifact["markdown"]
                assert (
                    archive.read(f"docs/codebase/{artifact['name']}.md")
                    == artifact["markdown"].encode()
                )
            for shim in saved["shimExport"]["files"]:
                assert archive.read(shim["path"]) == shim["content"].encode()
        stranger = TestClient(application)
        login(stranger)
        for path in ["/artifacts", "/artifacts.zip", "/artifacts/AGENT_BRIEF"]:
            assert stranger.get(base + path).status_code == 404
        assert owner.get(base + "/artifacts/UNKNOWN").status_code == 404


def test_legacy_snapshot_bundle_is_explicitly_partial_and_retains_crlf():
    snapshot = load_fixture_snapshot()
    snapshot.pop("shimExport")
    snapshot["artifacts"][0]["markdown"] = "# Original\r\n\r\n  [INFERRED]\r\n"
    manifest = bundle_manifest(snapshot)
    assert manifest["shimStatus"] == "not_captured"
    assert manifest["shimPaths"] == []
    assert manifest["shimCapturedAt"] is None
    prepare_snapshot(snapshot, "legacy")
    with zipfile.ZipFile(io.BytesIO(bundle_zip(snapshot))) as archive:
        assert archive.read("docs/codebase/MAP.md") == b"# Original\r\n\r\n  [INFERRED]\r\n"
        assert len(archive.namelist()) == 7


def test_capture_skips_preexisting_instructions_and_unknown_paths(tmp_path):
    (tmp_path / "AGENTS.md").write_text("User-authored instructions")
    before = existing_shims(tmp_path)
    (tmp_path / "CLAUDE.md").write_bytes(b"Engine output\r\n")
    (tmp_path / "unrelated.secret").write_text("not exported")
    export = capture_shims(tmp_path, before, "2026-12-27", "0.10.0")
    assert export["files"] == [{"path": "CLAUDE.md", "content": "Engine output\r\n"}]
    assert export["skippedExisting"] == ["AGENTS.md"]
    assert len(export["missing"]) == 8
    assert (tmp_path / "AGENTS.md").read_text() == "User-authored instructions"


@pytest.mark.parametrize("relative", ["CLAUDE.md", ".claude", ".cursor/rules"])
def test_capture_rejects_leaf_or_parent_symlink(tmp_path, relative):
    outside = tmp_path / "outside"
    outside.mkdir()
    path = tmp_path / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.symlink_to(outside)
    with pytest.raises(ValueError, match="symlink"):
        capture_shims(tmp_path, set(), "", "0.10.0")


@pytest.mark.parametrize("content", [b"x" * (MAX_SHIM_BYTES + 1), b"\xff"])
def test_capture_rejects_oversized_or_invalid_utf8(tmp_path, content):
    (tmp_path / "CLAUDE.md").write_bytes(content)
    with pytest.raises(ValueError):
        capture_shims(tmp_path, set(), "", "0.10.0")


@pytest.mark.parametrize(
    "mutation", ["traversal", "duplicate", "overlap", "version", "empty", "bytes", "email"]
)
def test_invalid_shim_export_is_rejected_before_publication(mutation):
    snapshot = copy.deepcopy(load_fixture_snapshot())
    export = snapshot["shimExport"]
    file = export["files"][0]
    if mutation == "traversal":
        file["path"] = "../AGENTS.md"
    elif mutation == "duplicate":
        export["files"].append(copy.deepcopy(file))
    elif mutation == "overlap":
        export["skippedExisting"].append(file["path"])
    elif mutation == "version":
        export["engineVersion"] = "wrong"
    elif mutation == "empty":
        file["content"] = "  "
    elif mutation == "bytes":
        file["content"] = "♥" * 30000
    else:
        file["content"] = "author@example.invalid"
    with pytest.raises(ApiError, match="INVALID_ENGINE_OUTPUT"):
        prepare_snapshot(snapshot, "test")


def test_fixture_shims_are_actual_public_cli_output():
    files = json.loads((Path(__file__).parents[3] / "fixtures/tiny/shims.json").read_text())
    assert {file["path"] for file in files} == set(SHIM_PATHS)
    assert all(
        "forensic" in file["content"].lower() or "codebase" in file["content"].lower()
        for file in files
    )


def test_shim_projection_applies_existing_privacy_policy():
    from trace_harbor_api.snapshot import build_snapshot

    saved = load_fixture_snapshot()
    export = saved["shimExport"]
    export["files"][0]["content"] = "Public name <author@example.invalid>\x00\r\n"
    data = build_snapshot(
        nodes=[],
        edges=[],
        commits=[],
        histories={},
        repo=saved["repo"],
        inventory=[],
        artifacts=saved["artifacts"],
        shim_export=export,
    )
    assert data["shimExport"]["files"][0]["content"] == "Public name <[email omitted]>\r\n"
    assert any("removed from stored shims" in note for note in data["warnings"])
    prepare_snapshot(data, "redacted")


def test_worker_records_existing_shims_before_extract_and_cleans_workdir(monkeypatch):
    import asyncio

    from trace_harbor_api import engine

    workdirs = []

    async def command(args, *, cwd, **kwargs):
        if "clone" in args:
            repo = Path(args[-1])
            repo.mkdir()
            workdirs.append(repo)
            (repo / "AGENTS.md").write_text("Existing repository instructions")
        elif "extract" in args:
            repo = Path(args[2])
            (repo / "CLAUDE.md").write_text("Generated instructions")
            (repo / ".deepdive").mkdir()
            (repo / ".deepdive/graph.lbug").write_bytes(b"graph-existence-check")
        elif "HEAD" in args:
            return b"fixture-sha"
        elif "--show-current" in args:
            return b"main"
        elif "--is-shallow-repository" in args:
            return b"false"
        return b""

    async def export(repo, metadata, inventory, shim_export):
        assert shim_export["skippedExisting"] == ["AGENTS.md"]
        assert shim_export["files"] == [{"path": "CLAUDE.md", "content": "Generated instructions"}]
        assert shim_export["source"] == "worker"
        assert shim_export["engineVersion"] == metadata["engineVersion"]
        assert shim_export["capturedAt"] == metadata["analyzedAt"]
        return {"captured": True}

    async def progress(stage):
        assert stage in {"clone", "extract", "export"}

    monkeypatch.setattr(engine, "run_command", command)
    monkeypatch.setattr(engine, "export_snapshot", export)
    monkeypatch.setattr(engine, "forensic_command", lambda: "/installed/forensic")
    assert asyncio.run(
        engine.analyze_repository("https://github.com/octocat/Hello-World", progress)
    ) == {"captured": True}
    assert workdirs and all(not path.exists() for path in workdirs)
