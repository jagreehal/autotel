---
name: autotel-devtools
description: >
  Standalone OTLP receiver with a Svelte web UI for local-dev observability. Use when a developer wants to see OpenTelemetry traces, logs, metrics, and service maps streaming from a running app without setting up Jaeger/Tempo/Prometheus — either as a CLI dashboard or an embedded `<autotel-devtools>` widget.
---

# autotel-devtools

Local-dev OTLP receiver with a browser UI. Think TanStack Devtools for OpenTelemetry. Runs as CLI or embeds as a Shadow-DOM-isolated widget in any web app.

## Quick Start: pick an approach

### Standalone dashboard

```bash
npx autotel-devtools
# → OTLP receiver on :4318, UI at http://localhost:4318
```

Point any OTel-instrumented app at it. The endpoints accept **both OTLP/JSON and
OTLP/protobuf**, chosen from the request `Content-Type`, so protobuf-default SDKs
(Python/Java/Go) work with no extra config. Both accept `Content-Encoding: gzip`:

```bash
# JS (defaults to JSON, or set http/protobuf — both work)
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 node app.js

# Python/Java/Go (default to http/protobuf)
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 python app.py
```

### Receiver and app in one command

```bash
npx autotel-devtools run -- node app.js
npx autotel-devtools run --verify -- npm test   # exit 1 when no telemetry arrived
npx autotel-devtools run --verify --timeout 30 -- npm run dev   # a server: stop and pass at the first telemetry
```

Use `--timeout` for any command that does not exit by itself; without it `--verify` checks when the app exits. Many servers send nothing until they handle a request, so send one while it waits.

`run` points every `OTEL_EXPORTER_OTLP_*` endpoint at the receiver, stops with the app and exits with its code. Receiver options go before the `--`; add `--db telemetry.sqlite` to keep what arrived. The app still needs an OpenTelemetry SDK. After instrumenting a service, use `run --verify` to prove that telemetry leaves it: the last line counts the spans, logs and metrics received.

### Embedded widget

```html
<script src="http://localhost:4318/widget.js"></script>
<autotel-devtools></autotel-devtools>
```

Shadow-DOM-isolated. Never leaks styles into the host page.

If the same page runs `autotel-web`, pass `collectorOwnsOrigin: true` to its `init`/`initFull`: the widget polls `/api/query/*` on the devtools origin, and fetch instrumentation would otherwise export every poll as a trace of its own.

### Programmatic (Node + autotel)

```typescript
import { init, withTracing } from 'autotel';
import { createDevtools } from 'autotel-devtools';

const { exporter, close } = createDevtools({ port: 4318, verbose: true });

init({
  service: 'my-app',
  endpoint: 'http://localhost:4318',
  spanProcessors: [exporter], // stream spans to the devtools UI
});

export const loadUser = withTracing({ name: 'user.load' })(
  (ctx) => async (id: string) => {
    // ... span shows up live in devtools
  },
);
```

## Package Entry Points

| Import                      | What                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `autotel-devtools`          | `createDevtools()`, `DevtoolsServer`, exporters, types                                                                                                         |
| `autotel-devtools/server`   | `DevtoolsServer`, OTLP parsing (`parseOtlpTraces`, `parseOtlpLogs`), HTTP routes (`attachDevtoolsRoutes`, `createDevtoolsHttpServer`), telemetry-limit helpers |
| `autotel-devtools/exporter` | `DevtoolsSpanExporter` (standalone)                                                                                                                            |
| `autotel-devtools/testing`  | `waitForSpan`, `waitForDistributedTrace`, `findSpans`, `fetchSpans`, `clearTraces` over the receiver's readback                                                |

## Server Endpoints

| Route                                              | What                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| `POST /v1/traces` · `/v1/logs` · `/v1/metrics`     | OTLP receivers: JSON or protobuf, gzipped or not                           |
| `GET /v1/traces` · `/v1/logs`                      | Readback of held traces and logs (each log carries `traceId` / `spanId`)   |
| `GET /`                                            | Dashboard UI (see Views below)                                             |
| `POST /api/query/{traces,logs,errors,metrics}`     | Server-side query over the durable store                                   |
| `POST /api/query/webmcp`                           | WebMCP tool surface, folded server-side over every page of results         |
| `GET /api/agents/usage`                            | Coding-agent spend by session, prompt, repository or agent                 |
| `GET /api/agents/sessions?q=`                      | Coding-agent history search, with failed tool calls and flagged replies    |
| `GET /api/analysis/flags`                          | Feature flag decisions by flag and answer, with span outcomes              |
| `GET /api/issues`                                  | Issues with status, counts and trend                                       |
| `GET /api/issues/:fingerprint?start=&end=`         | One issue with its trace, steps and logs, for the last occurrence by `end` |
| `GET /api/coverage`                                | Entry points with no telemetry, plus `freshness` of the map                |
| `GET /api/validation` · `POST /api/validation/run` | Received telemetry checked against semconv (needs `weaver`)                |
| `GET /widget.js`                                   | Embeddable widget bundle (IIFE)                                            |
| `GET /healthz`                                     | Health check                                                               |
| `WS /ws`                                           | WebSocket stream (history replay on connect)                               |

## Views in the UI

- **Traces**: waterfall + flame graph with the trace's logs listed under it (click a line to select its span), search with 300 ms debounce; `q=` in a shared URL fills the search. Hovering a row or trace-list operation (or Space on the cursor row) shows the attributes your code set; the span panel collapses resource and auto-instrumentation attributes under **Resource & auto**, and opens it when your code set nothing on the span. Set business attributes (`user.id`, `order.outcome`) on spans and they appear on hover
- **Agents**: coding-agent sessions (Claude Code, opencode, Codex) folded by `autotel-agents`, with cost split by model, effort, skill, sub-agent and prompt. `npx autotel-devtools claude` starts the receiver and launches Claude Code wired to it, spans included — its `claude_code.interaction` → `llm_request` / `tool` hierarchy lands in **Traces**
- **GenAI**: LLM calls with tokens, cost and streaming timing. The Trace view is a live waterfall of the run (bars on a time axis with duration and cost, folded rows, slowest and failed calls marked, running parents drawn as running); arrow keys move through the tree, Enter opens a span
- **Flow**: request flow across services
- **Resources**: derived from ingested telemetry
- **Queries**: database statements grouped by `db.statement.hash` (from `autotel-db`), per database: count, total, p95, rows examined against returned, the plan with its stages, an index suggestion, and "Repeated ×N" when one trace runs a statement more than once. Each plan names the run it came from; spans without a plan say whether explain is off, failed, or has nothing to plan. The waterfall marks FULL SCAN and ×N on database rows. Full-page viewer only
- **Service map**: visualises call graph, including calls between services that carry no CLIENT/SERVER kinds
- **Metrics**: per-metric time series; histograms sum every series (click a legend row to isolate one) and count each observation once in Percentiles and Heatmap
- **Logs**: severity/resource filtering
- **Errors**: aggregated and grouped by fingerprint. An open error shows the source line that threw with an editor link, then the user's steps (`exception.breadcrumbs`, from `autotel-web` with `breadcrumbs: true`) and the request's logs in one list. **Copy for AI** copies it all as a prompt. Steps and copy are in the full-page viewer
- **Web Vitals**: LCP, INP, CLS, FCP and TTFB per page from `browser.web_vital` events (`autotel-web/full`), as the median of the visits in the window. Select a number for the element, resource and timings behind it. Pass a `route` reader so pages group by `app.screen.name`. Full-page viewer only
- **Security**: security events and detected signal chains
- **Compare**: cohort comparison between two selections, including an experiment's arms, plus feature flag decisions by answer with the error rate and p95 of the spans that made them
- **Coverage**: entry points that have emitted nothing
- **WebMCP**: browser tool surface from `autotel-webmcp` spans, which tools the agent can currently see, what the browser dropped, what results cost in bytes. Full-page viewer only, it does not fit the embedded widget's gzip budget

## WebMCP tools (the viewer as an agent-callable API)

The full-page viewer registers its own read-only WebMCP tools, so an agent driving the browser reads the same telemetry the panel shows — no CLI, no API key, no screenshots.

| Tool                       | Input                | Answers                                                           |
| -------------------------- | -------------------- | ----------------------------------------------------------------- |
| `autotel_query_traces`     | `query`, `limit`     | Search traces — one row each: name, service, status, duration     |
| `autotel_get_trace`        | `traceId` (required) | Every span of one trace                                           |
| `autotel_list_errors`      | `query`              | What is failing, grouped by fingerprint                           |
| `autotel_query_logs`       | `query`, `limit`     | Search log records, with the trace id when there is one           |
| `autotel_webmcp_inventory` | —                    | The page's own WebMCP tool surface, including dropped annotations |

`query` is the same query language as the UI's query bar. Results are projected to the columns the list views show and capped per call; `autotel_get_trace` is how an agent asks for spans.

## The query language

```text
service = api duration > 100    # conditions side by side mean AND
status = ERROR OR duration > 1s
name contains checkout
user.id = "u-42"                # anything not a first-class field is an attribute
severity_number >= 17           # logs: error and above
SAVE20                          # a bare word is free text
```

**Fields.** Traces: `service`, `name`, `kind`, `duration`, `status`, `trace_id`,
`span_id`, `parent_span_id`. Logs: `service`, `severity`, `severity_number`,
`trace_id`, `span_id`, `body`. Anything else is looked up as an attribute, so
every attribute a service emits is queryable without being declared. `service`
and `duration` have an index per trace: use them to narrow a large history.

**Free text** matches those fields and every attribute value — so an order id
or coupon code set with `ctx.setAttribute` finds its span when typed on its
own, as the viewer displays it, array elements included. Attribute **keys** are
not matched: every span carries resource keys like `host.name` and
`process.command`, so matching keys would make ordinary words match everything.
Search by key with `key = value`. Nested attributes match by dotted key:
`bound.id = 2` finds `{ bound: { id: 2 } }`.

Registered against `document.modelContext` directly — no library, no runtime dependency. Registration is a no-op in a browser without WebMCP, so no feature detection is needed.

**Full-page only, both at runtime and in the bundle.** The embedded widget is a guest in someone else's page, where `document.modelContext` belongs to that page — devtools tools there would change what its agent sees and land in its own WebMCP tab. `vite.widget.config.ts` also swaps `src/widget/webmcp.ts` for `webmcp.lean.ts` in the embedded build, so its bundle carries none of the tool definitions.

## Environment Variables

| Variable                   | Default     | Purpose                                                    |
| -------------------------- | ----------- | ---------------------------------------------------------- |
| `AUTOTEL_DEVTOOLS_PORT`    | `4318`      | Server port                                                |
| `AUTOTEL_DEVTOOLS_HOST`    | `127.0.0.1` | Bind host                                                  |
| `AUTOTEL_DEVTOOLS_TITLE`   | —           | Dashboard title                                            |
| `AUTOTEL_MAX_TRACE_COUNT`  | `100`       | Max traces retained in memory, most recently updated first |
| `AUTOTEL_MAX_LOG_COUNT`    | `100`       | Max logs retained                                          |
| `AUTOTEL_MAX_METRIC_COUNT` | `100`       | Max metric points retained                                 |

## CLI

```bash
npx autotel-devtools 4319                                       # port as bare positional
npx autotel-devtools --port 4319 --host 0.0.0.0 --title "My App"
npx autotel-devtools --db ./telemetry.sqlite                    # keep telemetry across restarts
```

| Arg / Flag | Short | Purpose                                                      |
| ---------- | ----- | ------------------------------------------------------------ |
| `[port]`   | —     | Listen port shorthand for `--port` (explicit `--port` wins)  |
| `--port`   | `-p`  | Listen port (default 4318); walks to next free port if taken |
| `--host`   | `-H`  | Bind host (default 127.0.0.1)                                |
| `--title`  | `-t`  | Dashboard title                                              |

Route coding agents here for every new session, by editing their own config:

```bash
npx autotel-devtools agents enable          # Claude Code + Codex
npx autotel-devtools agents enable --repository=name --target=claude-code
npx autotel-devtools agents status
npx autotel-devtools agents disable         # removes only values still as written
```

`npx autotel-devtools claude --log-api-bodies` (or `agents enable --log-api-bodies`) also exports Claude Code's raw API bodies (`OTEL_LOG_RAW_API_BODIES=1`). The Agents tab then shows stop reasons, thinking tokens, cache writes by lifetime and the largest request. The bodies hold the conversation, so they are off by default.

Claude Code gets the telemetry env in `~/.claude/settings.json` plus a SessionStart hook that tags each session with its repository (`--repository=path|name|off`). Codex gets a marked `[otel]` block in `~/.codex/config.toml`; a file that already configures `otel` is left untouched. Restart the agent afterwards.

## Asserting on another process's spans

`autotel-devtools/testing` polls `GET /v1/traces` so a test can wait for spans a service exported elsewhere:

```ts
import { clearTraces, waitForSpan } from 'autotel-devtools/testing';

beforeEach(() => clearTraces());

it('stores the order', async () => {
  await fetch(`${API}/orders`, { method: 'POST', headers: traceHeaders() });
  const span = await waitForSpan({
    traceId,
    service: 'orders',
    name: /INSERT/,
  });
  expect(span.attributes['db.system']).toBe('postgresql');
});
```

`waitForDistributedTrace(traceId, { until, settleMs, timeoutMs })` returns the spans a trace caused, following links to consumers that started their own trace. It throws if the trace is still growing at `timeoutMs`, or if the receiver dropped spans it had returned: raise `AUTOTEL_MAX_TRACE_COUNT` on a busy receiver. For a batch handler such as KafkaJS `eachBatch`, pass a linked per-message span as `until`. Assert on the result with `autotel-vitest/matchers`.

`waitForSpan` and `findSpans` take a caller's `signal`. On timeout, `waitForSpan` lists what the trace received. `GET /v1/logs` returns held logs with each record's `traceId` and `spanId`.

## Debugging a failed test from its trace

Export a test run to devtools and look the failed test up by the id its runner annotated: `otel-trace-id` (autotel-playwright) or `otel-trace` (autotel-vitest).

```bash
npx autotel-devtools
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npx playwright test
```

An e2e trace holds the test span, a CLIENT span per browser request, and the server spans that continued the injected `traceparent`. A server-side 200 that still left the page unchanged points at the client; a missing server span under a browser request points at propagation or a server killed before it flushed (see the autotel-playwright skill). `POST /api/query/traces` returns the same data as JSON, and autotel-mcp's `devtools` backend hands it to an agent.

## Works With

- **autotel**: pass `exporter` into `spanProcessors` for live streaming
- **Standard OpenTelemetry SDK**: any OTLP exporter targeting `http://localhost:4318` works; autotel is not required
- **Browser apps**: the widget is a custom element with Shadow DOM, so drop it in without CSS conflicts

## Common Mistakes

- Do NOT start a second receiver while one is running: it moves to `:4319` (gRPC to `:4320`) with a warning, and exports to `:4318` keep landing in the first one, so the new UI stays empty. Stop the other instance, or point `OTEL_EXPORTER_OTLP_ENDPOINT` at the port it printed.
- Do NOT use the widget in Node: it's a browser-only IIFE bundle. Use `createDevtools()` server-side instead.
- Do NOT set a production OTLP endpoint at `localhost:4318`: devtools is a local viewer. It keeps telemetry in memory unless you pass `--db`, and the live tail holds 100 items per signal (`AUTOTEL_MAX_*_COUNT`).
- Do NOT embed the widget into pages served via strict CSP without allowing `http://localhost:4318`: the WebSocket connection and script load both need the devtools origin allowed.
- Do NOT expect the WebMCP tools in the embedded widget: they are full-page only, by design and by build. Open the viewer at `http://localhost:4318`.
- Do NOT confuse the two builds: the **server** uses tsup (Node ESM + CJS), the **widget** uses Vite's IIFE build. Don't import `autotel-devtools/server` into widget code; it pulls in Node APIs.
