# autotel-devtools

Standalone OTLP receiver with web UI for local development. Think TanStack Devtools for OpenTelemetry.

## Overview

`autotel-devtools` provides two modes:

1. **Standalone OTLP Receiver** - Run as CLI to receive OpenTelemetry data
2. **Embeddable Widget** - Add a devtools panel to your web app

```
┌─────────────────────────────────────────────┐
│  Standalone Mode                            │
│                                             │
│  npx autotel-devtools                       │
│  ┌───────────────────────────────────────┐ │
│  │  HTTP Server (port 4318)               │ │
│  │  ├── POST /v1/traces  ← OTLP JSON/PB │ │
│  │  ├── POST /v1/logs     ← OTLP JSON/PB │ │
│  │  ├── POST /v1/metrics  ← OTLP JSON/PB │ │
│  │  ├── GET  /            → Full page UI  │ │
│  │  ├── GET  /widget.js   → Widget bundle │ │
│  │  ├── GET  /healthz     → Health check  │ │
│  │  └── WS   /ws          ←→ WebSocket    │ │
│  └───────────────────────────────────────┘ │
│  OTLP/gRPC receiver (port 4317)             │
└─────────────────────────────────────────────┘
```

## Quick Start

### Installing with pnpm

This package pulls in `esbuild` and `protobufjs`, both of which run install
scripts. pnpm 10+ blocks those by default and then refuses to run anything else
until you decide about them, so `pnpm install && pnpm start` fails on a fresh
clone with a deps-status error rather than an obvious one. Decide once in
`pnpm-workspace.yaml`:

```yaml
allowBuilds:
  esbuild: true
  protobufjs: true # or false: its script only prints a version notice
```

### Standalone Mode

```bash
# Run the OTLP receiver
npx autotel-devtools

# Configure your app to send to it
OTEL_EXPORTER_OTLP_PROTOCOL=http/json \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
node app.js
```

Or start both together. `run` sets the endpoint for your app, stops with it, and
exits with its exit code:

```bash
npx autotel-devtools run -- node app.js

# Fail when the app sent nothing: for CI, or an agent checking its instrumentation
npx autotel-devtools run --verify -- npm test

# A server doesn't exit: stop it and pass at the first telemetry, or fail after 30s
npx autotel-devtools run --verify --timeout 30 -- npm run dev
```

Many servers send nothing until they handle a request. Send yours one while
`--timeout` counts down.

Your app still needs an OpenTelemetry SDK. The receiver, and its in-memory
store, goes away with the app; pass `--db telemetry.sqlite` to keep it.

The endpoints accept **both OTLP/JSON and OTLP/protobuf** (`application/x-protobuf`),
chosen from the request `Content-Type`. SDKs that default to protobuf over OTLP
HTTP, including the Python, Java, and Go OpenTelemetry SDKs, work with no extra
configuration:

```bash
# Python / Java / Go SDKs default to http/protobuf; point them at the receiver
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 python app.py
```

Both encodings accept `Content-Encoding: gzip`, up to 64 MiB inflated. A protobuf
request gets a protobuf response: an empty body on success, a `google.rpc.Status`
on error. JSON clients get the accepted counts. Other receivers can reuse the
decoder from `autotel-devtools/otlp-proto`.

Open http://localhost:4318 to see traces, logs, and metrics.

SDKs configured for OTLP/gRPC can use the standard endpoint directly:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317 python app.py
```

### Embedded Widget

Add the widget to your web app:

```html
<script src="http://localhost:4318/widget.js"></script>
<autotel-devtools></autotel-devtools>
```

Or programmatically:

```html
<script>
  // Mount the widget manually
  const container = document.createElement('div');
  document.body.appendChild(container);

  // Auto-detect WebSocket URL
  const script = document.currentScript;
  const widgetUrl = new URL(script.src);
  const wsUrl = `ws://${widgetUrl.host}/ws`;

  // Widget opens as a floating panel
</script>
```

### Programmatic API

Use in Node.js with autotel:

```typescript
import { init, withTracing } from 'autotel';
import { createDevtools } from 'autotel-devtools';

const { server, httpServer, exporter, port, close } = createDevtools({
  port: 4318,
  verbose: true,
});

// Wire up to autotel
init({
  service: 'my-app',
  endpoint: 'http://localhost:4318',
  spanProcessors: [exporter], // Stream to devtools
});

// Your traced code
const myFunction = withTracing({ name: 'example.run' })((ctx) => async () => {
  // ... this span appears in devtools
});
```

## Architecture

### Server (Node.js)

- **DevtoolsServer** - WebSocket server + in-memory data store
- **HTTP Routes** - OTLP receivers for traces/logs/metrics (JSON + protobuf)
- **gRPC Receiver** - canonical OTLP trace, log, and metric services on port 4317

#### Detecting the receiver

Every response carries an `x-autotel-devtools: <version>` header, and `GET /healthz`
returns `{ ok, service: "autotel-devtools", version, clients }`. Use either to confirm
you are talking to autotel-devtools rather than another OTLP collector that happens to
share the port. For example before pointing an exporter at `:4318`:

```ts
import { probePortHolder } from 'autotel-devtools/server';

// 'autotel-devtools' | 'foreign' | 'none'
const holder = await probePortHolder('127.0.0.1', 4318);
```

If you start the receiver and the requested port is held by a _foreign_ process (some
IDEs run their own OTLP collector on `:4318`), the CLI falls forward to the next free
port and warns that exporters still aimed at the busy port are reaching that other
process. Point them at the bound port, or free the original.

- **Exporters** - OpenTelemetry span/log exporters

### Widget (Svelte 5)

- **Shadow DOM** - Isolated styles, no conflicts with app CSS
- **Svelte 5 runes** - Reactive state via a signal shim that preserves a `.value` API
- **Views** - Traces, Logs, Metrics, Errors, Web Vitals, Resources, Service Map

## Features

### Implemented

- ✅ Real-time OTLP ingestion (traces, logs, metrics)
- ✅ WebSocket streaming with history replay
- ✅ **Query language** over traces and logs, run as SQL against a sqlite store (see below)
- ✅ **Persistence**: `--db` keeps telemetry across restarts; retention applies count and byte caps
- ✅ Traces view with waterfall (tree connectors, event markers, critical path) + flame graph
- ✅ **Your attributes first**: hovering a timeline row shows the attributes your code set, and hovering a trace-list row (or Space on the cursor row) shows the services it crossed, where a failure started, the slowest spans by self time in start order and the root's attributes; the span panel lists them above a "Resource & auto" section, collapsed unless your code set nothing on the span
- ✅ Logs view with a query bar and severity filtering
- ✅ Clear empties the server's store along with the browser's; the Traces tab opens on the trace list
- ✅ **Metrics view**: server-reduced time series, merged histogram distributions, interpolated quantiles, sparklines, and capped exemplars that open the trace behind a spike
- ✅ Error aggregation and grouping, with the steps and logs around each error
- ✅ **Web Vitals view**: LCP, INP, CLS, FCP and TTFB per page
- ✅ Service map visualization
- ✅ Resources view (derived from telemetry)
- ✅ GenAI run summaries + narrated walkthrough
- ✅ **Agents view**: observe coding agents (Claude Code, opencode), with cost split by model, effort, skill, sub-agent and prompt
- ✅ **WebMCP tools**: the full-page viewer offers its stored telemetry to an agent driving the page (see below)
- ✅ Global time window shared by every tab
- ✅ Live tail that freezes while you read, with a "N new" pill to catch up
- ✅ Configurable telemetry limits (env vars)
- ✅ Widget position persistence (localStorage)
- ✅ Export traces as JSON
- ✅ Custom element support (`<autotel-devtools>`)

### GenAI: read an agent run at a glance

When your app emits OpenTelemetry GenAI spans (Vercel AI SDK, Pydantic AI, OpenAI
Agents, Anthropic, Google GenAI, LangChain, …), the **GenAI** tab gives two extras
on top of the per-span detail. Each row is titled `provider/model`; agent
(`invoke_agent`) and tool (`execute_tool`) spans carry no model, so they are
titled by agent or tool name instead, and the tool name is searchable in the
filter box.

- A **run summary strip** sits above the detail for any multi-span run: total
  cost (table-priced; a trailing `+` marks a lower bound when some calls are
  unpriced), input→output tokens, reasoning tokens, model calls, tool
  executions, sub-agents, duration and errors.
- An **Explain run** button steps through the run in chronological order with
  plain-language narration of each step. Auto-play or step manually with the
  arrow keys / Space (Esc exits); clicking a span jumps the tour to that step.
  Use it to show a teammate or a client what the agent did, which tools it
  called, and where the cost went.
- The **Trace** view draws the run as a live waterfall: model calls, tool calls
  and sub-agents as bars on a time axis, each with its duration and cost. Rows
  fold, the slowest call and failed calls are marked, and a run in progress
  draws its open parents as running. The tree takes the keyboard: arrow keys
  move and fold, Enter opens the span.

### Agents: observe Claude Code (and other coding agents)

Coding agents like **Claude Code** emit OpenTelemetry **metrics and log events**.
The **Agents** tab reconstructs them into a session-centric view, and splits the
spend by model, effort, skill, sub-agent and prompt. Powered by the
[`autotel-agents`](../autotel-agents) package, which also handles opencode and is
one adapter away from Codex.

One command starts the receiver _and_ launches Claude Code wired to it:

```bash
npx autotel-devtools claude
```

This sets the telemetry env for a live local view: OTLP **`http/protobuf`**, 1s
export intervals, and `session.id` kept on metrics. It also turns on Claude
Code's span hierarchy — `claude_code.interaction` → `llm_request` / `tool`, with
the sub-agent tree on `parent_agent_id` — which lands in the **Traces** tab. The
receiver also accepts standard OTLP/gRPC on `:4317`. Then open the UI and switch
to **Agents**.

- `--print-env`: print the env block instead of launching (for managed-settings
  / MDM / VS Code), e.g. `npx autotel-devtools claude --print-env`.
- `--log-prompts`: capture prompt _text_ (default is private: length only).
- `--log-api-bodies`: export the raw API request and response bodies. The
  Agents tab reads stop reasons, thinking tokens, cache writes by lifetime and
  request size from them. They hold the whole conversation, so they are off by
  default. `agents enable --log-api-bodies` writes the same setting.

To route **every** new session here without a wrapper, write the route into the
agents' own config once:

```bash
npx autotel-devtools agents enable                       # Claude Code + Codex
npx autotel-devtools agents enable --target=codex --endpoint=http://127.0.0.1:14318
npx autotel-devtools agents status
npx autotel-devtools agents disable
```

- **Claude Code**: sets the same env as above in `~/.claude/settings.json`
  (`$CLAUDE_CONFIG_DIR`). A signal-specific endpoint, `OTEL_SDK_DISABLED`, or an
  active `ENABLE_BETA_TRACING_DETAILED` + `BETA_TRACING_ENDPOINT` pair is taken
  over too, since each would otherwise win. Claude Desktop's Setup profile
  overrides user settings, so route it there separately.
- **Codex**: appends a marked `[otel]` block (log, trace and metrics exporters,
  OTLP/HTTP binary) to `~/.codex/config.toml` (`$CODEX_HOME`). If the file
  already configures `otel` anywhere else, it refuses and changes nothing.
- What was written is recorded in `~/.config/autotel-devtools/agents.json`
  (`$XDG_CONFIG_HOME`). `disable` removes only values still as written, leaves
  anything you changed since, and does **not** restore earlier destinations.
  Restart the agent after either command.
- **Repository**: `--repository=path|name|off` (default `path`). Claude Code
  gets a SessionStart hook that sends the session's repository (the main
  checkout, so worktrees group together) to the receiver; the Agents tab then
  shows it per session and filters by it. `name` sends no filesystem path,
  `off` installs no hook. Codex has no user-level hook to install.

An agent can ask what a session spent: `GET /api/agents/usage?repository=<name>&latest=prompt`
(also `session`, `prompt`, `agent`, `latest=session`), or the `agent_usage` tool in
`autotel-mcp`. Every total says whether cost and tokens are `complete`, `partial`
(a lower bound) or `unknown` (not zero: nothing was measured).

An agent can also search history: `GET /api/agents/sessions?q=retry.ts` (also
`session`, `repository`, `agent`, `limit`), or the `agent_sessions` tool in
`autotel-mcp`. It matches prompts, replies, tool names and inputs, and errors, and
returns each session's hits, failed tool calls and flagged replies. Text matches
need `--log-prompts`; `textCaptured: false` in the answer says nothing was exported.

With `--log-prompts`, the Agents tab flags replies whose wording claims success,
excuses a shortcut, blames something else, hands work back or claims to
understand. A success claim with no shell command run for its prompt is marked
"nothing ran". A flag points at wording; it is not proof. Requests Claude Code
makes for itself (session title, prompt suggestions, summaries) are counted as
**side calls**: in the session's total, not in any prompt's. With
`--log-api-bodies`, a request row expands to what it added to the context:
the prompt, attached `<system-reminder>`s, hook output and tool results, and any
change in the system prompt or tools since the previous request.

What you get per session: a **timeline** (prompts → tool calls → API requests →
decisions), a **rollup** (cost, tokens, requests, lines changed), and breakdowns
by **tool category**, **MCP server** (`mcp__server__tool`), **sub-agent** (`Task`)
and **skill** (`Skill`). Plus an aggregate strip across all sessions. Cost uses
the agent's reported `cost_usd`, falling back to a token estimate (badged). MCP
protocol internals live in `autotel-mcp-instrumentation`.

## Querying

The Traces and Logs tabs take a query, which the server compiles to SQL and runs
against everything it has kept, rather than only what is on screen.

```
service = api AND duration > 100
name CONTAINS checkout
http.response.status_code = 500
service IN [api, web, worker]
name REGEXP "^GET /users/[0-9]+$"
severity_number >= 17          # logs: error and above
parent_span_id = NULL          # root spans only
"user id" = "u-42"             # quote a key a bare word can't spell
checkout                       # bare words are free text
SAVE20                         # ...including attribute *values*
```

**Fields.** Traces: `service`, `name`, `kind`, `duration`, `status`, `trace_id`,
`span_id`, `parent_span_id`. Logs: `service`, `severity`, `severity_number`,
`trace_id`, `span_id`, `body`. **Anything else is looked up as an attribute**, so
every attribute your services emit is queryable without being declared.

**Free text** matches those first-class fields _and every attribute value_ — so
the order id or coupon code you set with `ctx.setAttribute` finds its span when
you type it on its own. Attribute **keys** are not matched: every span carries
resource keys like `host.name` and `process.command`, so matching keys would
make ordinary words match everything. Search by key with `key = value`.

**Nested attributes** match by dotted key: `bound.id = 2` finds a span or log
whose attributes hold `{ bound: { id: 2 } }`.

`severity` and `severity_number` both exist on purpose: the text is what you
read, but "error and above" is a numeric comparison and string ordering cannot
express it.

**Operators.** `=` `!=` `>` `<` `>=` `<=` for comparison; `CONTAINS`,
`NOT CONTAINS`, `^` (starts with), `$` (ends with), `REGEXP` / `=~`,
`NOT REGEXP` / `!~` for text; `IN` / `NOT IN` with `[…]`; `= NULL` and
`!= NULL` for presence. Combine with `AND`, `OR` and parentheses. Two
conditions side by side mean `AND`.

Values are always sent as bound parameters and field names always come from a
schema, so nothing you type reaches the SQL string.

### The HTTP API

The same query the UI runs is available over HTTP, so a test can assert on what
a run actually emitted instead of on a log line. Requests to the `/api/*`
endpoints must come from loopback, or the server answers `403 Forbidden`.

| Endpoint                       | Body / result                                                        |
| ------------------------------ | -------------------------------------------------------------------- |
| `POST /api/query/traces`       | `{ query, window?, limit?, cursor? }` → `{ traces, nextCursor }`     |
| `POST /api/query/logs`         | same shape, over logs                                                |
| `POST /api/query/errors`       | same shape, error spans only                                         |
| `POST /api/query/metrics`      | `{ name, window?, maxPoints? }` → `{ series }`                       |
| `GET /api/query/traces/fields` | `{ fields }` - the bare field names a query can use                  |
| `GET /api/stats`               | `{ traceCount, spanCount, logCount, bytesUsed, maxBytes, … }`        |
| `GET /v1/traces`               | every trace held, no query                                           |
| `DELETE /v1/traces`            | `{ cleared: true }` - empty the store between tests                  |
| `GET /v1/logs`                 | `{ logs, count }` - every log held, each with its `traceId`/`spanId` |
| `GET /healthz`                 | `{ ok, service, version, clients }`                                  |

`query` takes the language above, so anything the Traces tab can filter on, a
script can too. Metrics take a `name` instead. Each returned trace carries
`traceId`, `service`, `rootSpan`, `spans`, `duration` and `status`.

### Asserting on traces in CI

Clear the store, run the thing, then ask what it emitted. A query count is a far
steadier assertion than a duration:

```bash
curl -sX DELETE http://127.0.0.1:4318/v1/traces
node app.js

curl -s -X POST http://127.0.0.1:4318/api/query/traces \
  -H 'content-type: application/json' \
  -d '{"query":"name = \"GET /feed\"","limit":1}' \
  | jq -e '.traces[0].spans | length == 2'
```

That fails the moment someone reintroduces an N+1 on `/feed`, and it does not
care how fast the machine running CI happens to be.

### Asserting from a test, across processes

`autotel/testing` sees spans from the test's own process only. When the test
drives a service running elsewhere, `autotel-devtools/testing` polls the
readback above, so the assertion is on what the service actually sent:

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
  expect(span.attributes['db.statement']).toContain('INSERT INTO orders');
});
```

Pass the test's own `traceId` so other tests' traffic never satisfies the
query. On timeout the error lists what that trace did receive, and says so
when spans arrived only under other trace ids: a hop that dropped
`traceparent`. `findSpans` and `fetchSpans` return without waiting;
`{ endpoint }` points any of them at a receiver other than
`http://127.0.0.1:4318`.

To assert on a whole flow, `waitForDistributedTrace(traceId, { until })` returns
the spans a trace caused, including work a queue consumer did in its own linked
trace. It waits for `until`, then for `settleMs` (1000) with no new span. It
throws at `timeoutMs` (10000) if the trace is still growing.
[`autotel-vitest/matchers`](https://www.npmjs.com/package/autotel-vitest) has
matchers for the result.

The receiver keeps the 100 most recently updated traces. Raise
`AUTOTEL_MAX_TRACE_COUNT` when your services record more than that during a test.

### Live tail and the time window

The list follows new data by default. It **freezes** the moment you type a
query, scroll back, select a row, or bound the time window, and a "N new" pill
counts the matches instead of reordering rows under you. Click the pill to catch
up. There is no mode to manage: freezing follows from what you did.

The time window is one control shared by every tab. Presets track _now_ rather
than freezing when clicked, and **"All time" means "I haven't said"**: a view
may fit itself to its own data then, but a window you choose is never widened or
cropped, because an empty 15-minute window is the answer.

### Reading it from a CLI or an agent

The same store backs `autotel-mcp`'s `devtools` backend, so `autotel diagnose`,
`autotel query` and the MCP tools read what the viewer shows:

```bash
autotel diagnose errors --backend devtools --devtools-base-url http://localhost:4318
```

### Asking an in-page agent

The full-page viewer also registers itself as a set of [WebMCP](https://github.com/webmachinelearning/webmcp)
tools, so an AI agent driving the browser can read the same telemetry without a
CLI, an API key or a screenshot. Open the viewer in a browser that supports
WebMCP and the tools are there:

| Tool                       | Answers                                                           |
| -------------------------- | ----------------------------------------------------------------- |
| `autotel_query_traces`     | Search traces — one row each: name, service, status, duration     |
| `autotel_get_trace`        | Every span of one trace, by id                                    |
| `autotel_list_errors`      | What is failing, grouped by fingerprint                           |
| `autotel_query_logs`       | Search log records, with the trace id when there is one           |
| `autotel_webmcp_inventory` | The page's own WebMCP tool surface, including dropped annotations |

They take the [query language](#querying) above, so "show me failing checkouts
over 500ms" reaches the agent as `status = ERROR name contains checkout duration > 500`.
Results are projected down to the columns the panel lists and capped per call,
because a page of full span trees is mostly context the agent pays for and does
not read.

Read-only, and **full-page only**: the embedded widget is a guest in someone
else's page, where `document.modelContext` belongs to that page. Registered
against the browser's WebMCP API directly, with no runtime dependency; in a
browser without WebMCP nothing is registered.

## Semantic-convention validation

Devtools can replay what it has received into [weaver](https://github.com/open-telemetry/weaver)'s live check and report what upstream OpenTelemetry semantic conventions say about it: deprecated attributes, names not in the registry, attributes that are not stable yet.

weaver is optional and not bundled. Put it on `PATH` (or point `AUTOTEL_WEAVER_BIN` at it); without it both routes answer `status: "unavailable"` with an install hint. weaver resolves the upstream registry from GitHub on each run, so a run needs network.

```bash
curl -X POST localhost:4318/api/validation/run   # replay held telemetry into weaver, return findings
curl localhost:4318/api/validation               # latest result; "stale": true once newer telemetry arrived
```

Findings are grouped by advice and counted per entity, violations first:

```json
{
  "level": "violation",
  "id": "deprecated",
  "attribute": "http.method",
  "signal": "span",
  "signalName": "GET /orders",
  "count": 12,
  "message": "Attribute 'http.method' is deprecated; reason = 'renamed', note = 'Replaced by `http.request.method`.'."
}
```

The replay uses the newest 200 OTLP batches per signal, so older telemetry the viewer still shows can fall outside a run.

## Web Vitals

The Web Vitals tab lists each page's LCP, INP, CLS, FCP and TTFB from the
`browser.web_vital` events `autotel-web/full` sends: the median of the visits in
the time window, rated on the published thresholds. Select a number for the
visits behind it and what the browser blamed (element, resource, phase timings).
These are visits on your machine, not field data.

## Issues

Failures are grouped into **issues**, the way Cloudflare Workers Issues and
error trackers do, for every runtime autotel instruments:

- **What counts:** thrown exceptions (span status ERROR), handled errors
  (`console.error` inside a span, recorded by autotel as an exception without
  failing the span), HTTP 5xx responses, error-level logs outside any trace,
  and autotel's own detectors: `autotel.LogFlood` (one log line repeated 100+
  times in an invocation) and `autotel.RunawayAlarm` (a Durable Object alarm
  rescheduling in a loop). One trace is one occurrence, so a throw and the 500
  it caused are counted once.
- **Grouping:** service + exception type + the top three app stack frames
  (function and file name only, so rebuilds and unrelated edits keep the
  issue), or the normalised message without a stack. An
  `exception.fingerprint` attribute overrides it. The same key is used by the
  Errors tab and by autotel-mcp (`autotel-devtools/issues`).
- **Source maps:** stacks are mapped before grouping, from the maps beside
  local bundles (`wrangler dev`, Vite, esbuild) inside the source root, or from
  `AUTOTEL_DEVTOOLS_SOURCEMAPS` for production bundles.
- **What happened around it:** an open error shows the source line that threw, with a
  link to your editor, then the user's steps (`exception.breadcrumbs`, from
  `autotel-web` with `breadcrumbs: true`) and the failing request's logs in one
  list. **Copy for AI** copies all of it as a prompt for a coding agent.
- **Status:** active, resolved, ignored. A newer occurrence reopens a resolved
  issue; ignored stays ignored. Occurrence details are kept 7 days; issues stay
  listed after they expire.
- **Automations:** send an issue when it reaches N occurrences, or when it
  returns after a quiet period (1 hour to 365 days). Destinations: webhook
  (HMAC-signed), Claude Code routine, Cursor, Devin, Slack, PagerDuty. Each
  send is retried up to three times and recorded as a run; "Send" on an issue
  sends it now. Configure them from the Errors tab (full viewer) or the API.

```text
GET    /api/issues?status=active&service=api&start=&end=
GET    /api/issues/:fingerprint?start=&end=  issue + latest trace + breadcrumbs + its logs + runs
POST   /api/issues/:fingerprint/status       { "status": "resolved" }
POST   /api/issues/:fingerprint/send         { "destinationId": "…", "start": …, "end": … }
GET|POST /api/issue-destinations             credentials are never returned
DELETE /api/issue-destinations/:id
GET|POST /api/issue-automations              { "trigger": { "type": "threshold", "count": 5 }, "destinationId": "…" }
DELETE /api/issue-automations/:id
GET    /api/issue-runs?fingerprint=
```

`start` and `end` (epoch ms) pick the occurrence described: the last one by
`end`. Without `end`, both describe the newest.

**Without changing app code:** Node apps start with
`node --import autotel/auto app.js` and the standard `OTEL_SERVICE_NAME` /
`OTEL_EXPORTER_OTLP_ENDPOINT` variables. Cloudflare Workers add a Tail Worker
built with `autotel-cloudflare/tail` to `tail_consumers`. Spans Cloudflare
exports itself count too: an invocation whose `cloudflare.outcome` is not `ok`
is a failure.

Webhooks carry `x-autotel-timestamp` and `x-autotel-signature:
sha256=HMAC_SHA256(secret, "<timestamp>.<body>")`; verify both and reject old
timestamps.

## Configuration

### Environment Variables

```bash
AUTOTEL_MAX_TRACE_COUNT=10000    # Live-tail buffer size (default: 100)
AUTOTEL_MAX_LOG_COUNT=10000      # Live-tail buffer size (default: 100)
AUTOTEL_DEVTOOLS_DB=./tel.db     # sqlite file for the store (default: in-memory)
AUTOTEL_DEVTOOLS_MAX_TRACES=100000  # Traces retained in the store before pruning
AUTOTEL_DEVTOOLS_PORT=4318       # Server port (default: 4318)
AUTOTEL_DEVTOOLS_GRPC_PORT=4317  # OTLP/gRPC port (default: 4317)
AUTOTEL_DEVTOOLS_DB_MAX_SIZE=2gb # Logical sqlite retention cap
AUTOTEL_DEVTOOLS_HOST=127.0.0.1  # Bind host (default: 127.0.0.1)
AUTOTEL_DEVTOOLS_TITLE="My App"  # Dashboard title (optional)
AUTOTEL_DEVTOOLS_SOURCE_ROOT=.   # Root GET /source may read (default: cwd on a loopback bind, else off; `false` disables)
AUTOTEL_DEVTOOLS_SOURCEMAPS=./maps  # Production .map files, matched to stack frames by bundle file name
```

### CLI Options

```bash
npx autotel-devtools 4319                      # port as a bare positional
npx autotel-devtools --port 4319 --host 0.0.0.0
npx autotel-devtools --db ./telemetry.db        # keep telemetry across restarts
npx autotel-devtools run -- node app.js         # receiver + your app wired to it
npx autotel-devtools claude                     # receiver + launch Claude Code wired to it
npx autotel-devtools claude --print-env         # print the telemetry env, don't launch
npx autotel-devtools agents enable              # route Claude Code + Codex here persistently
```

Arguments:

- `[port]` - Port to listen on, shorthand for `--port` (an explicit `--port` always wins)

Subcommands:

- `run [options] [--verify [--timeout <seconds>]] -- <command>` - Start the receiver and your app wired to it, and exit with the app's code. `--verify` exits 1 when no telemetry arrived. `--timeout` stops the app and exits 0 at the first telemetry, or exits 1 after that many seconds. Takes the options below.
- `claude [claude args]` - Start the receiver and launch Claude Code wired to it (open the **Agents** tab). `--print-env` prints the env block instead; `--log-prompts` opts into prompt-text capture (default: private); `--log-api-bodies` exports the raw API bodies for stop reasons, thinking and cache lifetimes. `--port`/`--host` apply to the receiver; anything else is passed through to `claude`.

Options:

- `--port, -p` - Port to listen on (default: 4318). If the port is taken, the receiver walks forward to the next free port and prints a warning.
- `--host, -H` - Host to bind to (default: 127.0.0.1)
- `--title, -t` - Dashboard title, used for the startup banner and the browser tab (default: `autotel-devtools`). Useful when several dashboards are open at once.
- `--db, -d` - sqlite file backing the store, so telemetry survives a restart (default: in-memory, which keeps everything until the process exits)
- `--max-traces` - Traces retained in the store before the oldest are pruned (default: 100000). Pruning runs every 30s.
- `--grpc-port` - OTLP/gRPC port (default: 4317). If busy, the receiver reports the fallback port.
- `--db-max-size` - Logical sqlite retention cap (`512mb`, `2gb`, etc.). Counts rows and indexes. Defaults to 512 MiB in memory and 2 GiB on disk.

When bound to a loopback host, the receiver listens on **both** `127.0.0.1`
and `::1`, so a client connecting via `localhost` reaches it regardless of how
the OS resolves `localhost` (macOS prefers IPv6 `::1`). The startup banner
prints every address it bound, and warns when it cannot bind a family rather
than failing silently. Both listeners serve the HTTP routes _and_ the `/ws`
live tail, so the widget streams whichever form of `localhost` it resolved.

## Behind a dev-server proxy

If your app's dev server proxies `/v1/traces` to the receiver, two bugs make
spans vanish with **no error**:

```ts
// Express / http-proxy-middleware
import { createProxyMiddleware } from 'http-proxy-middleware';

app.use(
  '/v1/traces',
  createProxyMiddleware({
    // (a) Express strips the mount prefix before calling middleware, so the
    //     proxy would otherwise forward "/" instead of "/v1/traces".
    pathRewrite: () => '/v1/traces',
    // (b) Use 127.0.0.1, NOT localhost. On macOS `localhost` resolves to ::1;
    //     pin the family so you reach the receiver deterministically.
    target: 'http://127.0.0.1:4318',
    changeOrigin: true,
  }),
);
```

> Symptom of either bug: the browser shows the request leaving (200/no error),
> but the receiver stays empty. Always verify on the **receiver** side (below).
> The browser trying to send proves nothing.

## Verifying ingestion in tests

The receiver exposes an HTTP read-back so a test can assert the collector
**received** spans, rather than that the client tried to send them. A
browser-level route intercept can fake the second one by fulfilling the request
before it reaches any server:

```bash
GET    /v1/traces   # → { traces: [...], count: N }  what the receiver has
DELETE /v1/traces   # clear captured telemetry (reset between tests)
```

```ts
// Playwright / integration test: bypass any page.route() intercept and ask
// the collector directly.
await fetch(`${RECEIVER}/v1/traces`, { method: 'DELETE' }); // reset
await runTheUserFlow(); // app emits spans
await expect
  .poll(async () => (await (await fetch(`${RECEIVER}/v1/traces`)).json()).count)
  .toBeGreaterThan(0);
```

These read-back calls run from Node with no `Origin` header, so the origin guard
below leaves them alone.

## Trace payload shape

The server **answers in full and streams compact**. Every HTTP response carries
a complete trace, so `GET /v1/traces`, `POST /api/query/traces` and anything
else you can `curl` need no decoding.

The `/ws` stream is the one exception. It leaves off any span `endTime` that
`startTime + duration` already reproduces, which is 32% of the compressed
payload on a large trace. Writing your own WebSocket client? Rehydrate in one
call:

```ts
import { decodeTraces } from 'autotel-devtools/wire';

ws.addEventListener('message', (event) => {
  const data = JSON.parse(event.data);
  const traces = decodeTraces(data.traces ?? []);
});
```

Responses over 1 KiB are gzipped when the client accepts it, and the WebSocket
negotiates `permessage-deflate`. Browser `fetch`, browser `WebSocket` and
undici all handle that transparently, so this is normally invisible.

## Read-surface origin guard

OTLP **ingestion** (`POST /v1/{traces,logs,metrics}`), `GET /widget.js` and
`GET /healthz` are open to any origin. Browser apps on arbitrary dev origins
must be able to send telemetry and load the embeddable widget. The **read**
surface is not: `GET /v1/traces`, `DELETE /v1/traces` and the `/ws` WebSocket are
origin-checked so a web page you happen to be visiting can't `fetch()` or stream
your locally captured prompts, responses and tokens.

- A non-loopback `Origin` (a cross-origin browser read) is rejected with `403`.
- When bound to a loopback host (the default), a non-loopback `Host` (DNS
  rebinding) is also rejected. `--host 0.0.0.0` opts into network exposure and
  applies only the `Origin` check.

The embedded widget keeps working. It connects from a loopback origin
(`http://localhost:<your-app-port>`). Server-side reads with no `Origin` pass.

## License

Apache-2.0

### Feature flag decisions

Span detail shows all `feature_flag.evaluation` logs for the selected span.
**Compare → Feature flag decisions** groups evaluation logs by flag, service,
and answer (including boolean off) and reports error rate and p95 from exact
correlated spans. It covers flags beyond the first span-attribute projection.
Missing spans mean unknown outcomes, and correlation is not causation. The
receiver reads up to 20,000 evaluations in the selected window and flags a cap;
narrow the window for fuller counts. Passive PostHog snapshots are not evaluations.
