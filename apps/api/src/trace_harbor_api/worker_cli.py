"""Trusted sandbox entry point. JSON-only output; never import or execute analyzed code."""

import asyncio
import json
import sys

from .engine import EngineError, analyze_repository


def emit(event: dict[str, object]) -> None:
    print(json.dumps(event, ensure_ascii=True), flush=True)


async def main() -> None:
    async def progress(stage: str) -> None:
        emit({"type": "progress", "stage": stage})

    try:
        snapshot = await analyze_repository(sys.argv[1], progress)
        emit({"type": "result", "snapshot": snapshot})
    except EngineError as exc:
        emit({"type": "error", "code": exc.code, "message": exc.message, "hint": exc.hint})
    except Exception:
        emit(
            {
                "type": "error",
                "code": "ANALYSIS_FAILED",
                "message": "Analysis could not finish safely.",
            }
        )


if __name__ == "__main__":
    asyncio.run(main())
