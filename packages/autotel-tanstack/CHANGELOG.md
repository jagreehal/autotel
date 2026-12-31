# autotel-tanstack

## 4.0.15

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0
  - autotel-adapters@3.2.7

## 4.0.14

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0
  - autotel-edge@7.2.3
  - autotel-adapters@3.2.6

## 4.0.13

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0
  - autotel-adapters@3.2.5

## 4.0.12

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0
  - autotel-adapters@3.2.4

## 4.0.11

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0
  - autotel-adapters@3.2.3

## 4.0.10

### Patch Changes

- Updated dependencies [681412f]
  - autotel@9.11.1
  - autotel-edge@7.2.2
  - autotel-adapters@3.2.2

## 4.0.9

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel-edge@7.2.1
  - autotel@9.11.0
  - autotel-adapters@3.2.1

## 4.0.8

### Patch Changes

- Updated dependencies [bad7bcd]
  - autotel-adapters@3.2.0

## 4.0.7

### Patch Changes

- 5ef7958: When `isError` accepts a thrown value, `trace` keeps a span status your code set. An explicit `ERROR` counts the call as failed in metrics, `operation.success` and tail sampling. autotel-tanstack leaves the request span `UNSET` when the client disconnects.
- Updated dependencies [5ef7958]
  - autotel@9.10.1
  - autotel-adapters@3.1.23

## 4.0.6

### Patch Changes

- Updated dependencies [7fce0e6]
  - autotel-adapters@3.1.22

## 4.0.5

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0
  - autotel-edge@7.2.0
  - autotel-adapters@3.1.21

## 4.0.4

### Patch Changes

- 1042138: autotel-tanstack: request spans have kind `SERVER`. When the client closes the connection before the response finishes, the span gets `tanstack.request.aborted: true` and records no error.

  autotel-mcp: `discover_trace_fields` and `discover_log_fields` match plain search text anywhere in a field name, so `flags` finds `flags.cache`. `*` and `?` still match the whole name.

## 4.0.3

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0
  - autotel-adapters@3.1.20

## 4.0.2

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2
  - autotel-adapters@3.1.19

## 4.0.1

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1
  - autotel-edge@7.1.1
  - autotel-adapters@3.1.18

## 4.0.0

### Major Changes

- 609819e: Span outcomes for Effect and TanStack Start, MCP Tasks and Skills, wider redaction, and sturdier export.

  **autotel**

  - Query parameter values export as `REDACTED` in every environment, with names kept. `attributeRedactor: false` or `AUTOTEL_REDACT_PII=off` exports them as sent.
  - The `default` and `strict` presets redact any key ending in password, secret, token, api key, credential(s) or authorization (`accessToken`, `client_secret`) and keep counters such as `totalTokens`.
  - New built-ins `apiKeys`, `privateKey` and `urlPassword` mask vendor tokens to their prefix (`ghp_***`, `sk-ant-***`, `AKIA***`), PEM private keys and URL passwords under any key. They run in `default`, `strict` and any config that leaves `builtins` on.
  - `creditCard` leaves UUIDs intact.
  - Spans from `trace`, `span`, `trace.run` and `getTracer()` start at sub-millisecond precision, so spans that begin within one millisecond appear in order on a waterfall. Start times stay within a millisecond of `Date.now()`.
  - `debug: 'pretty'` output prints control characters as escapes.

  **autotel-web** (breaking)

  - `createSessionRatioSampler` now lives in `autotel-web/full`, which keeps the lean entry free of `@opentelemetry/*`. Import it with `import { createSessionRatioSampler } from 'autotel-web/full'`.
  - The exporter retries a timeout, `429`, `502`, `503` and `504`, waits as long as `Retry-After` asks up to 10 minutes, and drops a batch asked to wait longer. With `debug` on it logs records a collector rejects in `partialSuccess`.

  **autotel-edge**

  - `OTLPExporter` retries a network error, `408`, `429`, `502`, `503` and `504` up to three attempts, honouring `Retry-After` up to 5 seconds. A `2xx` whose `partialSuccess` rejects spans fails the export with the count.

  **autotel-effect**

  - `layer({ spans })` classifies span exits. `anticipatedErrorIdentifiers` and `isAnticipatedError` end expected failures OK with no exception event, as `ErrorReporter.ignore` failures do. A server span that answered 5xx is an error, and an `HttpClient` 4xx is an error without an exception event, both with `error.type`.
  - A `Data.TaggedError` carrying `why`, `fix`, `link`, `code` or `status` puts them on the span as `error.*`.
  - `spans.dropSpanSubtrees` leaves a span and everything under it unrecorded. `effectSpanFilter` for `init({ spanFilter })` drops single spans and keeps their children attached to the nearest kept span. Spans below `MinimumTraceLevel` stay unrecorded.
  - `webHandler(handler, { flush })` takes the flush to run after the response.

  **autotel-tanstack** (breaking)

  - Request spans record `http.response.status_code`. A 5xx sets the span to error and a 4xx leaves it unset.
  - `captureArgs` defaults to `false`. Pass `captureArgs: true` where you want input recorded.
  - `captureResults` records the function's return value, and `url.query` drops the leading `?`.
  - Server function spans take their name from `serverFnMeta` on TanStack Start 1.169 and later.
  - `debugHeadersMiddleware()` fits `createMiddleware().server()`, and the metrics and error-reporting handlers run under Solid Start.
  - `reportError` and `withErrorReporting` accept a typed `context`. The `sampling` option is deprecated: set sampling with `init({ sampling })`.

  **autotel-terminal**

  - Span names, attributes and log bodies print control characters as escapes, including events sent through `getTerminalLogStream().emit()`.

  **autotel-mcp-instrumentation**

  - Tasks: a tool call that runs as a task carries `mcp.task.augmented`, `mcp.task.id` and `mcp.task.status` and stays UNSET, with `mcp.task.augmented` on its duration metric. `tasks/get`, `tasks/update` and `tasks/cancel` (plus 2025-11-25's `tasks/result` and `tasks/list`) carry the task id and status. A `tasks/get` that reports a failed task or a tool error is an error span.
  - Skills over MCP: `skills/list` and `skills/get` are traced, named after the skill served, with `mcp.skill.name` on the metric.
  - A call retried with the user's answers records `mcp.elicitation.action`. A paused call sets status UNSET.

  **autotel-mcp**

  - `mcp_sessions` shows how agents use an MCP server you instrument. It rebuilds sessions from tool-call spans with each call's intent, gives each session an outcome (`completed`, `recovered`, `failed`, `paused` or `missing_tool`), groups sessions that took the same path through the tools with their completion rate, and lists where failed sessions stopped and which tools agents asked for.
  - Publishes the `autotel-mcp`, `analyze-traces` and `debug-missing-spans` skills over MCP (`io.modelcontextprotocol/skills`), served through `skills/list`, `skills/get` and `skill://` resources.

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0
  - autotel-edge@7.1.0
  - autotel-adapters@3.1.17

## 3.0.11

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1
  - autotel-adapters@3.1.16

## 3.0.10

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0
  - autotel-adapters@3.1.15

## 3.0.9

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0
  - autotel-adapters@3.1.14

## 3.0.8

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2
  - autotel-adapters@3.1.13

## 3.0.7

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1
  - autotel-adapters@3.1.12

## 3.0.6

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0
  - autotel-adapters@3.1.11

## 3.0.5

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0
  - autotel-adapters@3.1.10

## 3.0.4

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0
  - autotel-adapters@3.1.9

## 3.0.3

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0
  - autotel-adapters@3.1.8

## 3.0.2

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0
  - autotel-adapters@3.1.7

## 3.0.1

### Patch Changes

- Updated dependencies [2f6178b]
  - autotel-edge@7.0.1
  - autotel-adapters@3.1.6

## 3.0.0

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

### Minor Changes

- 3c872f2: Span and route names that group in every backend.

  - **autotel**: `setHttpServerRoute(route, { keepExisting: true })` keeps a route already recorded, and `captureHttpServerRoute()` in `autotel/testing` tests the handoff. `httpClientUrlTemplate` names outbound `http` and `fetch` spans `{method} {url.template}`. `spanEnrichers` receive `onEnding`. A hand-built `ExpressInstrumentation` gets the default `ignoreLayersType`. The `default` and `strict` redactor presets cover bank details and date of birth.
  - **autotel-adapters**: a fuller route already on the server span, such as Express instrumentation's template across nested routers, stays.
  - **autotel-backends**: `otlpRelay` forwards the browser's `user-agent`.
  - **autotel-datadog**: `datadogNames()` from `autotel-datadog/names` sets Datadog's `resource.name` on outbound HTTP and MCP spans and `operation.name` on internal spans.
  - **autotel-devtools**: the logo and favicon are 🔭.
  - **autotel-mongoose**: `instrumentHooks: true` traces every hook except `init`, which fires once per hydrated document. Pass `{ exclude: [] }` to trace it.
  - **autotel-tanstack**: server functions are named `METHOD /_serverFn` with the function id as an attribute. With `router: getRouter()`, requests take their matched route, `basepath` and `rewrite` included, and request spans run under the HTTP server span.
  - **autotel-web**: full-mode fetch and XHR spans with an id in the path are named `METHOD /clients/:id` with `url.template`, lean-mode spans `browser /clients/:id`, and `urlIdPatterns` adds id formats. `captureException()` records an `exception` span, failed chunk loads group as `chunk_load_error`, lean-mode spans carry the response status, and web-vital targets stay under 100 characters.

### Patch Changes

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0
  - autotel-adapters@3.1.5
  - autotel-edge@7.0.0

## 2.0.17

### Patch Changes

- Updated dependencies [c4cfb30]
  - autotel-adapters@3.1.4

## 2.0.16

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1
  - autotel-adapters@3.1.3

## 2.0.15

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0
  - autotel-adapters@3.1.2

## 2.0.14

### Patch Changes

- Updated dependencies [d753d18]
  - autotel@8.7.0
  - autotel-adapters@3.1.1

## 2.0.13

### Patch Changes

- Updated dependencies [a42d45f]
  - autotel@8.6.2
  - autotel-edge@6.1.4
  - autotel-adapters@3.1.0

## 2.0.12

### Patch Changes

- Updated dependencies [e27fe95]
  - autotel@8.6.1
  - autotel-adapters@3.0.2

## 2.0.11

### Patch Changes

- Updated dependencies [d62deb1]
  - autotel@8.6.0
  - autotel-adapters@3.0.1

## 2.0.10

### Patch Changes

- Updated dependencies [3e5fb70]
  - autotel@8.5.0
  - autotel-adapters@3.0.0

## 2.0.9

### Patch Changes

- 615995a: **autotel**

  - `ignoreRoutes` judges the path as well when the resolved route is a catch-all (`[...slug]`, `[[...slug]]`, `*`, `:name+`), so a Hono app served from a Next.js catch-all can ignore `/api/health`.
  - `ignoreRoutes` judges a raw path only as sent. A path with dot segments, `//`, a backslash, a control character or an encoded separator keeps its span.
  - MongoDB query redaction replaces a call such as `ObjectId("…")` or `ISODate("…")` whole.
  - `import('autotel')` works under `node -e` and the REPL, and in a bundle esbuild converts to CommonJS.

  **autotel-cli**

  - `autotel map` reports Hono routes registered without a leading slash (`path: ''`, `'items'`, `` `${BASE}/x` ``) at the path Hono serves them on.

  **autotel-effect**

  - Removed `withAutotel()`. From effect 4.0.5, the new minimum, an `Effect.runPromise` inside an autotel span joins that span's trace. Replace `Effect.runPromise(withAutotel(program))` with `Effect.runPromise(program)`.

  **autotel-posthog**

  - `autotelBeforeSend()` uses PostHog's own `CaptureResult` type and stays assignable to `before_send` on posthog-js 1.438.12.

  **All packages**

  - Peer and dependency ranges move to the latest releases of TanStack Start, Next.js, h3, the AWS SDK, PostHog, Playwright, Vitest and the AI SDK.

- Updated dependencies [615995a]
  - autotel@8.4.1
  - autotel-adapters@2.1.1

## 2.0.8

### Patch Changes

- Updated dependencies [4157f58]
  - autotel@8.4.0
  - autotel-adapters@2.1.0

## 2.0.7

### Patch Changes

- Updated dependencies [dfea242]
  - autotel@8.3.0
  - autotel-edge@6.1.3
  - autotel-adapters@2.0.30

## 2.0.6

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2
  - autotel-adapters@2.0.29
  - autotel-edge@6.1.2

## 2.0.5

### Patch Changes

- Updated dependencies [c45d662]
  - autotel-edge@6.1.1
  - autotel@8.2.1
  - autotel-adapters@2.0.28

## 2.0.4

### Patch Changes

- Updated dependencies [77093ad]
  - autotel@8.2.0
  - autotel-adapters@2.0.27

## 2.0.3

### Patch Changes

- Updated dependencies [86124a8]
- Updated dependencies [47f8bd7]
  - autotel@8.1.0
  - autotel-adapters@2.0.26

## 2.0.2

### Patch Changes

- Updated dependencies [db02467]
  - autotel@8.0.0
  - autotel-adapters@2.0.25

## 2.0.1

### Patch Changes

- Updated dependencies [0472a97]
- Updated dependencies [69c2b8e]
  - autotel@7.10.1
  - autotel-edge@6.1.0
  - autotel-adapters@2.0.24

## 2.0.0

### Major Changes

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

### Patch Changes

- Updated dependencies [32cf958]
- Updated dependencies [4b9125f]
  - autotel@7.10.0
  - autotel-edge@6.0.0
  - autotel-adapters@2.0.23

## 1.14.6

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0
  - autotel-adapters@2.0.22

## 1.14.5

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0
  - autotel-adapters@2.0.21

## 1.14.4

### Patch Changes

- Updated dependencies [a72aaef]
  - autotel@7.7.1
  - autotel-adapters@2.0.20

## 1.14.3

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0
  - autotel-adapters@2.0.19

## 1.14.2

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2
  - autotel-edge@5.1.1
  - autotel-adapters@2.0.18

## 1.14.1

### Patch Changes

- Updated dependencies [cb05004]
  - autotel@7.6.1
  - autotel-adapters@2.0.17

## 1.14.0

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
  - autotel-edge@5.1.0
  - autotel-adapters@2.0.16

## 1.13.59

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0
  - autotel-adapters@2.0.15

## 1.13.58

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0
  - autotel-adapters@2.0.14

## 1.13.57

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0
  - autotel-adapters@2.0.13

## 1.13.56

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0
  - autotel-adapters@2.0.12

## 1.13.55

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0
  - autotel-adapters@2.0.11

## 1.13.54

### Patch Changes

- Updated dependencies [4c859aa]
  - autotel@7.0.1
  - autotel-adapters@2.0.10

## 1.13.53

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0
  - autotel-edge@5.0.0
  - autotel-adapters@2.0.9

## 1.13.52

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0
  - autotel-adapters@2.0.8

## 1.13.51

### Patch Changes

- Updated dependencies [b37813b]
  - autotel@6.4.1
  - autotel-adapters@2.0.7

## 1.13.50

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0
  - autotel-adapters@2.0.6

## 1.13.49

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0
  - autotel-adapters@2.0.5

## 1.13.48

### Patch Changes

- Updated dependencies [7bad202]
  - autotel@6.2.1
  - autotel-adapters@2.0.4

## 1.13.47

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
  - autotel-adapters@2.0.3
  - autotel-edge@4.0.2

## 1.13.46

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0
  - autotel-adapters@2.0.2

## 1.13.45

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- 756345d: Add the server implementations of `getTraceParent`, `getTraceState`, `getCurrentTraceId` and `getCurrentSpanId`. The browser build exported all four, the server build exported none of them, so importing any of the four from `autotel-tanstack/context` crashed on the server. A new test compares the export keys of both builds, so the next mismatch fails in CI instead of at runtime.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0
  - autotel-adapters@2.0.1
  - autotel-edge@4.0.1

## 1.13.44

### Patch Changes

- 9030f83: Correctness fixes, strict-TS type repairs across the public API, and a
  dependency refresh. Test files are now type-checked in every package
  (`tsconfig.json` no longer excludes `*.test.ts`), which surfaced and fixed a
  batch of real public-type bugs.

  **Added (autotel):**

  - Add `autotel/slo` with rolling-window SLI tracking, error-budget snapshots,
    baseline/lookahead forecasts, OpenTelemetry metrics, span attributes, and
    dual-window burn-rate alert evaluation.
  - Add `autotel/analysis` with `compareCohorts()`: the core analysis loop as a
    pure function. Give it the events you are investigating plus a comparable
    baseline and it ranks the field/value pairs that separate them. Accepts wide
    events, `TestSpan.attributes`, or backend rows. Fields whose values never
    repeat are skipped, since a request id cannot name a cohort.
  - Add `DeterministicSampler` to `autotel/sampling` for consistent sampling.
    `RandomSampler` rolls per process, so an API can keep a trace its worker
    drops; hashing a key that travels with the request makes every service agree.
  - Add `KeyTargetRateSampler` to `autotel/sampling` for per-key target rates.
    It counts traffic per key over a rolling window and gives each key its own
    rate, so rare operations survive a skewed workload while busy ones get
    thinned. Key cardinality is bounded by `maxKeys`.
  - Add the optional `Sampler.sampleRate()` hook, recorded on spans as
    `autotel.sampling.rate` ("1 in N") by both `trace()` and the SDK-level
    sampler, so `COUNT * rate` estimates the true population. Written only when
    N exceeds 1.

  **Breaking (autotel), `trace()` is now deterministic and plain-only.**

  The parameter-name / execution-based heuristic that guessed whether a function
  was a factory has been removed (it executed user code during wrapper
  construction and misclassified functions whose first parameter was named
  `context`). `trace(name?, fn)` now always wraps a PLAIN function that receives
  its real arguments; no context is injected and the function is never inspected.

  - Reach the active span with the new ambient `getActiveTraceContext()`
    (returns the `TraceContext`), `getActiveSpan()`, or a no-arg
    `getRequestLogger()`:
    ```ts
    const getUser = trace('getUser', async (id: string) => {
      getActiveTraceContext()?.setAttribute('user.id', id);
      return db.users.find(id);
    });
    ```
  - The explicit `(ctx) => (...args) => result` factory form moved to
    `withTracing({ name })(factory)` (unchanged behavior; it was always the
    canonical factory API).
  - The "immediate execution" form `trace((ctx) => value)` and `markAsImmediate`
    are removed. Run once and get the value by calling the wrapper: `trace(fn)()`.
  - `traceStep()` is now plain-handler only (`traceStep(cfg)(handler)`); reach the
    step span via `getActiveTraceContext()`.
  - `autotel-edge` gains the same `getActiveTraceContext()` accessor.

  **Breaking (autotel-edge / autotel-cloudflare), same `trace()` redesign.**

  `autotel-edge` had a parallel copy of the same factory heuristic; it is removed
  too, so edge's `trace(name?, fn)` is now plain-only and deterministic. Matching
  `autotel`. The `(ctx) => (...args) => result` factory form moves to
  `withTracing({ name })(factory)`, and the immediate-execution form
  `trace((ctx) => value)` / `markAsImmediate` are gone. Reach the span via the
  ambient `getActiveTraceContext()`. `autotel-cloudflare` re-exports edge's API
  (including `withTracing` and `getActiveTraceContext`), so the same migration
  applies to Workers consumers. As a bonus, `attributesFromResult` now receives
  the resolved (`Awaited`) result, so async functions can annotate it directly.
  Native Cloudflare spans are also available through `getActiveTraceContext()`,
  and wrappers now wait for Promise-returning non-`async` functions before ending
  their span or deriving result attributes.

  **Breaking (autotel, type-level and span names):**

  - Semantic span names now follow current OTel semconv: messaging spans drop the
    system prefix (`kafka.publish orders` → `publish orders`), and
    `traceDB`/`traceHTTP`/`traceMessaging` name spans from semconv
    (`SELECT users`, `GET /users/{id}`) instead of the wrapped function name.
    Dashboards or alerts keyed on the old span names need updating. Legacy and
    stable attribute aliases are emitted side by side.
  - `traceWorkflow`, `traceStep`, `traceDistributedWorkflow`,
    `traceDistributedStep`, `traceProducer`, `traceConsumer`, and
    `ParkingLot.traceCallback` moved their `TArgs`/`TReturn` generics from the
    outer config call onto the returned function so inference finally works.
    Call sites that passed explicit type arguments to the outer call
    (`traceProducer<[Order], void>(cfg)`) now error. Drop the type arguments;
    they are inferred from your factory.
  - `trace('name', () => value)` is now typed as the wrapper it always was at
    runtime (previously mis-typed as immediate execution).

  **Fixed (autotel):**

  - `instrument()` and the factory helpers now accept concretely-typed functions
    under `strict` TypeScript (`strictFunctionTypes`). Previously any typed
    function failed the `InstrumentableFunction` constraint.
  - The `ctx` proxy export is typed as `TraceContext` instead of `{}`.
  - `captureConsole()` now captures the raw argument-array shape Node actually
    publishes on `console.*` diagnostics channels. Real console calls previously
    produced empty log bodies.
  - `customAttributes` hooks on producer/consumer configs accept full OTel
    `Attributes` (optional values included), matching the documented examples.

  **Fixed (other packages):**

  - **autotel-edge**: a service-only `EdgeConfig` (no exporter, no
    spanProcessors) is now a valid type, the runtime always supported it, and
    `parseConfig` warns once when spans have nowhere to export.
  - **autotel-cloudflare**: `instrumentDO`'s generic constraint no longer causes
    multi-minute `tsc` hangs for consumers whose `DurableObjectState` type isn't
    reference-identical to the ambient one.
  - **autotel-mcp-instrumentation**: `extractOtelContextFromMeta` /
    `activateTraceContext` accept the `McpTraceMeta` produced by
    `injectOtelContextToMeta` (the documented round trip now type-checks), and
    `validateToolBudget` accepts custom numeric budgets.
  - **autotel-cli**: the `COMMANDS` manifest entries for the `telemetry` commands
    carry the full `CommandSpec` shape (network/writesFiles/supportsJson etc.).
  - **example-prisma**: migrate the SQLite datasource and client construction to
    Prisma 7's config-file and driver-adapter APIs so client generation and
    example type-checking work again.

  - **autotel**: add an optional `isError` predicate to `trace()`. When it returns
    `false`, the thrown value is treated as expected control flow. The span is
    marked OK, no exception is recorded, and the value is rethrown untouched.
    Backwards-compatible: with no `isError`, every throw is still an error.

  - **autotel-tanstack**: stop recording TanStack Router `redirect()` / `notFound()`
    as span errors. These are throw-based control-flow signals, not application
    errors. The loader, server-function, middleware, and handler wrappers recorded
    them (and reported them to the error store), and marking the span OK inside the
    wrapper wasn't enough. `trace()`'s own rejection handler overwrote it with
    ERROR. All seven trace sites now pass `isError: isRealError`, and a shared
    `isControlFlowSignal` helper recognises both current shapes (`redirect()` throws
    a `Response` with `.options`, `notFound()` throws `{ isNotFound: true }`) and
    the legacy `RedirectError` / `NotFoundError` names.

  - **autotel-telemetry**: drop permanently-rejected outbox batches instead of
    retrying forever. The HTTP drain threw on any non-2xx, so the caller skipped
    `purge()` and the batch stayed buffered; because every run resends the whole
    outbox first, one batch the server permanently rejects silently blocked all
    future telemetry for the tool. The drain now drops permanent 4xx batches and
    still retries on transient failures (408, 425, 429, 5xx, network errors).

  - **autotel** and **autotel-backends**: construct `BatchLogRecordProcessor` /
    `SimpleLogRecordProcessor` with the `{ exporter }` options object required by
    `@opentelemetry/sdk-logs` 0.220 (a positional exporter is silently ignored and
    drops all logs). Affects the PostHog log path, and the Datadog and Grafana
    cloud backends. Also refreshes OpenTelemetry and other dependencies to their
    latest compatible versions.

  - **autotel**: make wrapper APIs easier to use and test. `instrument()` now
    accepts `{ key, fn }` for one function as well as `{ functions }` batches;
    database, HTTP, and messaging semantic helpers accept direct functions;
    helper factories validate malformed callbacks with actionable errors; semantic
    spans use stable names, current attribute aliases, and appropriate span kinds.
    Workflow steps now support `StepContext` factories and context-aware
    compensation. Async root wrappers wait for event and provider flushing before
    settling, and explicit `init({ service })` names retain precedence over
    `OTEL_SERVICE_NAME` during NodeSDK resource detection. The trace collector adds
    trace IDs, hierarchy, events, links, kinds, trace-level queries, and
    `expectSpan()`.

  - **autotel-genai**: avoid invoking tracing factories during wrapper
    construction and report malformed factories clearly.

  **Fixed (autotel), sampling key hash distribution.**

  The hash behind `UserIdSampler` and consistent sampling let a shared prefix
  dominate its output. Keys such as `user_1000` through `user_9999` all landed
  between 0.34 and 0.59, so `UserIdSampler` at a 10% rate sampled none of them
  and at 50% sampled far too many. FNV-1a with a murmur3 finalizer replaced it,
  so a configured rate now holds for prefixed keys. The set of users
  `UserIdSampler` selects changes as a result.

  **Changed (autotel), optional resource detectors load synchronously.**

  `initInstrumentation()` loaded the AWS, GCP, and container resource detectors
  with `await import()` inside `try/catch {}`. It now uses `safeRequire`, which
  returns `undefined` when the optional package is absent and rethrows anything
  else. A detector package that is installed but broken now surfaces its error
  instead of being silently skipped. Detection behaviour is unchanged when the
  packages are present or absent.

  **Changed (autotel), `RedactingLogRecordProcessor.onEmit` is typed.**

  The signature was `(logRecord: any, context?: any)` and is now
  `(logRecord: SdkLogRecord, context?: Context)`. The `any` had been hiding a
  real type error in the attribute redaction path.

  **Fixed (autotel-cli), `autotel trace` emitted code that did not parse.**

  The codemod's function-declaration branches dropped the closing paren of the
  `trace(` call, so every `function foo() {}` it rewrote became
  `const foo = trace('foo', function foo() {};` and stopped compiling. Modifiers
  were mishandled too: `async` was prepended to the generated `const`, producing
  `async const`, and `export`/`async` were not stripped before the parameter
  list. Arrow functions and class methods were unaffected.

  The golden fixtures encoded the broken output, so the suite asserted it as
  correct. They are regenerated, and a new test parses every codemod output with
  the TypeScript parser and fails on any diagnostic, which is the check that
  would have caught this.

  **Fixed, broken import paths across docs, skills, and examples.**

  Auditing every documented `autotel/*` import against the package's `exports`
  found four paths that do not exist, all of them copy-pasteable:

  - `autotel/metrics` → `autotel/metric` (migration guide, Datadog guide, both
    the docs site and `docs/`)
  - `autotel/events` → `autotel/event`, in 22 files
  - `autotel/events-adapter` → `autotel/event-subscriber`
  - `autotel/workers` → `autotel-cloudflare`, in the agent skill

  The exported class is `Event`; `Events` never existed, so every
  `new Events(...)` in the subscriber docs and examples would have thrown. Fixed
  in 20 files. `Metrics` was likewise wrong for `Metric`.

- Updated dependencies [9030f83]
  - autotel@5.0.0
  - autotel-edge@4.0.0
  - autotel-adapters@2.0.0

## 1.13.43

### Patch Changes

- Updated dependencies [100cfad]
  - autotel-adapters@1.0.0

## 1.13.42

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0
  - autotel-adapters@0.3.19

## 1.13.41

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5
  - autotel-adapters@0.3.18
  - autotel-edge@3.17.2

## 1.13.40

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

- Updated dependencies [4b7ad78]
  - autotel@4.2.4
  - autotel-adapters@0.3.17

## 1.13.39

### Patch Changes

- Updated dependencies [830b6a4]
  - autotel@4.2.3
  - autotel-adapters@0.3.16

## 1.13.38

### Patch Changes

- Updated dependencies [0b1e332]
  - autotel@4.2.2
  - autotel-adapters@0.3.15

## 1.13.37

### Patch Changes

- Updated dependencies [38ae023]
  - autotel@4.2.1
  - autotel-adapters@0.3.14

## 1.13.36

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
  - autotel-adapters@0.3.13
  - autotel-edge@3.17.1

## 1.13.35

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0
  - autotel-adapters@0.3.12

## 1.13.34

### Patch Changes

- Updated dependencies [b77f040]
  - autotel-adapters@0.3.11

## 1.13.33

### Patch Changes

- Updated dependencies [ae90c02]
- Updated dependencies [ae90c02]
  - autotel-edge@3.17.0

## 1.13.32

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0
  - autotel-adapters@0.3.10

## 1.13.31

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0
  - autotel-edge@3.16.15
  - autotel-adapters@0.3.9

## 1.13.30

### Patch Changes

- Updated dependencies [0e944ed]
- Updated dependencies [47a69ac]
  - autotel-adapters@0.3.8
  - autotel@3.6.0

## 1.13.29

### Patch Changes

- 3ab5dc3: chore: update dependencies + migrate workspace to vite 8

  Routine dependency refresh via npm-check-updates (3-day publish cooldown).
  - **Dev tooling:** vitest 4.1.8, `@types/node`, tsx, typescript-eslint 8.60.1, eslint 10.4.1, svelte 5.56, storybook 10.4.2, etc.
  - **Runtime/peer (published packages):** aws-sdk 3.1063, `@tanstack/{react,solid}-start` 1.168.25, hono 4.12.23, `@sentry/node` 10.56, `@cloudflare/workers-types`, react 19.2.7, ai-sdk / ai 6.0.197, `@traceloop/node-server-sdk` 0.27, google-auth-library 10.7, protobufjs 8.6, svelte 5.56.

  **Vite 8:** forced `vite ^8` across the workspace via a pnpm override. autotel was already partly on vite 8 (`@sveltejs/vite-plugin-svelte` 7 and `@vitejs/plugin-react` 6 both require it); storybook (svelte-vite), the astro docs, and the tanstack-start example all build cleanly on vite 8.

  eslint is held at `^9` in `apps/example-nextjs` (a private example) — `eslint-config-next` 16 / `eslint-plugin-react` are not yet eslint-10 compatible. Published packages are unaffected.

- Updated dependencies [1c43d26]
- Updated dependencies [3ab5dc3]
  - autotel@3.5.0
  - autotel-adapters@0.3.7

## 1.13.26

### Patch Changes

- bb9a1b7: Restructure the DevTools widget UX and add a configurable TanStack instrument() preset.
  - **autotel-devtools**: extract reusable abstractions (`useListKeyboardNav`, `useZoomPan`, `matchesNeedle`, `SearchInput`), decompose the `Panel` and restore its resize UX, unify the drag mechanic and tab bar across surfaces so no view is unreachable, and collapse the pause-buffer into a stream table.
  - **autotel-tanstack**: add a configurable `instrument()` preset; `auto.ts` now delegates to it.
  - **autotel**: export `isInitialized` from the package entry point.

- Updated dependencies [bb9a1b7]
  - autotel@3.4.2
  - autotel-adapters@0.3.4

## 1.13.25

### Patch Changes

- Updated dependencies [ea2cb4a]
  - autotel@3.4.1
  - autotel-adapters@0.3.3

## 1.13.24

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0
  - autotel-adapters@0.3.2

## 1.13.23

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel-adapters@0.3.1
  - autotel-edge@3.16.12
  - autotel@3.3.1

## 1.13.22

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0
  - autotel-adapters@0.3.0

## 1.13.21

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0
  - autotel-adapters@0.2.20

## 1.13.20

### Patch Changes

- Updated dependencies [3966db0]
  - autotel@3.1.1
  - autotel-adapters@0.2.19

## 1.13.19

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0
  - autotel-adapters@0.2.18

## 1.13.18

### Patch Changes

- Updated dependencies [ee60622]
  - autotel@3.0.7
  - autotel-adapters@0.2.17

## 1.13.17

### Patch Changes

- Updated dependencies [8d5d84d]
  - autotel-edge@3.16.11
  - autotel@3.0.6
  - autotel-adapters@0.2.16

## 1.13.16

### Patch Changes

- 1a8bedd: Updated dependencies
- Updated dependencies [1a8bedd]
  - autotel-adapters@0.2.15
  - autotel-edge@3.16.10
  - autotel@3.0.5

## 1.13.15

### Patch Changes

- Updated dependencies [3a21282]
  - autotel-edge@3.16.9
  - autotel@3.0.4
  - autotel-adapters@0.2.14

## 1.13.14

### Patch Changes

- 5e146a7: Streamline package surface and align skills with the [Agent Skills specification](https://agentskills.io/specification).
  - Drop `@tanstack/intent` from runtime and dev dependencies, plus the auto-generated `bin/intent.js` shims. Skills still ship under each package's `skills/` directory and are discovered by spec-compliant agents (Claude Code, Cursor, Cline, etc.) via filesystem scan — no consumer-side CLI required.
  - Remove the `autotel/workers` and `autotel/cloudflare` entry points from `autotel`. Cloudflare Workers users should import directly from `autotel-cloudflare` (and its `/logger`, `/sampling`, `/events` subpaths). `autotel` no longer peer-depends on `autotel-cloudflare` or `autotel-edge`.
  - Strip non-spec frontmatter (`type`, `library`, `library_version`, `sources`, `requires`) from all `SKILL.md` files; keep only spec-defined fields (`name`, `description`, optional `license`).
  - Move user-facing skills (`migrate-to-autotel`, `tune-sampling`, `debug-missing-spans`, `build-audit-trails`) into `packages/autotel/skills/` so consumers receive them automatically via npm. Contributor-only skills (`create-autotel-adapter`, `create-autotel-instrumentation`, `create-autotel-exporter`) remain under the repo-root `skills/` directory.
  - Realign `autotel`'s peer dependency ranges to match published versions on npm.
  - Release workflow now refreshes `pnpm-lock.yaml` after `changeset version` so the next Version Packages PR ships with a consistent lockfile.

- Updated dependencies [5e146a7]
  - autotel-adapters@0.2.13
  - autotel-edge@3.16.8
  - autotel@3.0.3

## 1.13.13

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
  - autotel-adapters@0.2.12
  - autotel-edge@3.16.7
  - autotel@3.0.2

## 1.13.12

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel-adapters@0.2.11
  - autotel@3.0.1

## 1.13.11

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0
  - autotel-adapters@0.2.10

## 1.13.10

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel-adapters@0.2.9
  - autotel@2.26.3

## 1.13.9

### Patch Changes

- Updated dependencies [abe7674]
  - autotel@2.26.2
  - autotel-adapters@0.2.8

## 1.13.8

### Patch Changes

- Updated dependencies [dc471ef]
  - autotel@2.26.1
  - autotel-adapters@0.2.7

## 1.13.7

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
  - autotel-adapters@0.2.6

## 1.13.6

### Patch Changes

- f4ac1c3: Tanstack span collector
- Updated dependencies [f4ac1c3]
  - autotel@2.25.5
  - autotel-adapters@0.2.5

## 1.13.5

### Patch Changes

- 2a36104: Add E2E test mode to `auto.ts`: when `E2E=1`, initializes with `InMemorySpanExporter` instead of OTLP and sets `globalThis.__testSpanExporter` for HTTP inspection. Add `createTestSpansHandlers()` and `SerializedSpan` to `autotel-tanstack/testing` for building a zero-boilerplate test-spans HTTP endpoint in Playwright E2E setups.

## 1.13.4

### Patch Changes

- Updated dependencies [32e088f]
  - autotel@2.25.4
  - autotel-adapters@0.2.4

## 1.13.3

### Patch Changes

- Updated dependencies [3a5b723]
  - autotel@2.25.3
  - autotel-adapters@0.2.3

## 1.13.2

### Patch Changes

- 7d77567: Add opt-in OTLP log export and improve terminal UX.

  **autotel**
  - Add `logs: true` option to `init()` that auto-configures `BatchLogRecordProcessor` + `OTLPLogExporter` from the endpoint — no manual imports needed. Defaults to `false` (opt-in) to preserve existing behavior and upstream `OTEL_LOGS_EXPORTER` handling.
  - Add `resolveLogsFlag()` with `AUTOTEL_LOGS` env var override, matching the `metrics` pattern.
  - Move `@opentelemetry/exporter-logs-otlp-http` and `@opentelemetry/sdk-logs` from optional peer deps to regular dependencies.
  - Export `RedactingLogRecordProcessor` from `posthog-logs.ts` for reuse by the auto-configured log pipeline.

  **autotel-terminal**
  - AI panel: show configuration guidance when no provider is detected; only enter input mode when a provider is available.
  - AI panel: Escape now closes the panel entirely (not just exits input mode).
  - Add `f` key for typeable traceId filter with Tab autocomplete against known trace IDs.
  - Add Tab-to-traceId autocomplete in `/` search mode (4+ character prefix match).
  - Add Escape to exit search mode (in addition to existing `/` toggle and Enter).

- Updated dependencies [7d77567]
  - autotel-adapters@0.2.2
  - autotel@2.25.2

## 1.13.1

### Patch Changes

- c6010e1: Improve package compatibility and tooling consistency across the monorepo.
  - Add CommonJS build output/exports where missing (including `autotel` entrypoints and backend/MCP package builds) to improve `require()` interoperability.
  - Roll forward shared dependency versions across affected packages/apps to keep examples and libraries aligned on the same toolchain.

- Updated dependencies [c6010e1]
  - autotel-adapters@0.2.1
  - autotel@2.25.1

## 1.13.0

### Minor Changes

- 04c370a: This release rolls out a monorepo-wide refresh across the Autotel package family with coordinated minor updates.

  Highlights:
  - Align package internals and workspace metadata for the next release wave.
  - Improve reliability of test and quality workflows used across packages.
  - Keep package behavior and public APIs consistent while shipping incremental enhancements across the ecosystem.

### Patch Changes

- Updated dependencies [04c370a]
  - autotel-adapters@0.2.0
  - autotel@2.25.0

## 1.12.3

### Patch Changes

- Updated dependencies [3438fe4]
  - autotel@2.24.1
  - autotel-adapters@0.1.4

## 1.12.2

### Patch Changes

- Updated dependencies [88b4eab]
- Updated dependencies [88b4eab]
  - autotel@2.24.0
  - autotel-adapters@0.1.3

## 1.12.1

### Patch Changes

- 65b2fc9: - Bug fixes and dependency updates across packages.
  - example-vitest: API tests use a random port (when `API_BASE_URL`/`PORT` unset) to avoid EADDRINUSE on port 3000.
- Updated dependencies [65b2fc9]
  - autotel-adapters@0.1.2
  - autotel@2.23.1

## 1.12.0

### Minor Changes

- eb28f60: **autotel**
  - **Request logger**: `getRequestLogger(ctx?, options?)` with `set()`, `info()`, `warn()`, `error()`, `getContext()`, and `emitNow(overrides?)`. Optional `onEmit` callback for manual fan-out. Writes to span attributes/events so canonical log lines still emit one wide event per request.
  - **Structured errors**: `createStructuredError()`, `getStructuredErrorAttributes()`, `recordStructuredError()`. Supports `message`, `why`, `fix`, `link`, `code`, `status`, `cause`, `details`.
  - **parseError**: `parseError(error)` returns `{ message, status, why?, fix?, link?, code?, details?, raw }` for frontend/API consumers. Export from main entry and `autotel/parse-error`.
  - **Drain pipeline**: `createDrainPipeline()` for batching, retry with backoff, flush, and shutdown. Use with `canonicalLogLines.drain`. Export from main entry and `autotel/drain-pipeline`.
  - **Canonical log lines**: `shouldEmit`, `drain`, `onDrainError`, `keep` (declarative tail sampling), and `pretty` (tree-formatted dev output) options. Adds `duration` (formatted) field alongside `duration_ms`. Respects `autotel.log.level` span attribute for explicit level. New types `CanonicalLogLineEvent`, `KeepCondition`.
  - **formatDuration**: `formatDuration(ms)` formats milliseconds as human-readable strings (`45ms`, `1.2s`, `1m 5s`).

### Patch Changes

- Updated dependencies [eb28f60]
- Updated dependencies [f772504]
  - autotel@2.23.0
  - autotel-adapters@0.1.1

## 1.11.0

### Minor Changes

- 1155c72: - **autotel-backends**: Add Grafana backend; export and type updates.
  - **autotel, autotel-\***: Dependency bumps, docs/comment updates, and version alignment across the monorepo.

### Patch Changes

- Updated dependencies [1155c72]
  - autotel@2.22.0

## 1.10.0

### Minor Changes

- c710c71: Add option to hide free/busy times (or selected attributes) in console export and related exporters.

### Patch Changes

- Updated dependencies [c710c71]
  - autotel@2.21.0

## 1.9.1

### Patch Changes

- Updated dependencies [6b67787]
  - autotel@2.20.0

## 1.9.0

### Minor Changes

- d1bd8cd: - **autotel-sentry**: README updates : clarify Sentry SDK + OTel scenario, link to Sentry OTLP docs, note that Sentry ingestion request spans are not sent, fix `SentrySpanProcessor` backtick typo, add spec-volatility note.
  - **autotel-backends**: Preserve caught error in Google Cloud config : attach original error as `cause` when throwing the user-facing error so the `preserve-caught-error` lint rule is satisfied.

### Patch Changes

- Updated dependencies [d1bd8cd]
  - autotel@2.19.0

## 1.8.4

### Patch Changes

- ecf920e: Add OpenTelemetry MCP semantic conventions and operation duration metrics.

  **autotel-mcp**
  - New subpath export `autotel-mcp/semantic-conventions`: `MCP_SEMCONV`, `MCP_METHODS`, `MCP_METRICS`, `MCP_DURATION_BUCKETS` per [OTel MCP semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/).
  - New subpath export `autotel-mcp/metrics`: `recordClientOperationDuration`, `recordServerOperationDuration` for client/server operation duration histograms.
  - Server and client instrumentation updated to use the semantic conventions for span attributes and to record operation duration metrics.

  **Example apps** (`example-mcp-client`, `example-mcp-server`, `awaitly-example`) updated to use the new conventions and metrics.

  **Dependency updates** (from npm-check-updates)
  - ESLint: `@eslint/js` 10.0.1, `eslint` 10.0.0.
  - `dotenv` 17.2.4.
  - `@types/node` 25.2.2 across multiple packages.
  - `@aws-sdk` clients, `mongoose`, `@modelcontextprotocol/sdk` updated for compatibility and latest features.
  - Peer dependencies adjusted in `autotel-cloudflare` and `autotel-mcp` to match latest versions.

- Updated dependencies [ecf920e]
  - autotel@2.18.1

## 1.8.3

### Patch Changes

- Updated dependencies [23ed022]
  - autotel@2.18.0

## 1.8.2

### Patch Changes

- Updated dependencies [e62eb75]
  - autotel@2.17.0

## 1.8.1

### Patch Changes

- Updated dependencies [8a6769a]
  - autotel@2.16.0

## 1.8.0

### Minor Changes

- c68a580: - **autotel**: Add correlation ID support for event-driven observability (stable join key across events, logs, and spans via AsyncLocalStorage; optional baggage propagation). Add events configuration for `init()`: `includeTraceContext`, `traceUrl`, and baggage enrichment with allow/deny and transforms. Event queue and event subscriber now attach correlation ID and trace context to events. New `autotel/correlation-id` and `autotel/events-config` types used internally; init accepts `events` option.
  - **autotel-subscribers**: EventSubscriber base class and adapters (PostHog, Mixpanel, Amplitude) updated to use `autotel/event-subscriber` types and AutotelEventContext; graceful shutdown and payload normalization aligned with new event context and correlation ID.
  - **autotel-edge**, **autotel-cloudflare**, **autotel-aws**, **autotel-backends**, **autotel-tanstack**, **autotel-terminal**, **autotel-plugins**, **autotel-cli**, **autotel-mcp**, **autotel-web**: Version bumps for compatibility with autotel core.

### Patch Changes

- Updated dependencies [c68a580]
  - autotel@2.15.0

## 1.7.2

### Patch Changes

- Updated dependencies [78202aa]
  - autotel@2.14.2

## 1.7.1

### Patch Changes

- acfd0de: Add comprehensive test coverage for Datadog backend configuration, including validation, direct cloud ingestion, agent mode, and OTLP logs export functionality.
- Updated dependencies [acfd0de]
  - autotel@2.14.1

## 1.7.0

### Minor Changes

- 47c70fb: Update dependencies across all packages:
  - **OpenTelemetry**: Update to v2.5.0 (core packages) and v0.211.0 (SDK packages)
  - **AWS SDK**: Update all client packages from v3.972.0 to v3.975.0
  - **TypeScript ESLint**: Update from v8.53.1 to v8.54.0
  - **Turbo**: Update from v2.7.5 to v2.7.6
  - **Vitest**: Update from v4.0.17 to v4.0.18
  - **@types/node**: Update from v25.0.9 to v25.0.10
  - **Cloudflare Workers Types**: Update from v4.20260120.0 to v4.20260124.0

### Patch Changes

- Updated dependencies [47c70fb]
  - autotel@2.14.0

## 1.6.0

### Minor Changes

- 8256dac: Add comprehensive awaitly integration example demonstrating workflow instrumentation with autotel OpenTelemetry. The new `awaitly-example` app showcases successful workflows, error handling, decision tracking, cache behavior, and visualization features. Updated prettier to 3.8.1 across all packages.

### Patch Changes

- Updated dependencies [8256dac]
  - autotel@2.13.0

## 1.5.1

### Patch Changes

- 3e12422: Update dependencies across all packages:
  - OpenTelemetry packages: 0.208.0 → 0.210.0
  - OpenTelemetry SDK packages: 2.2.0 → 2.4.0
  - import-in-the-middle: 2.0.1 → 2.0.4
  - pino: 10.1.0 → 10.1.1
  - TypeScript ESLint: 8.52.0 → 8.53.0
  - vitest: 4.0.16 → 4.0.17
  - @types/node: 25.0.3 → 25.0.8
- Updated dependencies [3e12422]
  - autotel@2.12.1

## 1.5.0

### Minor Changes

- 8831cf8: Add canonical log lines (wide events) feature to automatically emit spans as comprehensive log records. Implements the "canonical log line" pattern: one log line per request with all context, making logs queryable as structured data instead of requiring string search.

  **autotel:**
  - New `canonicalLogLines` option in `init()` config
  - `CanonicalLogLineProcessor` for automatic span-to-log conversion
  - Supports root spans only, custom message format, min level filtering
  - Works with any logger (Pino, Winston) or OTel Logs API
  - Attribute redaction support for sensitive data

### Patch Changes

- Updated dependencies [8831cf8]
  - autotel@2.12.0

## 1.4.2

### Patch Changes

- Updated dependencies [92206af]
  - autotel@2.11.0

## 1.4.1

### Patch Changes

- 059a1cf: Improve type safety for TanStack-native middleware API. `createTracingServerHandler()` now returns a handler with the exact signature expected by `createMiddleware().server()`, eliminating the need for type assertions when using TanStack's native middleware builder pattern.

## 1.4.0

### Minor Changes

- e5337b0: Add new span processors, exporters, terminal dashboard, and type-safe attributes module

  **autotel:**
  - Add `PrettyConsoleExporter` for colorized, hierarchical trace output in the terminal
  - Add `FilteringSpanProcessor` for filtering spans by custom criteria
  - Add `SpanNameNormalizer` for normalizing span names (removing IDs, hashes, etc.)
  - Add `AttributeRedactingProcessor` for redacting sensitive span attributes
  - Export new processors via `autotel/processors` and `autotel/exporters`
  - Add new `autotel/attributes` module with type-safe attribute helpers:
    - Key builders: `attrs.user.id()`, `attrs.http.method()`, etc.
    - Object builders: `attrs.user.data()`, `attrs.db.client.data()`, etc.
    - Attachers: `setUser()`, `httpServer()`, `identify()`, `setError()`, etc.
    - PII guardrails: `safeSetAttributes()` with redaction, hashing, and validation
    - Domain helpers: `transaction()` for business transactions
    - Resource merging: `mergeServiceResource()` for enriching resources
  - Fix ESLint config to disable `unicorn/number-literal-case` (conflicts with Prettier)

  **autotel-terminal (new package):**
  - React-ink powered terminal dashboard for viewing traces in real-time
  - Live span streaming with pause/resume functionality
  - Error filtering and statistics display
  - Auto-wires to existing tracer provider

  **autotel-subscribers:**
  - Fix `AmplitudeSubscriber` to correctly use Amplitude SDK pattern where `init()`, `track()`, and `flush()` are separate module exports

  **Examples:**
  - Add Next.js example app
  - Add TanStack Start example app

### Patch Changes

- Updated dependencies [e5337b0]
  - autotel@2.10.0

## 1.3.0

### Minor Changes

- 86ae1a8: Add new span processors, exporters, and terminal dashboard

  **autotel:**
  - Add `PrettyConsoleExporter` for colorized, hierarchical trace output in the terminal
  - Add `FilteringSpanProcessor` for filtering spans by custom criteria
  - Add `SpanNameNormalizer` for normalizing span names (removing IDs, hashes, etc.)
  - Add `AttributeRedactingProcessor` for redacting sensitive span attributes
  - Export new processors via `autotel/processors` and `autotel/exporters`

  **autotel-terminal (new package):**
  - React-ink powered terminal dashboard for viewing traces in real-time
  - Live span streaming with pause/resume functionality
  - Error filtering and statistics display
  - Auto-wires to existing tracer provider

  **autotel-subscribers:**
  - Fix `AmplitudeSubscriber` to correctly use Amplitude SDK pattern where `init()`, `track()`, and `flush()` are separate module exports

  **Examples:**
  - Add Next.js example app
  - Add TanStack Start example app

### Patch Changes

- Updated dependencies [86ae1a8]
  - autotel@2.10.0

## 1.2.1

### Patch Changes

- Updated dependencies [05f2d95]
  - autotel@2.9.0

## 1.2.0

### Minor Changes

- e904227: ### autotel

  Add event-driven observability and workflow tracing features:
  - **`autotel/messaging`** - First-class support for message-based systems with `traceProducer` and `traceConsumer` helpers. Auto-sets SpanKind, semantic attributes (`messaging.system`, `messaging.destination.name`), and trace header propagation.
  - **`autotel/business-baggage`** - Type-safe baggage schemas with built-in guardrails for cross-service context propagation. Includes PII redaction, high-cardinality hashing, size limits, and enum validation.
  - **`autotel/workflow`** - Workflow and saga tracing with `traceWorkflow` and `traceStep`. Supports compensation handlers that run in reverse order on failure, step linking, and WeakMap-based state isolation.

  ### autotel-tanstack
  - Fix Vite build configuration to externalize `autotel` for client bundles (SSR compatibility)

  ### autotel-aws
  - Add CDK infrastructure example with LocalStack support for the AWS Lambda example app

### Patch Changes

- Updated dependencies [e904227]
  - autotel@2.8.0

## 1.1.0

### Minor Changes

- bc0e668: feat: Add AWS and TanStack Start instrumentation packages

  ## New Packages

  ### autotel-aws

  OpenTelemetry instrumentation for AWS services - ergonomic, vendor-agnostic observability.

  **Features:**
  - **Lambda Handler Instrumentation** - `wrapHandler()` with automatic cold start detection
  - **Zero-Config Mode** - `import 'autotel-aws/lambda/auto'` reads from env vars
  - **AWS SDK v3 Auto-Instrumentation** - `autoInstrumentAWS()` patches all SDK clients globally
  - **Per-Client Instrumentation** - `instrumentSDK()` for selective tracing
  - **SQS Producer/Consumer** - End-to-end distributed tracing with automatic context propagation
  - **SNS Publisher** - Automatic context injection for pub/sub tracing
  - **Kinesis Producer/Consumer** - Stream processing with trace context in records
  - **Step Functions Executor/Worker** - State machine orchestration with distributed tracing
  - **EventBridge Publisher** - Event-driven architecture tracing
  - **X-Ray Compatibility** - `setXRayAnnotation()` and `setXRayMetadata()` for X-Ray users
  - **Middy Middleware** - `tracingMiddleware()` for Middy-based handlers
  - **Lambda Layer** - Pre-built layer for easy deployment
  - **Service-Specific Semantic Helpers** - `traceS3()`, `traceDynamoDB()`, `traceKinesis()`, etc.

  **Tree-shakeable entry points:** `/lambda`, `/lambda/auto`, `/sdk`, `/s3`, `/dynamodb`, `/sqs`, `/sns`, `/kinesis`, `/step-functions`, `/eventbridge`, `/xray`, `/testing`, `/attributes`

  ### autotel-tanstack

  OpenTelemetry instrumentation for TanStack Start - automatic tracing for server functions, middleware, and route loaders.

  **Features:**
  - **Zero-Config Option** - `import 'autotel-tanstack/auto'` to enable tracing via env vars
  - **Middleware-Based API** - `tracingMiddleware()` and `functionTracingMiddleware()` align with TanStack patterns
  - **Server Function Tracing** - Automatic spans for `createServerFn()` with argument/result capture
  - **Route Loader Tracing** - `traceLoader()` and `traceBeforeLoad()` for route instrumentation
  - **Handler Wrapper** - `wrapStartHandler()` for complete request tracing with full control
  - **Browser Support** - Separate browser builds with no-op implementations
  - **Testing Utilities** - `createTestHarness()` for test assertions

  **Supported frameworks:** @tanstack/react-start and @tanstack/solid-start

  **Tree-shakeable entry points:** `/auto`, `/middleware`, `/server-functions`, `/loaders`, `/context`, `/handlers`, `/testing`, `/debug-headers`, `/metrics`, `/error-reporting`

  ## Fixes
  - **autotel-backends**: Align config property name (`otlpHeaders` → `headers`) with core autotel API
  - **autotel-edge**: Remove unnecessary type cast in dummy context
  - **autotel-mcp**: Fix internal import paths

### Patch Changes

- Updated dependencies [bc0e668]
  - autotel@2.7.0
