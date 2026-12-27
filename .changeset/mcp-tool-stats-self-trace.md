---
'autotel-mcp': minor
---

See how each tool on your MCP server performs, and trace autotel-mcp itself.

- `mcp_sessions` returns `tools`: calls, error rate, failure categories, p50/p95/p99, result size and repeated calls for each tool, slowest first.
- Calls that run as background tasks take their outcome and duration from `tasks/get`. Sessions with an open task have the new outcome `running`.
- `--self-trace <url>` (or `AUTOTEL_SELF_TRACE_ENDPOINT`) sends a span for each tool call autotel-mcp answers, joined to the caller's trace. Arguments and results stay private.
- Tools set `isError: true` and use the standard error body when a call fails or finds no match.
- `createApp` accepts `wrapServer`, to instrument each server before its tools register.
