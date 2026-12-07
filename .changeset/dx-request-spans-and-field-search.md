---
'autotel-tanstack': patch
'autotel-mcp': patch
---

autotel-tanstack: request spans have kind `SERVER`. When the client closes the connection before the response finishes, the span gets `tanstack.request.aborted: true` and records no error.

autotel-mcp: `discover_trace_fields` and `discover_log_fields` match plain search text anywhere in a field name, so `flags` finds `flags.cache`. `*` and `?` still match the whole name.
