# autotel-drizzle

## 1.0.25

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0
  - autotel-db@0.1.3

## 1.0.24

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0
  - autotel-db@0.1.3

## 1.0.23

### Patch Changes

- 018732b: With `explain` on, Postgres plans each statement with the values you ran it with. This covers `sql.placeholder()` values passed to `execute()` and direct `query(text, values)` calls. `db.plan.blocks` reports the whole plan's buffer total, as Postgres counts it.

## 1.0.22

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0
  - autotel-db@0.1.3

## 1.0.21

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0
  - autotel-db@0.1.3

## 1.0.20

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0
  - autotel-db@0.1.3

## 1.0.19

### Patch Changes

- 681412f: OpenTelemetry SDK 3.2, OTLP exporters and instrumentations 0.303, auto-instrumentations-node 0.85 and resource-detector-gcp 0.62. Peer ranges for the 0.x packages move to the new minor. autotel-mongodb leaves `db.collection.name` off collection-less commands such as `ping` on both drivers.

  autotel-web:

  - `route` puts the route template on every span, log and event as `app.screen.name`. `autotel-web/routes` reads it from React Router, TanStack Router or Vue Router. Web vitals keep the screen their navigation started on.
  - URL attributes keep origin and path by default. Set `captureUrlQuery: true` to keep query strings and fragments.
  - On page hide the newest spans go first, in requests that fit the browser's unload quota.
  - `app.jank` uses long-animation-frame where available and names the script that ran longest.
  - An error captured and then rethrown reports once.

  autotel-aws:

  - SQS, SNS and EventBridge invocations are `CONSUMER` spans with `messaging.*` attributes in the producer's trace. EventBridge events get `faas.trigger: pubsub`.
  - Trace context comes from SQS and SNS message attributes, the SNS envelope in an SQS body, EventBridge `detail._traceContext`, `AWSTraceHeader`, and headers in any case.
  - `traceLambda` records `captureResponse` and exception attributes like `wrapHandler`, and `tracingMiddleware` flushes before Lambda freezes.
  - `EventBridgeLambdaEvent` takes its `detail` type as a parameter.

- Updated dependencies [681412f]
  - autotel@9.11.1
  - autotel-db@0.1.3

## 1.0.18

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0
  - autotel-db@0.1.3

## 1.0.17

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1
  - autotel-db@0.1.3

## 1.0.16

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.
- Updated dependencies [7fce0e6]
  - autotel-db@0.1.3

## 1.0.15

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0
  - autotel-db@0.1.2

## 1.0.14

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0
  - autotel-db@0.1.2

## 1.0.13

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2
  - autotel-db@0.1.2

## 1.0.12

### Patch Changes

- 9ac5828: Query plans over postgres.js, semantic conventions 1.45, and the current OpenTelemetry JS releases.

  **autotel-drizzle**

  - `explain` captures plans when drizzle runs on postgres.js. Raw SQL goes through `sql.unsafe()`, and statements inside `db.transaction()` get their plan from a connection reserved with `sql.reserve()`, inside a rolled-back transaction with a lock timeout.
  - An integration suite runs drizzle over postgres.js and node-postgres against a real server: `POSTGRES_TEST_URL=postgres://... pnpm test:integration`.

  **autotel-aws**

  - Lambda spans carry the invocation ID as `faas.invocation.id`, the name semantic conventions 1.45 uses. Queries that read `faas.invocation_id` need the new name.

  **Dependencies**

  - OpenTelemetry JS SDK 3.1.1, the 0.301.2 experimental packages, `@opentelemetry/semantic-conventions` 1.45.0, `@opentelemetry/auto-instrumentations-node` 0.83.1.

- Updated dependencies [9ac5828]
  - autotel@9.8.1
  - autotel-db@0.1.2

## 1.0.11

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0
  - autotel-db@0.1.2

## 1.0.10

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1
  - autotel-db@0.1.2

## 1.0.9

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0
  - autotel-db@0.1.2

## 1.0.8

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0
  - autotel-db@0.1.1

## 1.0.7

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2
  - autotel-db@0.1.1

## 1.0.6

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1
  - autotel-db@0.1.1

## 1.0.5

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0
  - autotel-db@0.1.1

## 1.0.4

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0
  - autotel-db@0.1.1

## 1.0.3

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0
  - autotel-db@0.1.1

## 1.0.2

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0
  - autotel-db@0.1.1

## 1.0.1

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0
  - autotel-db@0.1.1

## 1.0.0

### Major Changes

- 039f92c: Adopt OpenTelemetry JS SDK 3 and add state transitions.

  **SDK 3:** upgrade to Node.js 22.15+ and `@opentelemetry/api` 1.10.

  - Import `@opentelemetry/sdk-trace` in place of `sdk-trace-base`, `sdk-trace-node` and `sdk-trace-web`, and `@opentelemetry/api` in place of `api-logs`.
  - Use `TracerProvider` for the Basic, Node and Web providers, and `trace.setGlobalTracerProvider()` for `register()`.
  - Pass processors an options object: `new BatchSpanProcessor({ exporter })`.
  - Rename `SdkLogRecord` to `ReadWriteLogRecord`. `SpanAttributeValue` in `autotel-subscribers` is now `unknown`.
  - Send to Jaeger over OTLP.
  - `init()` reads `OTEL_BSP_*`, `OTEL_SPAN_*` and `OTEL_ATTRIBUTE_*`.

  **State transitions:**

  - **autotel:** `transition()` counts `autotel.state.transitions` after a persisted write, whatever the sampling decision. `init()` warns when another tracer provider holds the global, and sets `deployment.environment` and `deployment.environment.name` to one value, taken from `environment`, then either key in `OTEL_RESOURCE_ATTRIBUTES` or `resourceAttributes`, then `NODE_ENV`.
  - **autotel-subscribers:** `ArchitectureSnapshotSubscriber` adds aggregated `transitions`.
  - **autotel-mongoose:** prototype `watchTransitions()` records transitions from a change stream.
  - **autotel-mcp:** `get_state_transitions` and `get_entity_history` read them. `getMetricSeries` takes `groupBy`, the collector keeps metric temporality and start times, and Loki attribute filters reach structured metadata.

  `autotel-aws/durable` has an install command in its README.

### Patch Changes

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0
  - autotel-db@0.1.1

## 0.3.16

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1
  - autotel-db@0.1.1

## 0.3.15

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0
  - autotel-db@0.1.1

## 0.3.14

### Patch Changes

- Updated dependencies [d753d18]
  - autotel@8.7.0
  - autotel-db@0.1.1

## 0.3.13

### Patch Changes

- Updated dependencies [a42d45f]
  - autotel@8.6.2
  - autotel-db@0.1.1

## 0.3.12

### Patch Changes

- Updated dependencies [e27fe95]
  - autotel@8.6.1
  - autotel-db@0.1.1

## 0.3.11

### Patch Changes

- Updated dependencies [d62deb1]
  - autotel@8.6.0
  - autotel-db@0.1.1

## 0.3.10

### Patch Changes

- Updated dependencies [3e5fb70]
  - autotel@8.5.0
  - autotel-db@0.1.1

## 0.3.9

### Patch Changes

- Updated dependencies [615995a]
  - autotel@8.4.1
  - autotel-db@0.1.1

## 0.3.8

### Patch Changes

- Updated dependencies [4157f58]
  - autotel@8.4.0
  - autotel-db@0.1.1

## 0.3.7

### Patch Changes

- Updated dependencies [dfea242]
  - autotel@8.3.0
  - autotel-db@0.1.1

## 0.3.6

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2
  - autotel-db@0.1.1

## 0.3.5

### Patch Changes

- Updated dependencies [c45d662]
  - autotel@8.2.1
  - autotel-db@0.1.0

## 0.3.4

### Patch Changes

- Updated dependencies [77093ad]
  - autotel@8.2.0
  - autotel-db@0.1.0

## 0.3.3

### Patch Changes

- Updated dependencies [86124a8]
- Updated dependencies [47f8bd7]
  - autotel@8.1.0
  - autotel-db@0.1.0

## 0.3.2

### Patch Changes

- Updated dependencies [db02467]
  - autotel@8.0.0
  - autotel-db@0.1.0

## 0.3.1

### Patch Changes

- Updated dependencies [0472a97]
  - autotel@7.10.1
  - autotel-db@0.1.0

## 0.3.0

### Minor Changes

- d7ec28e: Query insight for MongoDB and Postgres, with a Queries tab in devtools.

  - **`autotel-db`** (new): the shared vocabulary. `hashStatement()` for `db.statement.hash`, `planAttributes()` for `db.plan.*`, and `readPlan()` / `groupQueries()` for readers.
  - **`autotel-mongodb`** (new): `serializeMongoStatement()` and `serializeMongoCommand()` record each query with its values replaced by `?`, so repeats group. `planFromExplain()` reads `explain()` output, including an index suggestion by the Equality, Sort, Range rule.
  - **`autotel-mongoose`**: `db.query.text` records the value-free shape, and every operation sets `db.statement.hash`. To capture values, pass `dbStatementSerializer: (_op, payload) => JSON.stringify(payload)`. The new `explain: 'plan' | 'analyze'` option adds the plan to query and aggregate spans after the query settles.
  - **`autotel-drizzle`**: plans use the shared names (`db.plan.full_scan` for a full scan) and add stages, blocking sorts and a capture status. Inside `db.transaction()`, plans come from a separate pooled connection.
  - **`autotel-devtools`**: a Queries tab groups statements per database with count, p95, rows examined against returned, the plan and its stages, the index to create, and repeats within a trace. The waterfall marks full scans and repeats.
  - **`autotel-mcp`**: `find_repeated_queries` groups through `autotel-db`.

### Patch Changes

- Updated dependencies [d7ec28e]
  - autotel-db@0.1.0

## 0.2.7

### Patch Changes

- 4b9125f: **autotel-tanstack:** `traceLoader` and `traceBeforeLoad` take the route context first and run your function inside their span:

  ```ts
  beforeLoad: (ctx) => traceBeforeLoad(ctx, async ({ search }) => { ... }),
  loader: (ctx) => traceLoader(ctx, async ({ params }) => { ... }),
  ```

  TanStack Router keeps typing `params`, `search` and the context `beforeLoad` returns, and spans you start inside a loader nest under it. `createTracedRoute(id).loader` and `.beforeLoad` take the context the same way.

  **autotel-audit:** `withAudit` and `securityEvent` default `onMissingContext` to `skip` when telemetry is off (no `init()` and no tracer provider) and to `warn` otherwise. `configureAudit({ onMissingContext })` sets a process-wide default; a per-call option overrides it.

  **autotel:** `hasTracerProvider()` reports whether an isolated or global tracer provider can record spans.

  **autotel-aws:** `autoInstrumentAWS()` loads the Smithy client in the ESM build as well as CJS.

  **autotel-mcp:** invalid CLI arguments set exit code 2.

  Dependencies are refreshed across the packages.

- Updated dependencies [32cf958]
- Updated dependencies [4b9125f]
  - autotel@7.10.0

## 0.2.6

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0

## 0.2.5

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0

## 0.2.4

### Patch Changes

- Updated dependencies [a72aaef]
  - autotel@7.7.1

## 0.2.3

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0

## 0.2.2

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2

## 0.2.1

### Patch Changes

- Updated dependencies [cb05004]
  - autotel@7.6.1

## 0.2.0

### Minor Changes

- 10c3f93: Track the current OpenTelemetry releases: SDK 2.11.0, experimental 0.222.0,
  auto-instrumentations 0.80.0.

  Spans now carry the current names for the attributes OpenTelemetry has renamed,
  so they line up with every other OTel producer:

  | before                | now                         |
  | --------------------- | --------------------------- |
  | `http.method`         | `http.request.method`       |
  | `http.status_code`    | `http.response.status_code` |
  | `http.url`            | `url.full`                  |
  | `http.scheme`         | `url.scheme`                |
  | `http.host`           | `server.address`            |
  | `http.target`         | `url.path` (+ `url.query`)  |
  | `db.system`           | `db.system.name`            |
  | `db.operation`        | `db.operation.name`         |
  | `db.name`             | `db.namespace`              |
  | `db.statement`        | `db.query.text`             |
  | `db.sql.table`        | `db.collection.name`        |
  | `rpc.system`          | `rpc.system.name`           |
  | `messaging.operation` | `messaging.operation.type`  |

  This covers `autotel`, `autotel-aws`, `autotel-cloudflare`, `autotel-tanstack`
  and `autotel-web`. Queries, dashboards and alerts pinned to the previous
  spellings should move to the new ones. `deployment.environment` now ships
  alongside `deployment.environment.name` everywhere, matching what `init()`
  already did.

  Everything that reads spans — `autotel-devtools`, `autotel-terminal`,
  `autotel-mcp`, `autotel-agents`, `autotel-audit`, `autotel-vscode`,
  `autotel-cli` — accepts both spellings, so existing traces keep rendering,
  filtering and aggregating as they did.

  `rpc.service` is unchanged. `autotel-drizzle` and `autotel-plugins` keep their
  `'legacy'` semconv mode exactly as documented.

### Patch Changes

- Updated dependencies [10c3f93]
  - autotel@7.6.0

## 0.1.3

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0

## 0.1.2

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0

## 0.1.1

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0

## 0.1.0

### Minor Changes

- 7a2f38c: Server-side querying, a durable store, and a shared time window.

  **Breaking.** `MetricData`, `DevtoolsServer.addMetric()` and `maxMetricCount`
  are removed, `DevtoolsData` no longer carries a `metrics` field, and snapshots
  no longer contain a `metrics` section. Nothing in the repo called `addMetric` and
  nothing produced a `MetricData`, so the practical blast radius is small —
  `TraceData` and `SpanAttributes` are unchanged, which is what the VS Code
  extension's backend adapters map onto, and `createDevtools()` keeps working with
  no new options because the store defaults to in-memory.

  **Query language.** A telemetry query language with a hand-written tokenizer,
  recursive-descent parser and SQL compiler: `service = api AND duration > 100`,
  `name CONTAINS checkout`, `http.status_code = 500`, `service IN [api, web]`,
  `name REGEXP "^GET "`, `parent = NULL`, parentheses, `AND`/`OR`, quoted field
  names for attribute keys a bare word cannot spell, and bare words as free text.
  Any field not declared as a column is looked up as a span attribute, so every
  attribute a service emits is queryable without being declared.

  Values always become bound parameters and identifiers always come from a schema,
  so no user-supplied text reaches the SQL string.

  **Durable store.** `DevtoolsStore` over `node:sqlite` — in the standard library
  on Node 24, which this package already required, so persistence costs no new
  dependency. Traces and spans with indexes, keyset pagination, a registered
  `REGEXP` function, and count-capped retention that prunes spans with their
  traces. `createDevtools()` accepts `dbPath` and `maxTraces`; both default to
  in-memory, so existing embedders keep their current behaviour and gain querying
  and paging.

  **`POST /api/query/traces`**, behind the same origin guard as the other
  read-back routes. A malformed query is a 400 with positioned errors rather than
  a 500, so the editor can point at the problem.

  **Shared time window.** One window across tabs, URL-serializable, with presets
  and a custom range. Presets are stored as intents so "Last 15m" keeps tracking
  now instead of freezing when it was clicked. "All" means no choice was made,
  which is what lets a view fit its own data without cropping a window the user
  actually asked for.

  **Live tail with freeze.** The trace list follows new data by default and
  freezes the moment you type a query, scroll back, select a row or bound the
  window — counting new matches in a pill instead of reordering rows underneath
  you. Freezing is a consequence of what you did, not a mode to manage.

  **bits-ui** for overlay primitives, with a portal container inside the widget's
  shadow root so popovers never render into the host page.

  **Metrics.** The tab is rebuilt on real OTel metric streams. The
  `event | funnel | outcome | value` model it used to render is **removed**:
  nothing ever produced it — `addMetric()` had no callers anywhere and
  `POST /v1/metrics` fed only the Agents tab — so the tab could never display
  anything. `MetricData`, `DevtoolsServer.addMetric()`, `metricsSignal`,
  `groupedMetricsSignal` and `maxMetricCount` are gone, and snapshots no longer
  carry a `metrics` section.

  In their place: a metric catalogue with sparklines, a multi-series time chart
  with axes and an isolating legend, a histogram bucket distribution with
  interpolated p50/p90/p99, and **clickable exemplars** that open the trace behind
  a spike. Cumulative counters are differenced into rates before drawing, with a
  counter reset read as an increment from zero rather than a negative spike that
  never happened. Long series are downsampled keeping their extremes, so an
  outlier is never smoothed away.

  **Logs.** The Logs tab reads from the store with the same query bar, window and
  freeze behaviour. Severity is queryable as text _or_ number, so "error and
  above" is `severity_number >= 17` rather than a fixed dropdown option. A
  structured body is stored as structure as well as text, so it never degrades to
  `[object Object]` — the text is what free-text search matches, since it is what
  the row displays.

  **Two browser bundles.** The embedded widget and the full-page viewer now build
  separately from one entry and one component library, differing only in which
  view registry is bundled. Embedded ships traces, logs, errors and resources —
  it is a guest in someone else's product page, and every kilobyte is one their
  users download. The exploratory tabs and the chart and graph code they pull in
  go to the full viewer. `GET /widget.js` serves the reduced bundle;
  `?mode=fullpage` serves the full one.

      embedded   472 KB (gzip 138 KB)
      full page  630 KB (gzip 188 KB)

  The embedded bundle is smaller than it was before any of this, despite gaining
  the query language, server-side querying, the time window, live-tail freeze,
  paging and the waterfall tree gutter.

  **Waterfall.** Connector lines in the gutter show which parent a span belongs
  to, which indentation alone stops conveying past two or three levels.

  **Paging.** Both list views fetch the next page as you scroll, and rows use
  `content-visibility` rather than a virtualised list — the browser skips what is
  offscreen while the rows stay real DOM, so find-in-page, text selection and
  screen readers keep working.

  **Also breaking.** The Traces-only time-range dropdown (`AUTOTEL`'s
  `traceTimeRangeFilterSignal`, the `range` URL parameter, and the
  `TraceTimeRangeFilter` type) is removed. It was superseded by the global time
  window, and leaving both meant the Traces tab carried two controls for the same
  thing. The shareable URL now carries `window` instead.

  **Derived views read the store.** Service Map, Flow, Security, Resources, GenAI
  and Errors folded over the live tail — the last hundred traces the process
  happened to receive — so they described a few minutes regardless of what the
  toolbar said, and lost everything on restart. They now fold over a store-backed
  working set for the chosen window.

  Errors get `POST /api/query/errors`, which re-runs the existing aggregator over
  stored traces rather than adding a second implementation, so the grouping and
  fingerprinting rules are the ones the live path already uses. The Errors tab can
  now answer "what was failing an hour ago", which it previously could not.

  If the server is unreachable the views fall back to the live tail rather than
  blanking — showing the traces already in the browser beats showing nothing.

  **Compare, Coverage and Copy as curl.** Compare
  (`POST /api/analysis/compare`) answers "what is different about the ones that
  broke" by borrowing `compareCohorts` from `autotel/analysis`, and carries the
  mark-and-compare loop: mark a moment, change something, compare after against
  before. `autotel` is a peer dependency, so the import is lazy and its absence is
  a 501 with an install hint rather than a server that will not start. Coverage
  (`GET /api/coverage`) joins `autotel map`'s record of every entry point against
  what the store has seen and lists what has emitted nothing, linked into the
  editor; a missing map is a 404 with instructions, not an empty report that would
  read as full coverage. Copy as curl rebuilds a request from an HTTP span,
  reading both the pre-1.0 and current semconv attribute names. Compare and
  Coverage are full-page only; the embedded widget stays lean.

  **Links, history and clocks.** Deep links carry the trace's own bounds plus a
  minute of air, so a link handed to a human opens on a window that still contains
  the trace, and each slowest span carries a link that selects that span. The
  widget pushes history for a change of tab, trace or span and replaces for a
  window, sort or query keystroke, so Back retraces and typing cannot bury the
  page you came from. Every clock routes through one formatter with a Local/UTC
  control persisted per viewer rather than in the URL — a shared link should open
  on the sender's window, not their timezone.

  **Loopback.** A loopback bind creates two listeners because localhost resolves
  to `::1` on macOS and `127.0.0.1` elsewhere; only the primary got the
  WebSocket, so a client reaching the sibling read telemetry over HTTP while its
  live tail never connected. Both listeners now share one WebSocket server, one
  client set and one broadcast, with the path check and origin guard inside the
  upgrade handler. `createDevtools()` also exposes `ready`, carrying the port
  actually bound — which with `port: 0` or a busy port is not the one requested.

  **Contract violations reach the viewer** (`autotel-schema`). A
  `TelemetryContract` is a TypeScript module in the service's own repo, so the app
  is the only thing that can validate against it and a viewer reading exported
  spans never can. The schema processor now stamps the validation result onto the
  span as attributes and devtools reads them, rather than devtools growing a
  dependency and a way to load someone else's contract. The stamp is opt-in: a
  conforming span stays unmarked so the presence of the attribute is what a reader
  filters on, the severity is the worst seen rather than the last, and the code
  list is capped at 20 while the count stays exact.

  **MCP pushdown** (`autotel-mcp`). The `devtools` backend now pushes queries down
  to the devtools store. `searchTraces` compiles a structured `TraceSearchQuery`
  into devtools query-language text and runs it server-side as SQL over the whole
  retained history, instead of fetching the hundred-trace live tail and filtering
  it in JavaScript. The compiler covers the full `QueryFilter` operator set —
  `in`/`not_in` as arrays, `between` as a pair of bounds, `exists`/`not_exists` as
  NULL tests, and the comparison and text operators directly. Metrics are served
  too, so the backend declares `metrics: 'available'` rather than `'unsupported'`.
  `autotel diagnose`, `autotel query` and the MCP tools now read the same local
  telemetry the viewer shows.

  Both remain compatible with an older devtools: each call falls back to the
  read-back API when the query endpoint is absent, and the probe is cached so a
  legacy server costs one failed request per process rather than one per query.
  The query path checks the response _shape_ rather than only its status — it
  returns results as already filtered, so a bare 200 from anything on that URL
  would otherwise present unfiltered traces as query matches.

  `autotel-devtools` gains a `./query` export (`parse`, `compileWhere`, the
  operator table) so query generators can verify what they emit against the real
  grammar rather than a copy of it.

  ## `autotel-webmcp` (new package)

  Add `autotel-webmcp`: OpenTelemetry instrumentation for WebMCP tools in the browser.

  The browser-side counterpart to `autotel-mcp-instrumentation`. `instrumentWebMCP()`
  wraps the browser's shared ModelContext so every imperative tool registration and
  agent invocation becomes a span, including calls made through retained aliases.

  Spans record what the agent actually received rather than what the handler
  returned — the browser serialises results, substitutes a message for empty ones,
  and silently discards unrecognised annotations. `webmcp.annotations.dropped` and
  `webmcp.result.envelope` surface two failures that are otherwise invisible at
  runtime. Payload content is privacy-safe by default (opt-in), while payload size
  and result-shape signals are always recorded. Two entry points: `autotel-webmcp`
  fills in autotel-web's `span()`, and `autotel-webmcp/core` is the same
  instrumentation with no telemetry dependency for when spans already have
  somewhere to go or the browser SDK should stay out of the bundle. Shared concepts use canonical
  `gen_ai.*` and `mcp.*` attributes alongside WebMCP-specific facts.

  ## `autotel-web`

  Stop the exporter tracing its own requests, and accept a bare origin in `initFull`.

  `FetchInstrumentation` and `XMLHttpRequestInstrumentation` were constructed with
  no `ignoreUrls`, so the OTLP exporter's own POST to the collector was traced.
  Each export produced a span, which was exported, which produced another span —
  a feedback loop that floods the collector and starves real spans out of the
  batch buffer. Both instrumentations now ignore the configured OTLP endpoint.

  `init()` appended `/v1/traces` to the configured `endpoint` but `initFull()`
  passed it straight to the exporter, so the same config value meant two
  different things and a bare origin silently 404'd in full mode. Both now share
  `normaliseOtlpEndpoint()`.

  ## `autotel`

  Awaitable return values are now typed by what they resolve to. `trace()`,
  `span()` and `instrument()` gained leading `PromiseLike` overloads, so a
  function returning an ORM query builder (drizzle, knex, Prisma, Sequelize)
  is typed as `Promise<T>` rather than as the builder itself. `instrument({
functions })` returns `InstrumentedFunctions<T>`, which maps each awaitable
  member to `Promise<Awaited<...>>` while leaving synchronous members alone.

  At runtime the same distinction is now honoured: `promiseFromThenable()`
  replaces the `instanceof Promise` checks. A lazy thenable was previously read
  as a synchronous value, which ended the span before the work ran and left its
  real children orphaned outside a short parent span. Promises from another
  realm failed the same check.

  ## `autotel-drizzle`

  `spanNaming` chooses how query spans are named. The default, `'drizzle'`,
  keeps the `drizzle.select` names existing dashboards are built on;
  `'semconv'` follows OpenTelemetry's database convention,
  `{db.operation.name} {target}` — `SELECT comments` — which groups by table
  for free in any OTel-native UI.

  ## `autotel-posthog`

  `FeatureFlagOptions`, `PersonProperties` and `groupIdentify()` now describe
  their property bags as `Record<string, unknown>` instead of
  `Record<string, any>`. Reading a nested value off one of these now needs a
  narrowing step it always should have had.

  ## Experiments, buckets, and the trace you cannot afford to lose

  **`experiment({ name, variant, expect })`** stamps `experiment.name`,
  `experiment.variant` and `experiment.expectation` on the active span, and writes
  the first two to baggage so child spans and downstream services carry the same
  answer. An experiment covers a request, not one function in it. An
  experiment needs a guess and a way to check it; instrumentation was already the
  check, and nothing recorded the guess. The two cohorts you want to compare are
  now selectable from the telemetry rather than reconstructed by hand from deploy
  timestamps, and the expectation travels with them, so a reader a month later
  sees the claim next to the result. Ambient, so it reaches the span from a helper
  several frames inside a traced body, and it no-ops when nothing is being traced.

  **`bucket(value, boundaries)`** from `autotel/analysis` turns a raw duration or
  byte count into a low-cardinality label. `compareCohorts` skips fields whose
  values never repeat, which is what a raw number does, so the docs already told
  you to bucket at instrumentation time and shipped nothing to do it. A non-finite
  value and an empty boundary list both give `'unknown'`: filing a NaN duration
  under the slowest bucket would invent a cohort that never happened. An unordered
  boundary list is sorted rather than producing overlapping labels.

  **`forceKeep()`** keeps a trace whatever the sampler decides, for a payment, an
  audit-relevant action, or a request you are debugging right now.

  **Debug capture through baggage.** A request carrying `autotel.debug` keeps its
  trace whatever the sampler decides, and because baggage is a wire format it
  follows that request into every service behind the first one. Set it at a
  gateway, from a feature flag, or with `curl -H 'baggage: autotel.debug=1'`.
  Nothing is deployed to turn it on, which is the difference between this and
  `forceKeep()`. `AUTOTEL_DEBUG_BAGGAGE_KEY` is exported for callers who would
  rather not spell the key.

  **Fixed:** `forceKeepAuditEvent()` in `autotel-audit` did not survive tail
  sampling. It set the tail-keep attributes from inside the traced body, and the
  tracing wrapper writes the sampler's verdict once the body has returned, so a
  sampler that decided to drop overwrote the override and the audit event was
  discarded. `forceKeep()` marks the span as claimed and the wrapper now leaves a
  claimed span alone; `forceKeepAuditEvent()` delegates to it.

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0

## 0.0.54

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0

## 0.0.53

### Patch Changes

- Updated dependencies [4c859aa]
  - autotel@7.0.1

## 0.0.52

### Patch Changes

- ebcd606: Trace each query once, and record what the database did with it.

  **One span per query.** drizzle layers a database object over a session and both
  expose an entry point for the same round trip, so every query was traced twice:
  once properly, and once as a blank `drizzle.query` span carrying no SQL and no
  operation. One `db.execute()` produced 2 spans and a transaction with a single
  statement produced 4. The lower layer now claims the query.

  **Query plans.** `explain: 'plan' | 'analyze'` puts the postgres planner's answer
  on the span, so a trace shows what the database did and not only what it was
  asked for. Add an index and `db.statement` is unchanged, byte for byte, with the
  same `db.statement.hash`; the duration moves and nothing says why. The same query
  either side of a `CREATE INDEX`:

  |                         | before             | after                  |
  | ----------------------- | ------------------ | ---------------------- |
  | `db.statement.hash`     | `372269a8881e921a` | `372269a8881e921a`     |
  | `db.plan.hash`          | `0b50591ce9f68f51` | `eb8765b8d1c4af5a`     |
  | `db.plan.node`          | `Seq Scan`         | `Bitmap Heap Scan`     |
  | `db.plan.indexes`       |                    | `idx_comments_post_id` |
  | `db.plan.rows_examined` | `200199`           | `1001`                 |
  | `db.plan.blocks`        | `1861`             | `1005`                 |

  An unchanged statement hash beside a changed plan hash is a planner decision.
  Off by default: both modes add a round trip, and `'analyze'` executes the
  statement again to measure it, so it runs on read-only statements only and a
  traced insert never runs twice.

  **Transaction spans.** `drizzle.transaction` wraps the whole callback, so it
  measures how long the transaction held its connection and its locks, including
  the time your code spent between statements. Turn it off with
  `traceTransactions: false`.

  **Table names.** `db.collection.name` carries the table, read from the SQL so raw
  `db.execute` groups alongside query-builder calls.

  **Current attribute names.** `semconv` selects `'legacy'`, `'stable'`, or
  `'dup'`, and follows `OTEL_SEMCONV_STABILITY_OPT_IN` when unset. The default
  stays legacy, so existing dashboards keep working.

  **Tracer injection.** `tracerProvider` sends this client's spans to a provider
  of your own rather than the globally registered one.

  **mysql and sqlite.** mysql spans reported no table, because the pattern only
  understood double-quoted identifiers and mysql quotes with backticks.
  better-sqlite3 and bun-sqlite traced one query as two spans, because their
  prepared query answers `all()` by calling `this.values()` on itself. Verified
  across node-postgres, postgres.js, pglite, mysql2, better-sqlite3, and libsql,
  each driven through the query builder, the relational API, and raw
  `db.execute`.

## 0.0.51

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0

## 0.0.50

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0

## 0.0.49

### Patch Changes

- Updated dependencies [b37813b]
  - autotel@6.4.1

## 0.0.48

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0

## 0.0.47

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0

## 0.0.46

### Patch Changes

- Updated dependencies [7bad202]
  - autotel@6.2.1

## 0.0.45

### Patch Changes

- 0f518c6: Refresh dependencies to their latest minor and patch releases, most notably the
  OpenTelemetry SDK (`0.220.x` → `0.221.x`, `2.9.x` → `2.10.x`).

  Majors are deliberately held back for a separate change, including TypeScript 7,
  pnpm 11, chalk 6, jsdom 30 and the ESLint toolchain.

- 0f518c6: Stop publishing source maps. Every package is roughly half the size it was.

  Published output across all packages drops from 18.7 MiB to 7.9 MiB. Installing
  `autotel` downloads 500 KiB gzipped instead of 1,130 KiB. Nothing about the
  shipped JavaScript or type declarations changed.

  Source maps were 55–65% of every package, because each source byte was emitted
  four times: once as ESM, once as CJS, and again inside each format's map, which
  embedded `sourcesContent`. They never reached a consumer's application bundle —
  bundlers read maps and discard them — so the cost was pure install weight in
  exchange for TypeScript stack traces under `node --enable-source-maps`.

  Best-in-class TypeScript libraries do not make that trade. Of fourteen surveyed,
  twelve publish no maps at all (zod, hono, pino, fastify, vitest, vite, rollup,
  undici, commander, tsdown, react, astro), and not one publishes `.d.ts.map`.
  The OpenTelemetry packages do ship maps at around 50% of their size, which is
  the convention this repo had been following.

  The `.d.ts.map` declaration maps were broken regardless: `sourcesContent: false`
  with sources pointing at `../src/*.ts`, which `files` never published, so they
  resolved to nothing on a consumer's machine.

  Maps are still generated for local development. `tsconfig.json` keeps
  `sourceMap` and `declarationMap` on; only `tsconfig.build.json` disables them,
  so debugging the workspace is unchanged.

  This also fixes the bundle-size gate, which had been amplifying every ordinary
  change by 4×. The three packages that were failing it (`autotel-backends` +43.9%,
  `autotel-mcp` +14.4%, `autotel-schema` +12.0%) were not bloated — that growth was
  legitimate new backend code, quadrupled by the build. The baseline is
  regenerated.

- Updated dependencies [0f518c6]
- Updated dependencies [0f518c6]
- Updated dependencies [0f518c6]
  - autotel@6.2.0

## 0.0.44

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0

## 0.0.43

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0

## 0.0.42

### Patch Changes

- Updated dependencies [9030f83]
  - autotel@5.0.0

## 0.0.41

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0

## 0.0.40

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5

## 0.0.39

### Patch Changes

- Updated dependencies [4b7ad78]
  - autotel@4.2.4

## 0.0.38

### Patch Changes

- Updated dependencies [830b6a4]
  - autotel@4.2.3

## 0.0.37

### Patch Changes

- Updated dependencies [0b1e332]
  - autotel@4.2.2

## 0.0.36

### Patch Changes

- Updated dependencies [38ae023]
  - autotel@4.2.1

## 0.0.35

### Patch Changes

- ec47ec8: Google Secure AI Agents observability plus MCP protocol-boundary security observability — additive defense-in-depth across planning, tool use, MCP traffic, triage, and UI surfaces.

  **autotel-mcp-instrumentation**
  - Annotation hints captured as `mcp.tool.*` span attributes (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`, `untrustedContentHint`) to surface malicious-manifest vectors and tool trust profiles.
  - Payload-size signals (`mcp.tool.arguments.size` / `mcp.tool.result.size`) for token-exhaustion and contaminated-output detection without logging content.
  - Output character budgets (`outputCharBudget` + `MCP_CHAR_BUDGETS`) that emit `mcp.security.budget_exceeded` signals and can bridge to unified `security.*` events.
  - Pluggable injection classifier (`securityClassifier`) scanning arguments and results on both client and server, recording `mcp.security.injection.*` signals and bridging suspicious verdicts to `security.*` events without breaking traced calls.
  - `heuristicInjectionClassifier()` as a dependency-free first-pass detector.
  - `spotlight()` to delimit/base64 untrusted content across Node and edge runtimes.
  - `validateToolBudget()` for WebMCP-style text-surface limits.
  - Guard bridge via `guard` config so MCP tool calls count against an `autotel-genai` guard.
  - `applyManifestAssessment()` bridges suspicious manifest verdicts to unified `security.*` events when `bridgeSecurityEvents` is enabled.
  - New `mcp.security.events` counter and `autotel-mcp-instrumentation/security` subpath export.

  **autotel-cli**
  - Add `autotel security mcp` to aggregate MCP security signals: injection verdicts, output-budget breaches, and untrusted-content tool calls.

  **autotel-genai/agent**
  - `AgentPlanClassifier` + `runAgentPlanClassifier()` / `recordPlanRiskAssessment()` with `agent.plan.risk.*` attrs and optional `llm.plan.risk.elevated` security event.
  - `heuristicPlanRiskClassifier()` as a dependency-free first-pass plan-risk tripwire.
  - Export `agentContextFromSpan()` from the agent subpath.

  **autotel-audit**
  - Passive action-chain processor emits `llm.action_chain.suspicious` and stamps unified `security.*` attributes on the destructive span.
  - `llm.manifest.suspicious` and `llm.plan.risk.elevated` added to the suggested security event catalogue.

  **autotel-cloudflare/agents**
  - `tool:approval` events use `recordHumanApproval()` (optional `autotel-genai` peer dependency).

  **autotel-devtools**
  - Agent timeline surfaces consent, policy, injection, guard, security-event, and plan-step badges from the new agent security attributes.

  **autotel-schema**
  - Agent security contract snapshot extended with `agent.plan.risk.*` attributes.

  **autotel**
  - Core `security-schema` remains the shared sink for unified `security.*` events consumed by the agent and MCP observability layers.

  **Packaging**
  - Drop the duplicated `src/` directory from published tarballs across all packages. The shipped `.js.map` sourcemaps already embed original source via `sourcesContent`, so source-level debugging is unchanged while install footprint shrinks ~20–30%.

- Updated dependencies [ec47ec8]
  - autotel@4.2.0

## 0.0.34

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0

## 0.0.33

### Patch Changes

- b77f040: feat(genai): inline guard and streaming telemetry, surfaced in the devtools GenAI tab

  **autotel-genai** gains two subpath exports and two `events` additions:
  - `./guard`: `createGenAiBudget`, `createGenAiGuard`, `parseGuardRules`, and rule factories for cost, token, tool-call, step, and duration ceilings, plus spin-loop, error-loop, and context-window budgets. A stop rule aborts an `AbortSignal` and throws `GEN_AI_GUARD_STOP`. It records `gen_ai.guard.*` events and `gen_ai.session.*` accumulators.
  - `./streaming`: `createStreamTimer`, `computeStreamTiming`, and `recordStreamTiming` for time-to-first-chunk, output throughput, and the inter-chunk gap distribution. Records `gen_ai.response.time_to_first_chunk` plus the `time_to_finish`, `output_tokens_per_second`, and `time_per_output_chunk` extensions.
  - `setGenAiContent` gates input and output capture and base64-encodes binary parts in place of corrupting them through `JSON.stringify`. New `recordModelWarnings` records the `gen_ai.client.warnings` event.

  **autotel-devtools** reads all of it in the GenAI tab:
  - Reads `gen_ai.usage.cost.usd` and shows it in place of the price-table estimate (cost `source: 'reported'`), and counts it in run totals.
  - Reads the streaming attributes and shows a throughput chip with time-to-first-chunk and tokens/sec.
  - Reads `gen_ai.guard.stopped`, the `gen_ai.guard.stop` and `gen_ai.guard.warning` events, and the `gen_ai.session.*` totals. A chip names the rule that fired.
  - Reads the `gen_ai.client.warnings` event and shows a chip with the count. Exports `GenAiStreaming`, `GenAiGuard`, `GenAiSession`, and `GenAiWarning`.

  **fix(skills)**: packages that ship a `skills/` directory now list `skills` in `package.json#files`, so the skill reaches npm and agents discover it from `node_modules`. This covers autotel-genai and twelve other packages: autotel-adapters, autotel-aws, autotel-backends, autotel-cli, autotel-drizzle, autotel-mongoose, autotel-playwright, autotel-plugins, autotel-sentry, autotel-terminal, autotel-vitest, and autotel-web. The `create-autotel-*` contributor skills now point at tsdown instead of tsup and drop the deleted `skills/index.json` step.

## 0.0.32

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0

## 0.0.31

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0

## 0.0.30

### Patch Changes

- Updated dependencies [47a69ac]
  - autotel@3.6.0

## 0.0.29

### Patch Changes

- Updated dependencies [1c43d26]
- Updated dependencies [3ab5dc3]
  - autotel@3.5.0

## 0.0.26

### Patch Changes

- Updated dependencies [bb9a1b7]
  - autotel@3.4.2

## 0.0.25

### Patch Changes

- Updated dependencies [ea2cb4a]
  - autotel@3.4.1

## 0.0.24

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0

## 0.0.23

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel@3.3.1

## 0.0.22

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0

## 0.0.21

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0

## 0.0.20

### Patch Changes

- Updated dependencies [3966db0]
  - autotel@3.1.1

## 0.0.19

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0

## 0.0.18

### Patch Changes

- Updated dependencies [ee60622]
  - autotel@3.0.7

## 0.0.17

### Patch Changes

- 8d5d84d: Clarify edge vs Node entry points and tighten Cloudflare logger packaging.
  - **`autotel-cloudflare`**: Move `autotel-edge` to a required peer dependency (devDependency for this package’s tests) so Workers apps declare the edge foundation explicitly. Import execution-logger helpers from `autotel-edge/logger` instead of the root export. Document a logs-only quickstart via `autotel-cloudflare/logger`, a `nodejs_compat` compatibility matrix per subpath, and cross-links to related packages.
  - **`autotel-edge`**: Re-export `TraceContext` from `autotel-edge/logger` for execution-logger consumers. Add See also links in the README.
  - **`autotel-drizzle`**: Document Drizzle `>= 0.45.2` peer requirement, Node-only scope, and D1-on-Workers guidance via `autotel-cloudflare/bindings`. Add See also links.
  - **`autotel`**: Add an entry-point map (Node vs Cloudflare vs edge) and See also links in the README.

- Updated dependencies [8d5d84d]
  - autotel@3.0.6

## 0.0.16

### Patch Changes

- 1a8bedd: Updated dependencies
- Updated dependencies [1a8bedd]
  - autotel@3.0.5

## 0.0.15

### Patch Changes

- Updated dependencies [3a21282]
  - autotel@3.0.4

## 0.0.14

### Patch Changes

- 5e146a7: Streamline package surface and align skills with the [Agent Skills specification](https://agentskills.io/specification).
  - Drop `@tanstack/intent` from runtime and dev dependencies, plus the auto-generated `bin/intent.js` shims. Skills still ship under each package's `skills/` directory and are discovered by spec-compliant agents (Claude Code, Cursor, Cline, etc.) via filesystem scan — no consumer-side CLI required.
  - Remove the `autotel/workers` and `autotel/cloudflare` entry points from `autotel`. Cloudflare Workers users should import directly from `autotel-cloudflare` (and its `/logger`, `/sampling`, `/events` subpaths). `autotel` no longer peer-depends on `autotel-cloudflare` or `autotel-edge`.
  - Strip non-spec frontmatter (`type`, `library`, `library_version`, `sources`, `requires`) from all `SKILL.md` files; keep only spec-defined fields (`name`, `description`, optional `license`).
  - Move user-facing skills (`migrate-to-autotel`, `tune-sampling`, `debug-missing-spans`, `build-audit-trails`) into `packages/autotel/skills/` so consumers receive them automatically via npm. Contributor-only skills (`create-autotel-adapter`, `create-autotel-instrumentation`, `create-autotel-exporter`) remain under the repo-root `skills/` directory.
  - Realign `autotel`'s peer dependency ranges to match published versions on npm.
  - Release workflow now refreshes `pnpm-lock.yaml` after `changeset version` so the next Version Packages PR ships with a consistent lockfile.

- Updated dependencies [5e146a7]
  - autotel@3.0.3

## 0.0.13

### Patch Changes

- 5999cb9: Add audit logging capabilities and enhance documentation:
  - **New `autotel-audit` package**: Structured audit logging with compliance-ready features
    - `withAudit()` for wrapping operations with audit metadata and automatic outcome tagging
    - `forceKeepAuditEvent()` to bypass tail-drop sampling for critical audit trails
    - `setAuditAttributes()` for normalized `audit.*` span attributes
    - Type-safe metadata schemas and backend integration support
  - **Documentation enhancements**:
    - Comprehensive integration guide for audit logging
    - Framework-specific setup examples (Express, Fastify, NestJS, Next.js, TanStack)
    - API reference with compliance and sampling strategies
    - Updated documentation site navigation
  - **Runtime helpers and edge improvements**: Enhanced execution logging and request handling across edge runtimes and frameworks

- Updated dependencies [5999cb9]
  - autotel@3.0.2

## 0.0.12

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel@3.0.1

## 0.0.11

### Patch Changes

- c1b5f60: - `autotel-drizzle`: add `db.statement.hash` span attribute so SQL queries can be grouped even when statement text capture is disabled.
  - `autotel-mcp`: improve Jaeger parent span mapping via `references[].refType === "CHILD_OF"`, clamp root-cause percent-of-trace to a sane range, and include backend signal capabilities in `backend_health`.

## 0.0.10

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0

## 0.0.9

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel@2.26.3

## 0.0.8

### Patch Changes

- 1fa99a0: Fix duplicate `drizzle.*` spans. `instrumentDrizzleClient` no longer instruments `db.$client` — drizzle's session internally dispatches to that same client from within its already-traced prepared query `execute`, which caused every query to emit nested duplicate spans with identical `db.statement`. Session-level instrumentation is now the single source of truth. Consumers who need to trace a standalone client without a drizzle wrapper can still call `instrumentDrizzle(client)` directly.

## 0.0.7

### Patch Changes

- Updated dependencies [abe7674]
  - autotel@2.26.2

## 0.0.6

### Patch Changes

- Updated dependencies [dc471ef]
  - autotel@2.26.1

## 0.0.5

### Patch Changes

- 8003fad: feat: migrate autotel-devtools into monorepo and upgrade to TypeScript 6.0
  - migrate `autotel-devtools` (standalone OTLP receiver + Preact web UI) into the monorepo with tsup server build and Vite IIFE widget build
  - add `devtools` support to `autotel.init()` for local `autotel-devtools` usage, including optional embedded startup and shutdown cleanup
  - improve `autotel-web` browser span export behavior by avoiding exporter recursion, feature-detecting `sendBeacon`, and reading HTTP methods from `Request` objects
  - narrow the `autotel-edge` factory marker fix to source code so downstream bundlers do not misoptimize required initializers
  - upgrade all packages to TypeScript 6.0: add `tsconfig.build.json` with `ignoreDeprecations: "6.0"` for tsup DTS generation, add explicit `"types": ["node"]` where missing, set `rootDir` where needed
  - fix Astro docs content collection config for Starlight loader API change
  - fix Playwright version mismatch between autotel-playwright and example-playwright-e2e
  - add `@tanstack/intent` to autotel runtime dependencies (required by published bin)

- Updated dependencies [8003fad]
  - autotel@2.26.0

## 0.0.4

### Patch Changes

- Updated dependencies [f4ac1c3]
  - autotel@2.25.5

## 0.0.3

### Patch Changes

- Updated dependencies [32e088f]
  - autotel@2.25.4

## 0.0.2

### Patch Changes

- Updated dependencies [3a5b723]
  - autotel@2.25.3

## 0.1.0

Initial version
