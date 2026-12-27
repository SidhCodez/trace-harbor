"""Read-model projection of public engine output; no extraction logic lives here."""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from .artifacts import ARTIFACT_NAMES, MAX_SHIM_BYTES, SHIM_PATHS

TAGS = ("EXTRACTED", "INFERRED", "AMBIGUOUS")
CODE_KINDS = {"File", "Symbol", "Module", "Endpoint", "DbTable"}
EMAIL = re.compile(r"\b[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\b")
REQUIRED_ARTIFACTS = frozenset(ARTIFACT_NAMES[:5])


def safe_text(value: Any) -> str:
    """Strip email addresses and control characters before persistence/display."""
    return EMAIL.sub(
        "[email omitted]",
        "".join(
            char
            for char in str(value or "")
            if char in "\r\n\t" or (ord(char) >= 32 and not 127 <= ord(char) <= 159)
        ),
    )


def stable_id(kind: str, key: str) -> str:
    return kind.lower() + "_" + hashlib.sha256(key.encode()).hexdigest()[:24]


def offset_key(value: Any) -> str:
    if not isinstance(value, dict):
        return ""
    return f"{value.get('table')}:{value.get('offset')}"


def zero_counts() -> dict[str, int]:
    return dict.fromkeys(TAGS, 0)


def empty_history(reason: str = "not_exported") -> dict[str, Any]:
    return {
        "available": False,
        "totalCommits": 0,
        "authors": [],
        "busFactor": None,
        "coChanges": [],
        "commits": [],
        "unavailableReason": reason,
        "defectProximity": None,
        "defectCommits": None,
        "recentCommitsTruncated": False,
    }


def commit_projection(value: dict[str, Any]) -> dict[str, Any]:
    return {
        **{key: safe_text(value.get(key)) for key in ("sha", "date", "author", "message")},
        "filesTouchedCount": value.get("files_touched_count"),
    }


def history_projection(raw: dict[str, Any] | None) -> dict[str, Any]:
    if not raw:
        return empty_history()
    if int(raw.get("total_commits", 0)) == 0:
        return empty_history("no_history_in_window")
    # The public tool returns no confidence tag for its aggregate stats. Do not invent one.
    return {
        "available": True,
        "totalCommits": int(raw["total_commits"]),
        "authors": [
            {
                "name": safe_text(a.get("name")),
                "commits": int(a["commits"]),
                "sharePercent": float(a["share_pct"]),
            }
            for a in raw.get("authors", [])
        ],
        "busFactor": raw.get("bus_factor"),
        # Confidence is attached from the exported CO_CHANGES_WITH relationship below.
        "coChanges": [],
        "commits": [commit_projection(c) for c in raw.get("recent_commits", [])],
        "unavailableReason": None,
        "defectProximity": raw.get("defect_proximity"),
        "defectCommits": raw.get("defect_commits"),
        "recentCommitsTruncated": len(raw.get("recent_commits", [])) < int(raw["total_commits"]),
    }


def node_projection(raw: dict[str, Any]) -> dict[str, Any] | None:
    kind = raw.get("_LABEL")
    if kind not in CODE_KINDS:
        return None
    path = raw.get("path") if kind == "File" else raw.get("file_path")
    key = raw.get("node_id") or raw.get("path") or raw.get("qualified_name")
    # Endpoint/DbTable fields differ by engine version: use only present business identity.
    key = key or raw.get("contract_id") or raw.get("table_id")
    key = key or raw.get("id") or raw.get("name")
    if not key:
        return None
    name = (
        raw.get("qualified_name")
        or raw.get("name")
        or raw.get("normalized_path")
        or raw.get("path")
        or key
    )
    return {
        "id": stable_id(str(kind), str(key)),
        "kind": str(kind),
        "name": safe_text(name),
        "path": safe_text(path) if path else None,
        "language": safe_text(raw["language"]) if raw.get("language") else None,
        "centrality": None,
        "symbolKind": safe_text(raw["kind"]) if kind == "Symbol" else None,
        "lineStart": raw.get("line_start") if kind == "Symbol" else None,
        "lineEnd": raw.get("line_end") if kind == "Symbol" else None,
    }


def build_snapshot(
    *,
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    commits: list[dict[str, Any]],
    histories: dict[str, dict[str, Any]],
    repo: dict[str, Any],
    inventory: list[str],
    artifacts: list[dict[str, Any]],
    shim_export: dict[str, Any] | None = None,
    confidence: dict[str, int] | None = None,
    warnings: list[str] | None = None,
    source_stats: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Map engine IDs within one snapshot, aggregate counts, retain engine-derived metrics."""
    notes = list(warnings or [])
    mapped: dict[str, dict[str, Any]] = {}
    for raw in nodes:
        node = node_projection(raw)
        if node is None and raw.get("_LABEL") in CODE_KINDS:
            raise ValueError("Engine node has no stable business identity")
        if node:
            key = offset_key(raw.get("_ID"))
            raw_id = raw.get("_ID", {})
            if (
                not isinstance(raw_id, dict)
                or any(type(raw_id.get(field)) is not int for field in ("table", "offset"))
                or key in mapped
            ):
                raise ValueError("Engine node identity is missing or duplicated")
            mapped[key] = node
    display_nodes = sorted(mapped.values(), key=lambda n: (n["kind"] != "File", n["name"]))
    graph_edges: list[dict[str, Any]] = []
    counts = zero_counts()
    occurrences: Counter[str] = Counter()
    missing = 0
    cochanges: list[dict[str, Any]] = []
    for raw in edges:
        tag = raw.get("confidence")
        if tag not in TAGS:
            raise ValueError("Engine relationship has an unknown confidence tag")
        counts[tag] += 1
        source = mapped.get(offset_key(raw.get("_SRC")))
        target = mapped.get(offset_key(raw.get("_DST")))
        if not source or not target:
            # History relationships are counted but not displayed on the code architecture map.
            if raw.get("_LABEL") not in {"AUTHORED_BY", "TOUCHED_BY_COMMIT"}:
                missing += 1
            continue
        kind = safe_text(raw.get("_LABEL"))
        evidence = safe_text(raw.get("evidence")) or None
        edge_id = stable_id(
            "edge", json.dumps([source["id"], target["id"], kind, tag, evidence, raw.get("via")])
        )
        # Preserve parallel engine edges with identical business fields without internal IDs.
        occurrence = occurrences[edge_id]
        occurrences[edge_id] += 1
        graph_edges.append(
            {
                "id": f"{edge_id}_{occurrence}",
                "source": source["id"],
                "target": target["id"],
                "kind": kind,
                "confidence": tag,
                "evidence": evidence,
            }
        )
        if kind == "CO_CHANGES_WITH" and raw.get("frequency") is not None:
            cochanges.append(
                {
                    "source": source["path"] or source["name"],
                    "target": target["path"] or target["name"],
                    "sharedCommits": int(raw["frequency"]),
                    "confidence": tag,
                }
            )
    if missing:
        notes.append(f"{missing} relationships have endpoints outside the exported code view.")
    if confidence is not None and confidence != counts:
        raise ValueError("Engine relationship totals disagree with the exported relationships")
    by_id = {n["id"]: n for n in display_nodes}
    outgoing: dict[str, list[dict[str, Any]]] = defaultdict(list)
    incoming: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for edge in graph_edges:
        outgoing[edge["source"]].append(edge)
        incoming[edge["target"]].append(edge)

    def relation(edge: dict[str, Any], direction: str) -> dict[str, Any]:
        node = by_id[edge[direction]]
        return {
            "nodeId": node["id"],
            "name": node["name"],
            "path": node["path"],
            "kind": edge["kind"],
            "confidence": edge["confidence"],
        }

    file_nodes = {str(n["path"]): n for n in display_nodes if n["kind"] == "File"}
    symbol_nodes = [n for n in display_nodes if n["kind"] == "Symbol"]
    hotpaths: list[dict[str, Any]] = []
    for symbol in symbol_nodes:
        calls = [e for e in incoming[symbol["id"]] if e["kind"] == "CALLS"]
        if not calls:
            continue
        mix = zero_counts()
        for edge in calls:
            mix[edge["confidence"]] += 1
        file = file_nodes.get(str(symbol["path"]), {})
        hotpaths.append(
            {
                "id": symbol["id"],
                "name": symbol["name"].split("::")[-1],
                "path": symbol["path"] or "",
                "language": file.get("language") or "unknown",
                "callers": len({e["source"] for e in calls}),
                "confidence": mix,
            }
        )
    hotpaths.sort(key=lambda h: (-h["callers"], h["name"]))
    files: list[dict[str, Any]] = []
    for path in sorted(set(inventory) | set(file_nodes)):
        node = file_nodes.get(path)
        symbols = [s for s in symbol_nodes if s["path"] == path]
        ids = {s["id"] for s in symbols}
        if node:
            ids.add(node["id"])
        imports = [
            relation(e, "target")
            for nid in sorted(ids)
            for e in outgoing[nid]
            if e["kind"] in {"IMPORTS", "CALLS", "CALLS_ENDPOINT", "PERSISTS_TO"}
            and by_id[e["target"]]["path"] != path
        ]
        dependents = [
            relation(e, "source")
            for nid in sorted(ids)
            for e in incoming[nid]
            if e["kind"] in {"IMPORTS", "CALLS", "CALLS_ENDPOINT", "PERSISTS_TO"}
            and by_id[e["source"]]["path"] != path
        ]
        history = history_projection(histories.get(path))
        history["coChanges"] = [
            {
                "path": c["target"] if c["source"] == path else c["source"],
                "sharedCommits": c["sharedCommits"],
                "confidence": c["confidence"],
            }
            for c in cochanges
            if path in (c["source"], c["target"])
        ]
        files.append(
            {
                "path": safe_text(path),
                "language": node["language"] if node else None,
                "supported": node is not None,
                "symbols": symbols,
                "imports": imports,
                "dependents": dependents,
                "history": history,
            }
        )
    safe_commits = sorted(
        (commit_projection(c) for c in commits), key=lambda c: c["date"], reverse=True
    )
    languages = Counter(n["language"] for n in file_nodes.values() if n["language"])
    definitions = sum(
        1
        for n in nodes
        if n.get("_LABEL") == "Symbol" and not str(n.get("node_id", "")).startswith("module:")
    )
    stats = source_stats or {
        "supportedSourceFiles": len(file_nodes),
        "sourceDefinitions": definitions,
        "graphSymbolNodes": len(symbol_nodes),
        "commits": len(safe_commits),
        "languages": [{"name": name, "count": count} for name, count in sorted(languages.items())],
        "unsupportedFiles": len(set(inventory) - set(file_nodes)),
    }
    notes.append(
        "Confidence totals include history relationships; the map shows code relationships."
    )
    if stats["unsupportedFiles"]:
        notes.append(
            "Inventory files without an exported File node may be unsupported, ignored, "
            "or outside parser coverage."
        )
    history_notes = [
        "Repository-wide ownership shares are unavailable; inspect ownership per file."
    ]
    if len(histories) < len(file_nodes):
        history_notes.append(
            f"File history exported for {len(histories)} of {len(file_nodes)} graph files; "
            "churn and ownership coverage is partial."
        )
    if len(safe_commits) < stats["commits"]:
        history_notes.append(f"Showing {len(safe_commits)} of {stats['commits']} graph commits.")
    projected_artifacts = []
    for artifact in artifacts:
        markdown = safe_text(artifact["markdown"])
        if markdown != artifact["markdown"]:
            notes.append("Emails or unsafe control characters were removed from stored artifacts.")
        projected_artifacts.append({**artifact, "markdown": markdown})
    projected_shims = None
    if shim_export is not None:
        shim_files = [{**f, "content": safe_text(f["content"])} for f in shim_export["files"]]
        if shim_files != shim_export["files"]:
            notes.append("Emails or unsafe control characters were removed from stored shims.")
        projected_shims = {**shim_export, "files": shim_files}
    churn = [
        {"path": f["path"], "commits": f["history"]["totalCommits"]}
        for f in files
        if f["history"]["available"]
    ]
    churn.sort(key=lambda c: (-c["commits"], c["path"]))
    return {
        "repo": repo,
        "stats": stats,
        "confidence": confidence or counts,
        "nodes": display_nodes,
        "edges": graph_edges,
        "hotpaths": hotpaths,
        "files": files,
        "artifacts": projected_artifacts,
        **({"shimExport": projected_shims} if projected_shims is not None else {}),
        "warnings": list(dict.fromkeys(notes)),
        "archaeology": {
            "available": stats["commits"] > 0,
            "historyLimit": repo["historyLimit"],
            "historyTruncated": repo["historyTruncated"],
            "churn": churn,
            "authors": [],
            "commits": safe_commits,
            "coChanges": cochanges,
            "warnings": history_notes,
            "commitTotal": stats["commits"],
            "commitsTruncated": len(safe_commits) < stats["commits"],
            "fileHistoryCoverage": {
                "graphFiles": len(file_nodes),
                "queriedFiles": len(histories),
                "availableFiles": len(churn),
            },
        },
    }


def validate_snapshot(snapshot: dict[str, Any]) -> None:
    """Check relationships and provenance after JSON Schema, before atomic publication."""

    def unique(rows: list[dict[str, Any]], field: str) -> set[str]:
        values = [str(row[field]) for row in rows]
        if len(values) != len(set(values)):
            raise ValueError("Duplicate read-model identity")
        return set(values)

    nodes = snapshot["nodes"]
    node_ids = unique(nodes, "id")
    unique(snapshot["edges"], "id")
    paths = unique(snapshot["files"], "path")
    names = unique(snapshot["artifacts"], "name")
    unique(snapshot["archaeology"]["commits"], "sha")
    if not REQUIRED_ARTIFACTS <= names or not names <= set(ARTIFACT_NAMES):
        raise ValueError("Required engine artifact set is incomplete")
    for artifact in snapshot["artifacts"]:
        if not artifact["markdown"].strip():
            raise ValueError("Empty required engine artifact")
        if artifact["engineVersion"] != snapshot["repo"]["engineVersion"]:
            raise ValueError("Artifact engine version does not match its snapshot")
        commit = snapshot["repo"]["analyzedCommit"]
        if artifact.get("analyzedCommit", commit) != commit:
            raise ValueError("Artifact commit does not match its snapshot")
    if export := snapshot.get("shimExport"):
        captured = unique(export["files"], "path")
        skipped, missing = set(export["skippedExisting"]), set(export["missing"])
        if (
            captured | skipped | missing != set(SHIM_PATHS)
            or captured & skipped
            or captured & missing
            or skipped & missing
        ):
            raise ValueError("Generated shim inventory is inconsistent")
        if export["engineVersion"] != snapshot["repo"]["engineVersion"]:
            raise ValueError("Shim engine version does not match its snapshot")
        if any(
            not f["content"].strip() or len(f["content"].encode()) > MAX_SHIM_BYTES
            for f in export["files"]
        ):
            raise ValueError("Generated shim content is empty or exceeds the storage limit")
    edge_counts = zero_counts()
    for edge in snapshot["edges"]:
        if edge["source"] not in node_ids or edge["target"] not in node_ids:
            raise ValueError("Dangling read-model relationship")
        edge_counts[edge["confidence"]] += 1
    if any(edge_counts[tag] > snapshot["confidence"][tag] for tag in TAGS):
        raise ValueError("Displayed relationships exceed engine confidence totals")
    for file in snapshot["files"]:
        if any(symbol["id"] not in node_ids for symbol in file["symbols"]):
            raise ValueError("File references a missing symbol")
        if any(r["nodeId"] not in node_ids for r in file["imports"] + file["dependents"]):
            raise ValueError("File references a missing relationship endpoint")
    for row in snapshot["hotpaths"]:
        if row["id"] not in node_ids or row["path"] not in paths:
            raise ValueError("Hotpath references a missing symbol or file")
    stats = snapshot["stats"]
    files = [node for node in nodes if node["kind"] == "File"]
    symbols = [node for node in nodes if node["kind"] == "Symbol"]
    if stats["supportedSourceFiles"] != len(files) or stats["graphSymbolNodes"] != len(symbols):
        raise ValueError("Source totals disagree with the exported graph")
    if stats["sourceDefinitions"] > len(symbols):
        raise ValueError("Source definitions exceed exported symbols")
    if stats["unsupportedFiles"] != sum(not f["supported"] for f in snapshot["files"]):
        raise ValueError("Unrepresented file total disagrees with the inventory")
    languages = Counter(node["language"] for node in files if node["language"])
    if languages != {row["name"]: row["count"] for row in stats["languages"]}:
        raise ValueError("Language totals disagree with the exported files")
    if stats["commits"] < len(snapshot["archaeology"]["commits"]):
        raise ValueError("Recent commits exceed the graph commit total")
    if EMAIL.search(json.dumps(snapshot)):
        raise ValueError("Read model contains an unredacted email address")


def load_fixture_snapshot() -> dict[str, Any]:
    """Load checked-in real evidence, never present it as a live GitHub analysis."""
    root = Path(__file__).resolve().parents[4] / "fixtures" / "tiny"
    structured = root / "structured"

    def rows(name: str) -> list[Any]:
        payload = json.loads((structured / f"{name}.json").read_text())
        return list(payload["rows"])

    nodes = [r[0] for name in ("files", "symbols") for r in rows(name)]
    edges = [r[2] for r in rows("edges")]
    archaeology = json.loads((structured / "archaeology_tool.json").read_text())
    metadata = json.loads((root / "metadata.json").read_text())
    date = metadata["capturedAt"]
    analyzed_commit = archaeology["recent_commits"][0]["sha"]
    artifacts = [
        {
            "name": name,
            "markdown": (root / "artifacts" / f"{name}.md").read_bytes().decode("utf-8"),
            "generatedAt": date,
            "engineVersion": "0.10.0",
            "timestampSource": "fixture_capture_day",
            "analyzedCommit": analyzed_commit,
        }
        for name in ARTIFACT_NAMES
    ]
    return build_snapshot(
        nodes=nodes,
        edges=edges,
        commits=[
            {
                **row[0],
                "author": next(
                    (
                        c["author"]
                        for c in archaeology["recent_commits"]
                        if c["sha"] == row[0]["sha"]
                    ),
                    "",
                ),
            }
            for row in rows("commits")
        ],
        histories={"src/helpers.py": archaeology},
        inventory=["src/helpers.py", "src/main.py", "notes.xyz"],
        artifacts=artifacts,
        shim_export={
            "files": json.loads((root / "shims.json").read_text()),
            "skippedExisting": [],
            "missing": [],
            "capturedAt": "2026-12-27",
            "engineVersion": "0.10.0",
            "source": "fixture_probe",
        },
        repo={
            "id": "",
            "url": "",
            "owner": "fixtures",
            "name": "tiny-python",
            "defaultBranch": "main",
            "analyzedCommit": analyzed_commit,
            "analyzedAt": date,
            "engineVersion": "0.10.0",
            "origin": "fixture",
            "historyLimit": 3,
            "historyTruncated": False,
            "historyLimitKind": "fixture_commits",
        },
        warnings=[
            "Saved engine fixture, not a live repository analysis.",
            "File history was saved for helpers.py only.",
            "Two fixture display names share one synthetic identity; graph ownership groups "
            "them differently from the Markdown contributor table.",
        ],
    )
