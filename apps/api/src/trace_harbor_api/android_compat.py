"""Android PRoot compatibility for the engine process, enabled only by worker environment."""

from __future__ import annotations

import importlib
import os
from typing import Any

DATABASE_SIZE_ENV = "TRACE_HARBOR_ANDROID_DB_SIZE"


def apply_database_size_limit() -> None:
    raw = os.environ.get(DATABASE_SIZE_ENV, "")
    if not raw.isdigit() or int(raw) <= 0:
        return
    try:
        module: Any = importlib.import_module("real_ladybug.database")
    except Exception:
        return
    database: Any = getattr(module, "Database", None)
    if database is None or getattr(database, "_trace_harbor_android_bounded", False):
        return
    original = database.__init__
    limit = int(raw)

    def bounded_init(self: Any, *args: Any, **kwargs: Any) -> None:
        kwargs.setdefault("max_db_size", limit)
        original(self, *args, **kwargs)

    database.__init__ = bounded_init
    database._trace_harbor_android_bounded = True
