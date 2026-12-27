# autotel-mcp (MCP Server)

MCP server for AI agents to investigate OpenTelemetry traces, metrics, and logs.

## Your Role

You are working on the MCP investigation server. This is NOT the instrumentation package (that's autotel-mcp-instrumentation). This package is an MCP server that AI agents connect to for querying and investigating telemetry data.

## Tech Stack

- **MCP SDK**: `@modelcontextprotocol/server` + `@modelcontextprotocol/node` ^2.0.0 (protocol `2026-07-28`). Not the v1 `@modelcontextprotocol/sdk`, which tops out at `2025-11-25`.
- **Both eras served, one factory**: `createMcpHandler` / `serveStdio` default to `legacy: 'stateless'`, so 2025-era clients (the v1 SDK that Claude Code, Claude Desktop and Cursor still ship) are answered from the same `app.createServer` definitions. `test/legacy-client.test.ts` drives a real v1 client against the real entry point — the claim is worthless without it. Do not switch to `legacy: 'reject'` without deleting that suite deliberately.
- **Storage**: @libsql/client (in-memory or persistent)
- **OTLP**: @opentelemetry/otlp-transformer for ingestion
- **Validation**: zod
- **Build**: tsdown
- **Testing**: vitest

## Architecture

- `src/backends/`: TelemetryBackend interface + implementations. Self-hosted/OSS: collector, jaeger, tempo, prometheus, loki, devtools, fixture, plus `composite` (per-signal fan-out) and `autodetect`.
- **devtools backend pushes queries down.** autotel-devtools keeps telemetry in a sqlite store with a query language, so `searchTraces` compiles the structured query into query text (`query-pushdown.ts`) and `POST /api/query/traces` runs it as SQL over the whole retained history — not as a JS filter over the hundred-trace live tail. Metrics come from `/api/metrics` + `/api/query/metrics`, so devtools now declares `metrics: 'available'`. The compiler's output is checked against the real grammar, imported from `autotel-devtools/query`, so the two cannot drift into a 400 for a query nobody typed. Both searches send a window when its ends are finite: `searchTraces` its own, `searchSpans` the end alone (devtools windows by trace start, and a trace starts with its earliest span). autotel-mcp applies the exact window to the spans it reads.
- **The devtools query path verifies the response shape, not just the status.** It returns results as _already filtered_, so a bare 200 from anything on that URL would present unfiltered traces as query matches. The query response always carries `nextCursor`; the older read-back shape carries `count`. A response without `nextCursor` means "fall back", and the probe result is cached so a legacy server costs one failed request per process.
- **`jaeger` speaks two query APIs.** Jaeger 2.22 serves neither `/api/services` nor `/api/traces?service=` (it keeps `/api/traces/{id}`). The backend tries the old API and moves to `/api/v3` for good on a 404, so older servers pay nothing. `/api/v3/traces` answers in OTLP/JSON, parsed by the collector's `parseTraces`, and an empty search is a 404 saying `No traces found`, not an empty list.
- `cloudflare`: traces and Workers logs over Cloudflare's SQL API. Cloudflare samples by window width, so the backend hydrates each trace in a narrow window around its start. The header of `backends/cloudflare/index.ts` lists the API behaviour checked against the live service.
- `datadog`: traces (spans search), logs (logs search), metrics (`/api/v1/query`), and `aggregateSpans` pushdown (spans analytics API). The spans API can be limited to 5 requests/min and every spans endpoint shares that bucket, so `searchTraces` stays at two requests (find ids, then one `trace_id:(a OR b)` hydration), `searchSpans` at one. Never hydrate per trace.
- Grafana Cloud is the `stack` backend with auth: `grafanaAuth()` in `factory.ts` builds basic auth from `GRAFANA_CLOUD_TOKEN` and the per-signal `*_USERNAME`. Tempo/Loki/Prometheus take a `headers` argument; keep every request passing it.
- `tools/index.ts` `scoped()` wraps the server per toolset: it skips tools outside `AUTOTEL_TOOLSETS`/`AUTOTEL_OMIT_TOOLS` and makes every `z.object` input schema `.strict()`. New tool files register through it; do not call `registerTool` on the raw server.
- Analytics (`tools/analytics.ts`) samples across the window in 4 slices (`sampleAcrossWindow`), not one newest-N search, unless the backend implements `aggregateSpans`. 4 is the Datadog rate-limit budget; do not raise it.
- **MCP Events** (`modules/telemetry-events.ts`, registered by `tools/events.ts` from `app.ts`): `events/list` + `events/poll` as custom request handlers on `server.server` (the SDK has no Events API), and `io.modelcontextprotocol/events` in capabilities. Poll only, because the server is stateless. The cursor is `t:<unixMs>`, the position checked up to; replay ceiling 24h, `maxAgeMs` honoured, `truncated` when either moves the start. Event ids come from upstream facts so duplicates are droppable. Payloads never carry error text (untrusted input; agents fetch it with tools). Deploy detection samples from an hour before the cursor so a change at the window start has a before side, with the same refine rule as `what_changed` (never on Datadog). SEP-3415's `NotFound` code (-32023) is provisional in the spec.
- **Skills over MCP** (`modules/skills.ts`, registered by `tools/skills.ts` from `app.ts`): `skills/list` + `skills/get` as custom request handlers on `server.server`, every file as a `skill://<name>/<path>` resource, and `io.modelcontextprotocol/skills` in capabilities. The catalog (`modules/skills-catalog.generated.ts`) is generated from the repo's `skills/` by `scripts/sync-skills.mjs` (the package ships without that directory, and an inlined catalog runs anywhere); `test/skills.test.ts` fails on drift, so run `pnpm sync:skills` after editing a published skill. Publish only skills about investigating live telemetry: `PUBLISHED` in the script.
- **Self-tracing** (`self-trace.ts`): `--self-trace` / `AUTOTEL_SELF_TRACE_ENDPOINT` instruments this server through `createApp({ wrapServer })`. Keep it a setting of its own: coding agents pass `OTEL_EXPORTER_OTLP_ENDPOINT` to the servers they start. Arguments and results stay unrecorded.
- **Tasks in `mcp_sessions`** (`modules/mcp-tasks.ts`): a call that ran as a task takes its outcome from `tasks/get` spans, matched on `mcp.task.id`. `settleTasks` rewrites the call span first, so sessions, latency and repeats need no task branches. That is one search on top of the four slices, the most Datadog allows in a minute.
- `traceUrl?()` on a backend becomes `url` on traces in tool results. Add it to any backend with a UI.
- Hosted vendors, traces only: logfire, signoz — these declare `metrics`/`logs` as `unsupported` rather than returning empty results, so a caller can tell "this backend can't answer that" from "there is nothing there".
- `src/tools/`: MCP tool registrations, split by investigation domain
- `src/modules/`: Pure logic (no MCP dependency), testable in isolation
- `src/resources/`: MCP resource registrations
- `src/apps/`: MCP Apps views. `trace-view.ts` serves the autotel-devtools waterfall as `ui://autotel/trace-view.html` and links it from `get_trace`. The build copies the script into `dist/` (`copy` in `tsdown.config.ts`), because autotel-devtools is a dev dependency and is not installed beside a published autotel-mcp
- `span.kind` is a tag on every backend that knows it (`spanKindTag` in `span-mapping.ts`): the waterfall colours bars by kind

## Commands

```bash
pnpm test                  # Unit tests
pnpm build                 # Build package
pnpm dev                   # Watch mode (stdio)
pnpm dev:http              # Watch mode (HTTP)
```

## Boundaries

- Tools are in `src/tools/`, logic is in `src/modules/`. Tools call modules, never the reverse.
- Backends implement TelemetryBackend interface. Never access backend internals from tools.
- The collector backend runs an OTLP receiver on a separate port from the MCP HTTP server. It decodes protobuf with `autotel-devtools/otlp-proto`, inlined at build time, so `protobufjs` is a real dependency here. `test/otlp-protobuf.dist.test.ts` runs the built server, because vitest resolves that import differently from Node.
- `app.createServer` is a per-request factory, not a shared instance: 2026-07-28 has no handshake and no session, so a server instance must hold nothing between requests. Anything expensive (the backend, the signal probe) is built once in `createApp`/`start` and closed over.
- Tools are read-only queries. Register them with `annotations: READ_ONLY` from `tools/shared.ts`.
