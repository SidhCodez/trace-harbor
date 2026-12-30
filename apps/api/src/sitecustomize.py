"""Worker compatibility hook; inert outside Android isolated workers."""

from trace_harbor_api.android_compat import apply_database_size_limit

apply_database_size_limit()
