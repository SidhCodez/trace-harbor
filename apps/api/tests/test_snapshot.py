import copy
import json
from collections import Counter
from pathlib import Path

import pytest
from jsonschema import validate

from trace_harbor_api.errors import ApiError
from trace_harbor_api.jobs import prepare_snapshot
from trace_harbor_api.snapshot import (
    build_snapshot,
    history_projection,
    load_fixture_snapshot,
    safe_text,
)

ROOT = Path(__file__).resolve().parents[3]


def test_saved_snapshot_preserves_engine_counts_and_confidence():
    snapshot = load_fixture_snapshot()
    assert snapshot["stats"] == {
        "supportedSourceFiles": 2,
        "sourceDefinitions": 3,
        "graphSymbolNodes": 5,
        "commits": 3,
        "languages": [{"name": "python", "count": 2}],
        "unsupportedFiles": 1,
    }
    assert snapshot["confidence"] == {"EXTRACTED": 16, "INFERRED": 1, "AMBIGUOUS": 0}
    assert snapshot["hotpaths"][0]["name"] == "greet"
    assert snapshot["hotpaths"][0]["callers"] == 1
    assert snapshot["hotpaths"][0]["confidence"] == {
        "EXTRACTED": 1,
        "INFERRED": 0,
        "AMBIGUOUS": 0,
    }
    assert all(n["centrality"] is None for n in snapshot["nodes"])
    ids = {n["id"] for n in snapshot["nodes"]}
    assert all(e["source"] in ids and e["target"] in ids for e in snapshot["edges"])
    assert any("endpoints outside" in warning for warning in snapshot["warnings"])
    validate(snapshot, json.loads((ROOT / "packages/contracts/schema.json").read_text()))


def test_missing_history_and_unsupported_files_are_not_fabricated():
    files = {f["path"]: f for f in load_fixture_snapshot()["files"]}
    assert files["notes.xyz"]["supported"] is False
    assert files["notes.xyz"]["symbols"] == []
    assert files["src/main.py"]["history"]["available"] is False
    assert files["src/helpers.py"]["history"]["busFactor"] == 1
    assert files["src/helpers.py"]["history"]["authors"][0]["sharePercent"] == 100
    assert files["src/main.py"]["imports"][0]["confidence"] == "EXTRACTED"


def test_unobserved_history_does_not_claim_zero_bus_factor():
    # A shallow history window may not contain a touch for an existing source file.
    history = history_projection(
        {"total_commits": 0, "bus_factor": 0, "authors": [], "recent_commits": []}
    )
    assert history["available"] is False
    assert history["busFactor"] is None
    assert history["authors"] == []


def test_original_safe_artifact_text_is_preserved_exactly():
    snapshot = load_fixture_snapshot()
    for artifact in snapshot["artifacts"]:
        original = ROOT / "fixtures/tiny/artifacts" / (artifact["name"] + ".md")
        assert artifact["markdown"].encode() == original.read_bytes()
    assert "@" not in json.dumps(snapshot)
    assert "author_email" not in json.dumps(snapshot)


def test_ids_are_stable_when_internal_graph_offsets_change():
    structured = ROOT / "fixtures/tiny/structured"
    nodes = [
        r[0]
        for filename in ["files.json", "symbols.json"]
        for r in json.loads((structured / filename).read_text())["rows"]
    ]
    edges = [r[2] for r in json.loads((structured / "edges.json").read_text())["rows"]]
    kwargs = {
        "commits": [],
        "histories": {},
        "repo": {"historyLimit": 3, "historyTruncated": False},
        "inventory": [],
        "artifacts": [],
    }
    original = build_snapshot(nodes=nodes, edges=edges, **kwargs)
    changed_nodes = copy.deepcopy(nodes)
    changed_edges = copy.deepcopy(edges)
    for node in changed_nodes:
        node["_ID"]["offset"] += 100
    for edge in changed_edges:
        edge["_SRC"]["offset"] += 100
        edge["_DST"]["offset"] += 100
    changed = build_snapshot(nodes=changed_nodes, edges=changed_edges, **kwargs)
    assert original["nodes"] == changed["nodes"]
    assert original["edges"] == changed["edges"]


def test_email_and_control_characters_are_removed():
    assert safe_text("Public Name <person@example.com>\x00") == "Public Name <[email omitted]>"


def fixture_input():
    root = ROOT / "fixtures/tiny/structured"
    snapshot = load_fixture_snapshot()
    return {
        "nodes": [
            r[0]
            for name in ("files", "symbols")
            for r in json.loads((root / f"{name}.json").read_text())["rows"]
        ],
        "edges": [r[2] for r in json.loads((root / "edges.json").read_text())["rows"]],
        "commits": json.loads((root / "archaeology_tool.json").read_text())["recent_commits"],
        "histories": {"src/helpers.py": json.loads((root / "archaeology_tool.json").read_text())},
        "repo": snapshot["repo"],
        "inventory": ["src/helpers.py", "src/main.py", "notes.xyz"],
        "artifacts": snapshot["artifacts"],
    }


def test_every_saved_entity_matches_independent_engine_evidence():
    snapshot = load_fixture_snapshot()
    metadata = json.loads((ROOT / "fixtures/tiny/metadata.json").read_text())
    assert snapshot["confidence"] == metadata["confidenceCounts"]
    assert sum(snapshot["confidence"].values()) == metadata["graphRelationships"]
    assert snapshot["stats"]["commits"] == metadata["nonMergeCommits"]
    assert Counter(n["kind"] for n in snapshot["nodes"]) == {"File": 2, "Symbol": 5}
    assert Counter(e["kind"] for e in snapshot["edges"]) == {
        "DEFINES": 5,
        "CALLS": 1,
        "CO_CHANGES_WITH": 1,
    }
    history = snapshot["archaeology"]
    assert history["fileHistoryCoverage"] == {
        "graphFiles": 2,
        "queriedFiles": 1,
        "availableFiles": 1,
    }
    assert history["commitsTruncated"] is False
    assert history["coChanges"] == [
        {
            "source": "src/helpers.py",
            "target": "src/main.py",
            "sharedCommits": 3,
            "confidence": "INFERRED",
        }
    ]
    files = {f["path"]: f for f in snapshot["files"]}
    helpers = files["src/helpers.py"]
    assert helpers["history"]["defectProximity"] == 0.0
    assert helpers["history"]["defectCommits"] == 0
    assert helpers["history"]["unavailableReason"] is None
    assert files["src/main.py"]["history"]["unavailableReason"] == "not_exported"
    assert files["src/main.py"]["history"]["defectProximity"] is None
    assert helpers["dependents"][0]["name"] == "src/main.py::main"
    greet = next(n for n in helpers["symbols"] if n["name"].endswith("::greet"))
    assert (greet["symbolKind"], greet["lineStart"], greet["lineEnd"]) == ("function", 0, 0)
    commits = json.loads((ROOT / "fixtures/tiny/structured/commits.json").read_text())["rows"]
    assert {c["sha"]: c["filesTouchedCount"] for c in history["commits"]} == {
        row[0]["sha"]: row[0]["files_touched_count"] for row in commits
    }
    assert all(a["generatedAt"] == metadata["capturedAt"] for a in snapshot["artifacts"])
    assert all(a["timestampSource"] == "fixture_capture_day" for a in snapshot["artifacts"])
    assert all(
        a["analyzedCommit"] == snapshot["repo"]["analyzedCommit"] for a in snapshot["artifacts"]
    )
    prepare_snapshot(snapshot, "fixture-test")


def test_recent_list_limit_does_not_change_commit_total():
    args = fixture_input()
    stats = load_fixture_snapshot()["stats"]
    args["commits"] = args["commits"][:1]
    snapshot = build_snapshot(**args, source_stats=stats)
    assert snapshot["stats"]["commits"] == 3
    assert len(snapshot["archaeology"]["commits"]) == 1
    assert snapshot["archaeology"]["commitTotal"] == 3
    assert snapshot["archaeology"]["commitsTruncated"] is True
    assert "Showing 1 of 3 graph commits." in snapshot["archaeology"]["warnings"]


def test_zero_missing_and_limited_history_are_distinguishable():
    assert history_projection(None)["unavailableReason"] == "not_exported"
    assert history_projection({"total_commits": 0})["unavailableReason"] == "no_history_in_window"
    history = history_projection({"total_commits": 4, "recent_commits": []})
    assert history["available"] is True
    assert history["recentCommitsTruncated"] is True
    assert history["defectCommits"] is None
    assert history["defectProximity"] is None


def test_confidence_counts_preserve_parallel_and_ambiguous_edges():
    # Explicitly crafted regression input; not represented as captured engine evidence.
    args = fixture_input()
    call = copy.deepcopy(next(e for e in args["edges"] if e["_LABEL"] == "CALLS"))
    args["edges"].extend([copy.deepcopy(call), {**call, "confidence": "AMBIGUOUS"}])
    snapshot = build_snapshot(**args)
    row = snapshot["hotpaths"][0]
    assert row["callers"] == 1
    assert row["confidence"] == {"EXTRACTED": 2, "INFERRED": 0, "AMBIGUOUS": 1}
    assert snapshot["confidence"] == {"EXTRACTED": 17, "INFERRED": 1, "AMBIGUOUS": 1}
    assert len({e["id"] for e in snapshot["edges"]}) == len(snapshot["edges"])


@pytest.mark.parametrize(
    "problem",
    ["missing-report", "dangling-edge", "duplicate-node", "stats", "email", "artifact-version"],
)
def test_inconsistent_snapshot_cannot_be_published(problem):
    snapshot = load_fixture_snapshot()
    if problem == "missing-report":
        snapshot["artifacts"] = [a for a in snapshot["artifacts"] if a["name"] != "MAP"]
    elif problem == "dangling-edge":
        snapshot["edges"][0]["target"] = "missing"
    elif problem == "duplicate-node":
        snapshot["nodes"].append(copy.deepcopy(snapshot["nodes"][0]))
    elif problem == "stats":
        snapshot["stats"]["supportedSourceFiles"] += 1
    elif problem == "email":
        snapshot["archaeology"]["commits"][0]["author"] = "person@example.com"
    else:
        snapshot["artifacts"][0]["engineVersion"] = "unknown"
    with pytest.raises(ApiError) as error:
        prepare_snapshot(snapshot, "test")
    assert error.value.code == "INVALID_ENGINE_OUTPUT"


def test_artifact_projection_preserves_safe_bytes_and_redacts_before_storage():
    args = fixture_input()
    original = "# Brief\r\n\r\nLiteral <b>HTML</b> is inert stored text.\r\n"
    args["artifacts"][0]["markdown"] = original
    args["artifacts"][1]["markdown"] = "Contact person@example.com\x00\x7f"
    snapshot = build_snapshot(**args)
    assert snapshot["artifacts"][0]["markdown"].encode() == original.encode()
    assert snapshot["artifacts"][1]["markdown"] == "Contact [email omitted]"
    assert any("removed from stored artifacts" in note for note in snapshot["warnings"])


def test_mismatched_engine_aggregates_are_rejected():
    with pytest.raises(ValueError, match="totals disagree"):
        build_snapshot(
            **fixture_input(), confidence={"EXTRACTED": 0, "INFERRED": 0, "AMBIGUOUS": 0}
        )
