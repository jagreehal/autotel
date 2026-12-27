---
name: autotel-mcp
description: >
  MCP server AI agents connect to for investigating OpenTelemetry telemetry. Use when an agent needs to query traces, metrics, or logs from Jaeger, Tempo, Prometheus, Loki, or a built-in OTLP collector — including LLM-specific analytics (USD cost, token usage, per-model stats).
---

# autotel-mcp

MCP server AI agents connect to for querying OpenTelemetry telemetry. Ships with multiple backends, capability-aware tool registration, and first-class LLM analytics (USD cost attribution, token stats, expensive/slow trace ranking).

## Quick Start: pick a backend

Add to your MCP client config (e.g. `.mcp.json` for Claude Code):

### Built-in collector (default, zero-infra)

```json
{
  "mcpServers": {
    "autotel": {
      "command": "npx",
      "args": ["autotel-mcp"]
    }
  }
}
```

Receives OTLP on `:4318` (`http/protobuf` or `http/json`, gzipped or not), stores in-memory (or libsql with `--persist ./autotel.db`).

### Jaeger

```json
{
  "mcpServers": {
    "autotel": {
      "command": "npx",
      "args": ["autotel-mcp"],
      "env": {
        "AUTOTEL_BACKEND": "jaeger",
        "JAEGER_BASE_URL": "http://localhost:16686"
      }
    }
  }
}
```

Works with Jaeger 2.22 and later through `/api/v3`, and `AUTOTEL_BACKEND=auto` detects those servers.

### Grafana stack (Tempo + Prometheus + Loki)

```json
{
  "env": {
    "AUTOTEL_BACKEND": "stack",
    "TEMPO_BASE_URL": "http://localhost:3200",
    "PROMETHEUS_BASE_URL": "http://localhost:9090",
    "LOKI_BASE_URL": "http://localhost:3100"
  }
}
```

Each signal is wired only if its URL is set. Missing signals are cleanly reported as unsupported.

### autotel-devtools (share one local receiver)

```json
{
  "env": {
    "AUTOTEL_BACKEND": "devtools",
    "DEVTOOLS_BASE_URL": "http://localhost:4318"
  }
}
```

The built-in collector and `npx autotel-devtools` both want `:4318`. When the person already runs devtools (its UI is open, or test runs export to it), read from it rather than start a second receiver: the agent and the person then see the same traces. This is the setup for debugging a failed test: `autotel-playwright` and `autotel-vitest` annotate each test with `otel-trace-id` / `otel-trace`, and `summarize_trace` / `get_trace` with that id return the test span, its browser requests and the server spans that joined it.

### Auto-detect

```json
{ "env": { "AUTOTEL_BACKEND": "auto" } }
```

Probes well-known endpoints and picks what responds. Falls back to fixture data if nothing is reachable.

## Tool Catalog

Tools are registered per backend capability. Agents only see tools the backend can actually serve.

`discover_trace_fields` and `discover_log_fields` take a `search`: plain text matches any field containing it (`flags` finds `flags.cache`), and `*` or `?` match the whole name (`http.*`).

| Group                      | Tools                                                                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trace investigation        | `search_traces`, `search_spans`, `get_trace`, `summarize_trace`, `import_traces` (stdio: load an OTLP file from a CI run)                                                                                           |
| Topology / discovery       | `list_services`, `list_operations`, `service_map`, `discover_services`, `discover_trace_fields`, `discover_log_fields`                                                                                              |
| Diagnosis                  | `list_issues`, `get_issue`, `find_errors`, `find_anomalies`, `find_root_cause`, `check_slos`, `explain_slowdown`                                                                                                    |
| Cross-signal               | `correlate` (trace + metrics + logs for a traceId)                                                                                                                                                                  |
| LLM analytics              | `get_llm_usage` (with USD cost), `get_llm_expensive_traces` (ranked by USD), `get_llm_slow_traces`, `get_llm_model_stats`, `list_llm_models`, `list_llm_tools`                                                      |
| Metrics / logs             | `list_metrics`, `get_metric_series` (a metric's data points over a window), `search_logs` (devtools included), `get_state_transitions` (counts per state change), `get_entity_history` (one instance's transitions) |
| OTel semantic conventions  | `semconv_list_namespaces`, `semconv_get_namespace`, `semconv_refresh_cache`                                                                                                                                         |
| Collector schema           | `collector_list_components`, `collector_component_schema`, `collector_component_readme`, `collector_validate_component_config`, `collector_get_versions`, `collector_refresh_catalog`                               |
| Health                     | `backend_health`, `backend_capabilities`, `list_capabilities`                                                                                                                                                       |
| MCP server analytics       | `mcp_sessions`: agent sessions on an MCP server you instrument, with each call's intent, the outcome, common tool paths and where sessions fail; per-tool latency, error rate and result size                       |
| Coding agents (devtools)   | `agent_usage`: spend by session, prompt, repository or agent, with `cost` / `tokens` completeness; `agent_sessions`: search history by text, with failed tool calls and flagged replies                             |
| Live validation (devtools) | `semconv_validate`: received telemetry against semantic conventions through `weaver`; `run: true` re-checks                                                                                                         |

Report `agent_usage` totals with their completeness: `partial` is a lower bound and `unknown` is not zero. When `agent_sessions` answers `textCaptured: false`, no match means nothing was exported, not that it never happened. A flagged reply points at wording, not proof.

Span `filters` take the names the tools use: `service`, `operation` (or `operationName`, `operation_name`), `trace_id`, `duration_ms`, `status_code`, `has_error`, or any span attribute key. camelCase and dotted spellings resolve to the same field. When a filtered query returns nothing and a filter's field exists on no span, the response's `hint` names it.

Ask `what_changed` first when behaviour shifted: it lists each `service.version` and `feature_flag.version` change in the window (`from` / `to`, or `lookbackMinutes`), with error rate and p95 before and after. Pass `serviceName` for one service.

In `mcp_sessions`, `tools` ranks each tool by p95 with its failure categories and result size. A session is `running` while a background task has no reported outcome.

Start triage with `list_issues` (grouped failures with status, count, trend, versions and affected users), then `get_issue` for the stack, latest trace and nearby logs.

## Skills

The server publishes skills over MCP (`io.modelcontextprotocol/skills`):
`autotel-mcp`, `analyze-traces` and `debug-missing-spans`. A client with the
extension loads them through `skills/list` and `skills/get`; any client can
read the files as `skill://<name>/<path>` resources.

## Resources

| URI                                                         | Content                                                    |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| `otel://capabilities`                                       | Server manifest                                            |
| `otel://tool-catalog`                                       | All tools with workflow hints                              |
| `otel://backend/capabilities`                               | Backend declared + runtime-probed signal availability      |
| `otel://dashboards`                                         | Index of prebuilt dashboards                               |
| `otel://dashboards/grafana-llm`                             | Grafana dashboard JSON for LLM workloads (import directly) |
| `otel://semconv/namespaces`                                 | OTel semantic-convention namespaces                        |
| `otel://collector/versions` / `otel://collector/components` | OTel collector schema catalog                              |
| `ui://autotel/trace-view.html`                              | Waterfall view for `get_trace` (MCP Apps)                  |

Clients that render MCP Apps (Claude, ChatGPT, VS Code) show `get_trace` as an interactive waterfall. A span the user clicks reaches the model as context, so a follow-up question refers to it.

## Environment Variables

| Variable                        | Default                  | Purpose                                                                                              |
| ------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `AUTOTEL_BACKEND`               | `collector`              | `collector` / `devtools` / `jaeger` / `tempo` / `prometheus` / `loki` / `stack` / `auto` / `fixture` |
| `DEVTOOLS_BASE_URL`             | `http://localhost:4318`  | autotel-devtools to read from (devtools backend)                                                     |
| `AUTOTEL_TRANSPORT`             | `stdio`                  | `stdio` / `http`                                                                                     |
| `AUTOTEL_PORT` / `AUTOTEL_HOST` | `3000` / `127.0.0.1`     | HTTP bind                                                                                            |
| `AUTOTEL_ALLOWED_HOSTS`         | localhost only           | Hostnames the HTTP endpoint answers for (no scheme or port; replaces the localhost default)          |
| `AUTOTEL_ALLOWED_ORIGINS`       | localhost only           | Hostnames of browser origins allowed to call it (`app.example.com`)                                  |
| `AUTOTEL_COLLECTOR_PORT`        | `4318`                   | OTLP receiver port (collector backend)                                                               |
| `AUTOTEL_PERSIST`               | —                        | libsql file path (persistent collector storage)                                                      |
| `AUTOTEL_RETENTION_MS`          | `3600000` / `86400000`   | Data retention (in-memory / persistent)                                                              |
| `AUTOTEL_SELF_TRACE_ENDPOINT`   | —                        | OTLP endpoint for traces of this server's own tool calls                                             |
| `JAEGER_BASE_URL`               | `http://localhost:16686` | Jaeger backend                                                                                       |
| `TEMPO_BASE_URL`                | `http://localhost:3200`  | Tempo backend                                                                                        |
| `PROMETHEUS_BASE_URL`           | `http://localhost:9090`  | Prometheus backend                                                                                   |
| `LOKI_BASE_URL`                 | `http://localhost:3100`  | Loki backend                                                                                         |
| `AUTOTEL_LLM_PRICES_JSON`       | —                        | Path to custom model pricing JSON                                                                    |
| `AUTOTEL_SOURCEMAPS`            | —                        | Directory of production `.map` files for source-mapping exception stacks                             |
| `AUTOTEL_ISSUES_DESTINATION`    | —                        | JSON destination (webhook, claude-code, cursor, devin, slack, pagerduty) for issue sends             |
| `AUTOTEL_ISSUES_WEBHOOK`        | —                        | Webhook shorthand; `AUTOTEL_ISSUES_WEBHOOK_SECRET` signs it with HMAC-SHA256                         |
| `AUTOTEL_ISSUES_THRESHOLD`      | `5`                      | Occurrences before an issue is sent                                                                  |
| `AUTOTEL_ISSUES_QUIET_MINUTES`  | `60`                     | Silence after which a new occurrence counts as a recurrence                                          |
| `AUTOTEL_ISSUES_STATE`          | beside `--persist`       | JSON file for sent-state and run history                                                             |

## LLM Cost Attribution

`get_llm_usage` returns `totalCostUsd` and per-model / per-service USD breakdowns. Pricing catalog covers current Claude (3/4/4.5/4.6/4.7), GPT-4/4.1/4o, o1/o3, Gemini 1.5/2.0/2.5, Mistral, and Llama families. Unknown models contribute to `unpricedRequests` (coverage gap, never silent `$0`).

Override with:

```bash
AUTOTEL_LLM_PRICES_JSON=/path/to/prices.json
```

Where `prices.json` is `{ "model-name": { "inputPerMtok": N, "outputPerMtok": N } }`. Longest-prefix matching handles dated variants (`gpt-4o-2024-11-20` → `gpt-4o`).

`get_llm_expensive_traces` now sorts by USD spend, not token count.

## Transports

| Transport | Endpoint    | Use                                              |
| --------- | ----------- | ------------------------------------------------ |
| `stdio`   | —           | Default. Claude Code, Cursor, Codex, Copilot CLI |
| `http`    | `POST /mcp` | Streamable HTTP MCP clients                      |

There is no `sse` transport: HTTP+SSE has been deprecated since protocol
`2025-03-26` and is gone. `--transport http` is Streamable HTTP.

`GET /health` is exposed when HTTP is active. Returns
`{ status, backend, transport, protocol, signals, detail, version }` for k8s
readiness probes, where `protocol` is `{ revision, legacy }`.

## Protocol

Speaks MCP `2026-07-28` — no `initialize` handshake, no session header,
`server/discover` for capability discovery, cacheable list results. Because
every request is self-describing, any request can land on any instance: plain
round-robin routing, no sticky sessions, no shared session store, and nothing
to keep warm between requests.

2025-era clients (the v1 SDK that Claude Code, Claude Desktop and Cursor still
ship) are served from the **same tool definitions** through the SDK's stateless
legacy path, so existing MCP clients keep working unchanged.

The HTTP entry builds a server instance per request and stdio builds one per
connection, from one factory — an instance holds nothing between requests.

## Common Mistakes

- Do NOT expect trace tools to register against a Prometheus-only backend: capability-aware registration hides them, and runtime probing hides tools whose backends are configured-but-unreachable. Check `otel://backend/capabilities` for the live view.
- Do NOT confuse `autotel-mcp` (the query server) with `autotel-mcp-instrumentation` (the OTel plugin for instrumenting MCP servers themselves): they're separate packages.
- Do NOT reach for an `sse` transport or a session header: neither exists. `http` is Streamable HTTP, and `2026-07-28` has no sessions at all.
- Do NOT guess at backend endpoints: `AUTOTEL_BACKEND=auto` probes them for you and composes a `CompositeBackend` automatically.
- Use `get_llm_expensive_traces` over `get_llm_slow_traces` when answering cost questions: slow traces are ranked by latency, expensive traces by USD spend.

## Feature flag decisions

Use `compare_feature_flags` when both logs and traces are available to compare
all flag answers, including boolean off and flags beyond the first projected on
a span. It reads canonical evaluation logs and exact span outcomes. Missing spans
mean unknown error rate/latency; counts are sampled. Inspect evidence traces before
claiming a flag caused the regression. `what_changed` reads version changes from
span projections and cannot see every evaluation.
