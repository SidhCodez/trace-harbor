"""Bounded read queries over stored snapshots, never the engine files."""

from typing import Any

from .errors import ApiError

TAGS = ("EXTRACTED", "INFERRED", "AMBIGUOUS")
GRAPH_EDGE_LIMIT = 2000


def page(items: list[Any], number: int, size: int) -> dict[str, Any]:
    return {
        "items": items[(number - 1) * size : number * size],
        "total": len(items),
        "page": number,
        "pageSize": size,
    }


def graph(snapshot: dict[str, Any], limit: int) -> dict[str, Any]:
    nodes = snapshot["nodes"][:limit]
    ids = {node["id"] for node in nodes}
    edges = [edge for edge in snapshot["edges"] if edge["source"] in ids and edge["target"] in ids][
        :GRAPH_EDGE_LIMIT
    ]
    return {
        "nodes": nodes,
        "edges": edges,
        "nodeLimit": limit,
        "edgeLimit": GRAPH_EDGE_LIMIT,
        "totalNodes": len(snapshot["nodes"]),
        "totalEdges": len(snapshot["edges"]),
        "truncated": len(nodes) < len(snapshot["nodes"]) or len(edges) < len(snapshot["edges"]),
    }


def relations(
    snapshot: dict[str, Any], node_id: str, incoming: bool, kinds: set[str] | None = None
) -> list[dict[str, Any]]:
    nodes = {node["id"]: node for node in snapshot["nodes"]}
    match, other = ("target", "source") if incoming else ("source", "target")
    results = []
    for edge in snapshot["edges"]:
        if edge[match] != node_id or (kinds is not None and edge["kind"] not in kinds):
            continue
        node = nodes.get(edge[other])
        if node:
            results.append(
                {
                    "nodeId": node["id"],
                    "name": node["name"],
                    "path": node["path"],
                    "kind": edge["kind"],
                    "confidence": edge["confidence"],
                }
            )
    return results


def node_detail(
    snapshot: dict[str, Any],
    node_id: str,
    imports_page: int = 1,
    dependents_page: int = 1,
    page_size: int = 40,
) -> dict[str, Any]:
    node = next((node for node in snapshot["nodes"] if node["id"] == node_id), None)
    if not node:
        raise ApiError(404, "NOT_FOUND", "Node not found.")
    counts = dict.fromkeys(TAGS, 0)
    for edge in snapshot["edges"]:
        if edge["source"] == node_id or edge["target"] == node_id:
            counts[edge["confidence"]] += 1
    imports = relations(snapshot, node_id, False, {"IMPORTS", "CALLS"})
    dependents = relations(snapshot, node_id, True, {"IMPORTS", "CALLS"})
    imports_page = min(imports_page, max(1, (len(imports) + page_size - 1) // page_size))
    dependents_page = min(dependents_page, max(1, (len(dependents) + page_size - 1) // page_size))
    return {
        "node": node,
        "imports": page(imports, imports_page, page_size)["items"],
        "dependents": page(dependents, dependents_page, page_size)["items"],
        "importsTotal": len(imports),
        "dependentsTotal": len(dependents),
        "importsPage": imports_page,
        "dependentsPage": dependents_page,
        "pageSize": page_size,
        "confidence": counts,
    }


def file_detail(snapshot: dict[str, Any], path: str) -> dict[str, Any]:
    result = next((file for file in snapshot["files"] if file["path"] == path), None)
    if result is None:
        raise ApiError(404, "NOT_FOUND", "File not found in this analysis.")
    file_node = next(
        (node for node in snapshot["nodes"] if node["kind"] == "File" and node["path"] == path),
        None,
    )
    return {
        **result,
        "definitions": relations(snapshot, file_node["id"], False, {"DEFINES"})
        if file_node
        else [],
    }


def hotpath_detail(
    snapshot: dict[str, Any],
    row_id: str,
    callers_page: int = 1,
    callees_page: int = 1,
    commits_page: int = 1,
    page_size: int = 40,
) -> dict[str, Any]:
    row = next((row for row in snapshot["hotpaths"] if row["id"] == row_id), None)
    if row is None:
        raise ApiError(404, "NOT_FOUND", "Symbol not found in hotpaths.")
    history = file_detail(snapshot, row["path"])["history"]
    result = {
        "symbol": row,
        "historyAvailable": history["available"],
        "historyUnavailableReason": history.get("unavailableReason"),
        "historyTotalCommits": history["totalCommits"],
        "recentCommitsTruncated": history.get("recentCommitsTruncated"),
        "pageSize": page_size,
    }
    for name, items, requested in (
        ("callers", relations(snapshot, row_id, True, {"CALLS"}), callers_page),
        ("callees", relations(snapshot, row_id, False, {"CALLS"}), callees_page),
        ("commits", history["commits"], commits_page),
    ):
        number = min(requested, max(1, (len(items) + page_size - 1) // page_size))
        result[name] = page(items, number, page_size)["items"]
        result[f"{name}Total"] = len(items)
        result[f"{name}Page"] = number
    return result


def file_children(snapshot: dict[str, Any], parent: str) -> dict[str, Any]:
    if parent and (parent.startswith("/") or ".." in parent.split("/")):
        raise ApiError(422, "INVALID_PATH", "Invalid file tree path.")
    prefix = parent.rstrip("/") + "/" if parent else ""
    found: dict[str, dict[str, Any]] = {}
    for file in snapshot["files"]:
        path = file["path"]
        if not path.startswith(prefix):
            continue
        suffix = path[len(prefix) :]
        name, _, tail = suffix.partition("/")
        if not name:
            continue
        full_path = prefix + name
        found[full_path] = {
            "path": full_path,
            "name": name,
            "kind": "directory" if tail else "file",
            "supported": bool(file["supported"]) if not tail else True,
        }
    return {
        "items": sorted(found.values(), key=lambda row: (row["kind"] != "directory", row["name"]))
    }
