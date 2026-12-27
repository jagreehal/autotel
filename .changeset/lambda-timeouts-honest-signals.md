---
'autotel': minor
'autotel-aws': minor
'autotel-audit': minor
'autotel-genai': major
'autotel-mcp-instrumentation': major
'autotel-plugins': patch
'autotel-mcp': patch
---

Lambda invocations that time out leave a span, security signals say what they saw, and the MCP manifest digest covers the whole definition.

- **`autotel-aws`**: 500 ms before the Lambda timeout, a running handler's span is ended as an error (`lambda.near_timeout: true`) and exported. Set `timeoutMargin` to change the margin, or `false` to turn it off.
- **`autotel`**: `flush()` exports ended spans at once, runs overlapping flushes in turn and delivers events to each subscriber independently. New: `forceKeep(span)`, `keepMarkedSpans(sampler)`, `withEnvParent(context)` and `getContextSpan(ctx)`.
- **`autotel-audit`**: new security outcome `detected`, for a signal that was observed.
- **`autotel-genai`** (breaking): plan-risk, sequence, shared-channel and honey-token events have the outcome `detected`. Update alerts and type comparisons that use `denied` or `blocked`.
- **`autotel-mcp-instrumentation`** (breaking): bridged security events have the outcome `detected`; upgrade `autotel-audit` with it. `mcp.security.manifest.digest` covers titles, schemas, annotations and metadata, and follows `update()`. Every digest changes once, so record new baselines. Classifiers and parameter budgets read Zod parameter descriptions.
- **`autotel-plugins`**: `instrumentBigQuery` supports callbacks and promises on every wrapped method, traces `createQueryStream()` until the read ends, and keeps strings and comments out of query summaries.
- **`autotel-mcp`**: the published debugging skill covers Lambda timeouts.
