# autotel-terminal

## 48.0.24

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0

## 48.0.23

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0

## 48.0.22

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0

## 48.0.21

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0

## 48.0.20

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0

## 48.0.19

### Patch Changes

- Updated dependencies [681412f]
  - autotel@9.11.1

## 48.0.18

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0

## 48.0.17

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1

## 48.0.16

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 48.0.15

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0

## 48.0.14

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0

## 48.0.13

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2

## 48.0.12

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1

## 48.0.11

### Patch Changes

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

- Updated dependencies [609819e]
  - autotel@9.8.0

## 48.0.10

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1

## 48.0.9

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0

## 48.0.8

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0

## 48.0.7

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2

## 48.0.6

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1

## 48.0.5

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0

## 48.0.4

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0

## 48.0.3

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0

## 48.0.2

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0

## 48.0.1

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0

## 48.0.0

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

## 47.1.13

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1

## 47.1.12

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0

## 47.1.11

### Patch Changes

- Updated dependencies [d753d18]
  - autotel@8.7.0

## 47.1.10

### Patch Changes

- Updated dependencies [a42d45f]
  - autotel@8.6.2

## 47.1.9

### Patch Changes

- Updated dependencies [e27fe95]
  - autotel@8.6.1

## 47.1.8

### Patch Changes

- Updated dependencies [d62deb1]
  - autotel@8.6.0

## 47.1.7

### Patch Changes

- Updated dependencies [3e5fb70]
  - autotel@8.5.0

## 47.1.6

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

## 47.1.5

### Patch Changes

- Updated dependencies [4157f58]
  - autotel@8.4.0

## 47.1.4

### Patch Changes

- Updated dependencies [dfea242]
  - autotel@8.3.0

## 47.1.3

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2

## 47.1.2

### Patch Changes

- Updated dependencies [c45d662]
  - autotel@8.2.1

## 47.1.1

### Patch Changes

- Updated dependencies [77093ad]
  - autotel@8.2.0

## 47.1.0

### Minor Changes

- 47f8bd7: **autotel**

  - An `Error` in attribute fields records its `name`, `message`, `stack`, scalar fields such as `code`, and its `cause` chain. autotel skips `config`, `request`, `response`, `headers` and `options`, where HTTP clients keep credentials. `{ error: err }` now produces `error.name`, `error.message` and `error.stack`, and `toAttributeValue(err)` returns `undefined` so the error flattens like any object.
  - Redaction matches key patterns against the last dot segment too, so `user.password` and `http.request.header.authorization` get redacted, along with string arrays under a matching key. Custom `keyPatterns` see the last segment as well.
  - `spanEnrichers` drain before the exporters flush or shut down, so spans an enricher ends at exit reach the exporter. `EnrichedSpanProcessor` gives the same order to apps that build their own SDK.

  **autotel-genai**

  - New `autotel-genai/signals` (experimental): `defineSignal` and `createSignals` ask your AI SDK evaluation model yes/no, pick-one or rubric questions about finished requests. Answers land as `signals.<name>.*` attributes, and a `keep` answer can retain a request through tail sampling. Budget, cooldown, timeout, cache and redaction come built in.

  **autotel-cli**

  - `autotel map --format github` emits GitHub Actions annotations: regressions as errors with `--baseline`, the "Fix these first" list as warnings without one. `--limit` caps the list and the first line carries the score.

  **autotel-terminal**

  - Bring your own model: pass any AI SDK model to `renderTerminal({ ai: { model } })`, or a spec to `--model`/`AI_MODEL` (`ollama:`, `openai:`, `openai-compatible:` or a gateway id). Install the provider package you use; `@ai-sdk/openai`, `@ai-sdk/openai-compatible` and `ai-sdk-ollama` are optional peers. Name a model to use a remote provider; a local Ollama starts the assistant on its own.

  **autotel-devtools**

  - The GenAI tab shows tool arguments and results, unwraps MCP tool results, and folds an MCP call seen from both ends into one row. Selection follows trace and span ids, so `#tab=genai&trace=…&span=…` links open the right span.

### Patch Changes

- Updated dependencies [86124a8]
- Updated dependencies [47f8bd7]
  - autotel@8.1.0

## 47.0.3

### Patch Changes

- Updated dependencies [db02467]
  - autotel@8.0.0

## 47.0.2

### Patch Changes

- Updated dependencies [0472a97]
  - autotel@7.10.1

## 47.0.1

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

## 47.0.0

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0

## 46.0.0

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0

## 45.0.1

### Patch Changes

- a72aaef: `trace()`, `withTracing()` and `dbClient()` resolve the tracer per call, so a wrapper created at module load honours a `configure({ tracer })` made afterwards. `createTraceCollector()` records spans from modules imported before it was created, and registers the SDK's `AsyncLocalStorageContextManager` when none is active, so the ambient `ctx`, parent/child nesting and `context.bind()` work in a jest or vitest project that never called `init()`. `@opentelemetry/context-async-hooks` is now a dependency. The `require` condition of every export points at the `.d.cts` declarations, so CommonJS consumers under `module: Node16` type-check.

  `autotel map` reads CommonJS bindings: `const { trace } = require('autotel')`, aliased destructuring and `const autotel = require('autotel')` count the same as `import` declarations, and a bare `require('passport')` marks the file as handling auth.

  `autotel-mcp`: `find_anomalies`, `find_errors`, `check_slos` and `explain_slowdown` take `serviceName`, the argument name every other tool uses; `service` is removed. `score_span_instrumentation` accepts `{ traceId, spanId }` from any search or diagnosis result as well as a span object, and scores without asking for a `trace.id` tag. A single-span result keeps the span's own attributes on the span and hoists only resource-convention namespaces (`service.*`, `host.*`, `process.*`, ...).

  Docs and skills: every command reads `npx autotel-cli <command>`, the package that has the `bin`. The `autotel-terminal` skill, README and `renderTerminal()` JSDoc show the `StreamingSpanProcessor` created before `init()` with its stream passed explicitly, plus the `import()` form a CommonJS app uses for the ESM-only package.

- Updated dependencies [a72aaef]
  - autotel@7.7.1

## 45.0.0

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0

## 44.0.2

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2

## 44.0.1

### Patch Changes

- Updated dependencies [cb05004]
  - autotel@7.6.1

## 44.0.0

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

## 43.0.0

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0

## 42.0.0

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0

## 41.0.0

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0

## 40.0.0

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0

## 39.0.0

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0

## 38.0.1

### Patch Changes

- Updated dependencies [4c859aa]
  - autotel@7.0.1

## 38.0.0

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0

## 37.0.0

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0

## 36.0.1

### Patch Changes

- Updated dependencies [b37813b]
  - autotel@6.4.1

## 36.0.0

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0

## 35.0.0

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0

## 34.0.1

### Patch Changes

- Updated dependencies [7bad202]
  - autotel@6.2.1

## 34.0.0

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

## 33.0.0

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0

## 32.0.0

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0

## 31.0.0

### Patch Changes

- Updated dependencies [9030f83]
  - autotel@5.0.0

## 30.0.0

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0

## 29.0.5

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5

## 29.0.4

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

- Updated dependencies [4b7ad78]
  - autotel@4.2.4

## 29.0.3

### Patch Changes

- Updated dependencies [830b6a4]
  - autotel@4.2.3

## 29.0.2

### Patch Changes

- Updated dependencies [0b1e332]
  - autotel@4.2.2

## 29.0.1

### Patch Changes

- Updated dependencies [38ae023]
  - autotel@4.2.1

## 29.0.0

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

## 28.0.0

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0

## 27.0.1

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

## 27.0.0

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0

## 26.0.0

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0

## 25.0.0

### Patch Changes

- Updated dependencies [47a69ac]
  - autotel@3.6.0

## 24.0.0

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

## 23.0.2

### Patch Changes

- Updated dependencies [bb9a1b7]
  - autotel@3.4.2

## 23.0.1

### Patch Changes

- Updated dependencies [ea2cb4a]
  - autotel@3.4.1

## 23.0.0

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0

## 22.0.1

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel@3.3.1

## 22.0.0

### Minor Changes

- 30a485b: ### autotel-web — W3C baggage propagation

  Add end-to-end business-context propagation via W3C baggage.

  New `setBaggage(record)` / `clearBaggage(key?)` runtime API and an `init({ baggage: { initial, allowedOrigins } })` config option let you attach context such as `tenant.id` that travels with every instrumented request as a W3C `baggage` header and is tagged onto every browser-recorded span. On the backend, autotel's `BaggageSpanProcessor` copies the entries onto server spans, so a single attribute (e.g. `tenant.id`) appears on browser and server spans across the whole trace — no more reading the tenant from request URLs in devtools.

  `setBaggage()` merges additively (matching Sentry `setTags` / Datadog `setGlobalContextProperty` ergonomics) and works for values known only at runtime (post-login, tenant switcher). Baggage injection is **fail-closed**: it is sent only to same-origin requests unless a destination is listed in `baggage.allowedOrigins`, and never travels wider than `traceparent` (inherits DNT/GPC/blocked-origin suppression), so customer-identifying values are not leaked to third-party origins. Covers both `fetch` and `XMLHttpRequest`.

  ### autotel-adapters — Express, Fastify, auto-emit

  Add Express and Fastify adapters and emit one canonical wide event per request by default across all adapters.

  `autotel-adapters/express` and `autotel-adapters/fastify` expose `withAutotel(handler, options)` and `useLogger(request)`, matching the existing Next, Nitro, and Cloudflare adapters. Each request opens a span, gets a request-scoped logger, and emits one canonical wide event when the handler settles.

  ```typescript
  import { withAutotel, useLogger } from 'autotel-adapters/express';

  app.get(
    '/orders',
    withAutotel((req, res) => {
      useLogger(req).set({ feature: 'checkout' });
      res.json({ ok: true });
    }),
  );
  ```

  The Express wrapper records thrown errors and forwards them to `next`; the Fastify wrapper records and rethrows for Fastify's error handling.

  **Behavior change:** `autoEmit` now defaults to `true` for every adapter, including the existing Next, Nitro, and Cloudflare wrappers. Each wrapped handler emits one wide event per request. Pass `{ autoEmit: false }` to restore the previous behavior of not emitting automatically.

  ### autotel — PII redaction, catalogs, LLM cost

  **Auto-enable PII redaction in production.** When `attributeRedactor` is left unset and the resolved environment is `production` (`config.environment` or `NODE_ENV`), `init()` now applies the `'default'` redaction preset. Span attributes are scrubbed of emails, phones, SSNs, credit cards, and sensitive keys before any exporter sees them. In non-production environments redaction stays off so local debugging shows real values.

  **Behavior change:** production telemetry that previously exported raw values now has PII redacted by default. Control it:
  - `init({ attributeRedactor: 'strict' })` — stronger preset, applied in every environment.
  - `init({ attributeRedactor: false })` — disable redaction entirely, even in production.
  - `AUTOTEL_REDACT_PII` env var — `off` disables, `default` / `strict` / `pci-dss` selects a preset, `on` forces the default preset on in any environment.

  Precedence: explicit config, then env var, then the production default. The `attributeRedactor` config field now also accepts `false`.

  **Typed error and audit catalogs:** `defineErrorCatalog()` and `defineAuditCatalog()`.

  Group related errors into one catalog and get a refactor-safe builder per code, with autocomplete at every call site and typed message parameters. Each builder produces a `StructuredError` carrying the entry's `message`, `status`, `code`, `why`, `fix`, and `link`; codes default to `${namespace}.${KEY}`.

  ```typescript
  import { defineErrorCatalog } from 'autotel';

  const billing = defineErrorCatalog('billing', {
    PAYMENT_DECLINED: {
      status: 402,
      message: 'Card declined',
      why: '...',
      fix: '...',
    },
    INSUFFICIENT_FUNDS: {
      status: 402,
      message: ({
        available,
        required,
      }: {
        available: number;
        required: number;
      }) => `Insufficient funds: $${available} of $${required}`,
    },
  });

  throw billing.PAYMENT_DECLINED({ cause: stripeError });
  throw billing.INSUFFICIENT_FUNDS({ available: 5, required: 100 });

  if (billing.PAYMENT_DECLINED.match(err)) {
    /* ... */
  }
  ```

  `defineAuditCatalog()` produces typed audit-action descriptors (`action`, `severity`, optional `message`). Helpers `isCatalogError()` and `getCatalogCode()` read the catalog code off any error.

  **Per-model LLM cost estimation:** `estimateLLMCost()`, `recordLLMCost()`, and a `MODEL_PRICING` table.

  Estimate the USD cost of an LLM call from its token usage and record it as the `gen_ai.usage.cost.usd` span attribute, pairing with the existing `gen_ai.client.cost.usd` metric bucket advice.

  ```typescript
  import { trace, recordLLMCost } from 'autotel';

  export const chat = trace((ctx) => async (prompt: string) => {
    const res = await client.messages.create({ model /* ... */ });
    recordLLMCost(ctx, model, {
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
    });
    return res;
  });
  ```

  `MODEL_PRICING` ships approximate public list prices for common OpenAI, Anthropic, and Gemini models; override or extend per call via `{ pricing }`. Versioned model ids resolve to a base entry by longest-prefix match, and cached input tokens are billed at `cachedInputPer1M` when provided.

  ### autotel-devtools — HTTP read-back and dual-stack loopback
  - **`GET /v1/traces`** returns the traces the receiver has actually captured (`{ traces, count }`), and **`DELETE /v1/traces`** clears captured telemetry. This lets integration/Playwright tests verify the collector _received_ spans by polling it over HTTP — instead of only asserting "the client tried to send", which a browser-level route intercept can fulfil before the request ever reaches a server.
  - **Dual-stack loopback:** when bound to a loopback host, the CLI and `createDevtools()` now listen on **both** `127.0.0.1` and `::1`, so a client connecting via `localhost` reaches the receiver regardless of how the OS resolves `localhost` (macOS prefers IPv6 `::1`). This removes a silent footgun where a dev-server proxy targeting `localhost` saw its spans vanish with no error against an IPv4-only receiver.
  - **Startup self-check:** the CLI prints every bound address, a `curl .../v1/traces` verification hint, and a warning (not a silent failure) if a loopback family can't be bound.
  - New README sections: "Behind a dev-server proxy" (the `pathRewrite` + `127.0.0.1` gotchas) and "Verifying ingestion in tests".

  ### autotel-subscribers — FileSubscriber

  Add `FileSubscriber` (`autotel-subscribers/file`): append tracked events to a file as newline-delimited JSON (NDJSON).

  Useful for AI agents, scripts, evals, and local debugging that want structured events on disk without a hosted backend. Query the file with `jq`, load it into a notebook, or feed it to an agent.

  ```typescript
  import { Event } from 'autotel/events';
  import { FileSubscriber } from 'autotel-subscribers/file';

  const events = new Event('worker', {
    subscribers: [new FileSubscriber({ path: './telemetry/events.ndjson' })],
  });
  ```

  Writes are serialized so concurrent events never interleave. Options: `pretty` for indented JSON, `mkdir` to create parent directories (default on), and `transform` to reshape or drop events before writing.

  ### autotel-terminal — dual-stack loopback

  Bind both loopback families and warn on partial binding.

  When bound to a loopback host, the receiver now listens on **both** `127.0.0.1` and `::1`, so a client (or dev-server proxy) connecting via `localhost` reaches it regardless of how the OS resolves `localhost` (macOS prefers IPv6 `::1`). Previously the CLI bound IPv4-only, so a `localhost` proxy could silently send spans into a black hole. The startup line now prints every bound address and warns (rather than failing silently) if a loopback family can't be bound. Added a README "Behind a dev-server proxy" section documenting the `pathRewrite` + `127.0.0.1` gotchas.

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0

## 21.0.0

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0

## 20.0.1

### Patch Changes

- Updated dependencies [3966db0]
  - autotel@3.1.1

## 20.0.0

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0

## 19.0.7

### Patch Changes

- Updated dependencies [ee60622]
  - autotel@3.0.7

## 19.0.6

### Patch Changes

- Updated dependencies [8d5d84d]
  - autotel@3.0.6

## 19.0.5

### Patch Changes

- 1a8bedd: Updated dependencies
- Updated dependencies [1a8bedd]
  - autotel@3.0.5

## 19.0.4

### Patch Changes

- Updated dependencies [3a21282]
  - autotel@3.0.4

## 19.0.3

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

## 19.0.2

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

## 19.0.1

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel@3.0.1

## 19.0.0

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0

## 18.0.3

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel@2.26.3

## 18.0.2

### Patch Changes

- Updated dependencies [abe7674]
  - autotel@2.26.2

## 18.0.1

### Patch Changes

- Updated dependencies [dc471ef]
  - autotel@2.26.1

## 18.0.0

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

## 17.0.9

### Patch Changes

- Updated dependencies [f4ac1c3]
  - autotel@2.25.5

## 17.0.8

### Patch Changes

- Updated dependencies [32e088f]
  - autotel@2.25.4

## 17.0.7

### Patch Changes

- 3a5b723: Added sampling options
- Updated dependencies [3a5b723]
  - autotel@2.25.3

## 17.0.6

### Patch Changes

- ca63151: Add JSON Render

## 17.0.5

### Patch Changes

- 23113bc: Updated terminal UI

## 17.0.4

### Patch Changes

- 4dd52c4: UI Enhancements

## 17.0.3

### Patch Changes

- e3f927c: Updated ui

## 17.0.2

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
  - autotel@2.25.2

## 17.0.1

### Patch Changes

- c6010e1: Improve package compatibility and tooling consistency across the monorepo.
  - Add CommonJS build output/exports where missing (including `autotel` entrypoints and backend/MCP package builds) to improve `require()` interoperability.
  - Roll forward shared dependency versions across affected packages/apps to keep examples and libraries aligned on the same toolchain.

- Updated dependencies [c6010e1]
  - autotel@2.25.1

## 17.0.0

### Minor Changes

- 04c370a: This release rolls out a monorepo-wide refresh across the Autotel package family with coordinated minor updates.

  Highlights:
  - Align package internals and workspace metadata for the next release wave.
  - Improve reliability of test and quality workflows used across packages.
  - Keep package behavior and public APIs consistent while shipping incremental enhancements across the ecosystem.

### Patch Changes

- Updated dependencies [04c370a]
  - autotel@2.25.0

## 16.0.1

### Patch Changes

- 3438fe4: Fix snapshot recording mode and keyboard navigation
  - Fix stale closure: add `recording` to useEffect dependency arrays for log and span listeners so snapshot mode actually activates
  - Fix unreachable auto-stop: check record limit before truncating to maxSpans so recording auto-pauses at 200 events
  - Fix keyboard navigation: add arrow-key handling for service-summary and errors views

- Updated dependencies [3438fe4]
  - autotel@2.24.1

## 16.0.0

### Patch Changes

- Updated dependencies [88b4eab]
- Updated dependencies [88b4eab]
  - autotel@2.24.0

## 15.0.1

### Patch Changes

- 65b2fc9: - Bug fixes and dependency updates across packages.
  - example-vitest: API tests use a random port (when `API_BASE_URL`/`PORT` unset) to avoid EADDRINUSE on port 3000.
- Updated dependencies [65b2fc9]
  - autotel@2.23.1

## 15.0.0

### Patch Changes

- Updated dependencies [eb28f60]
- Updated dependencies [f772504]
  - autotel@2.23.0

## 14.0.0

### Minor Changes

- 1155c72: - **autotel-backends**: Add Grafana backend; export and type updates.
  - **autotel, autotel-\***: Dependency bumps, docs/comment updates, and version alignment across the monorepo.

### Patch Changes

- Updated dependencies [1155c72]
  - autotel@2.22.0

## 13.0.0

### Minor Changes

- c710c71: Add option to hide free/busy times (or selected attributes) in console export and related exporters.

### Patch Changes

- Updated dependencies [c710c71]
  - autotel@2.21.0

## 12.0.0

### Patch Changes

- Updated dependencies [6b67787]
  - autotel@2.20.0

## 11.0.0

### Minor Changes

- d1bd8cd: - **autotel-sentry**: README updates : clarify Sentry SDK + OTel scenario, link to Sentry OTLP docs, note that Sentry ingestion request spans are not sent, fix `SentrySpanProcessor` backtick typo, add spec-volatility note.
  - **autotel-backends**: Preserve caught error in Google Cloud config : attach original error as `cause` when throwing the user-facing error so the `preserve-caught-error` lint rule is satisfied.

### Patch Changes

- Updated dependencies [d1bd8cd]
  - autotel@2.19.0

## 10.0.1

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

## 10.0.0

### Minor Changes

- 23ed022: - **autotel-plugins**: Add BigQuery and Kafka plugins.
  - **BigQuery**: OpenTelemetry instrumentation for `@google-cloud/bigquery` (query, insert, load, copy, extract, job tracking; optional query sanitization and GCP semantic attributes). No official OTel support; optional peer dependency.
  - **Kafka**: Composition layer for use with `@opentelemetry/instrumentation-kafkajs`: processing span wrapper with context mode (inherit/link/none), batch lineage for fan-in trace correlation, and correlation ID policy. Re-exports messaging constants and helpers from `common/constants`.
    Kafka plugin EDA enhancements : add `withProducerSpan` and `injectTraceHeaders` for PRODUCER semantics, processing-span context mode, batch lineage attributes, and correlation ID header support.
  - **autotel**: Version alignment with autotel-plugins.
  - **autotel-terminal**: Terminal trace viewer updates : README and setup docs, internal refactor (lib/), and CHANGELOG.

### Patch Changes

- Updated dependencies [23ed022]
  - autotel@2.18.0

## 9.0.0

### Minor Changes

- **Trace-first UI** : Group spans by trace; "Recent traces" list with root span name, duration, short trace ID, relative time; error badge when any span in the trace failed. Enter opens a trace to show its span tree (ASCII parent/child); Esc goes back. Toggle with `t` between trace view and flat span list.
- **Search and filter** : Press `/` to filter by span name; type to narrow. Combines with existing error-only filter (`e`).
- **Empty state and help** : Friendly empty message when no traces yet; `?` toggles help overlay with all shortcuts.
- **Relative time and error prominence** : "just now" / "2s ago" / "1m ago" next to traces/spans; "new error" indicator when a failed span appears.
- **Waterfall** : For the selected trace, details panel shows a simple duration waterfall (one row per span, horizontal bar by duration, indented by depth).
- **autotel attribute hints** : In span details, key attributes (`http.route`, `db.operation`, `code.function`, etc.) are shown first, then the rest.
- **Performance** : Throttled span updates to avoid UI jank when many spans arrive quickly.
- **Testing** : Pure logic in `src/lib/trace-model.ts` and `src/lib/format.ts` with unit tests; trace map, tree, filter, stats, relative time, waterfall sort.

### Patch Changes

- Updated dependencies [e62eb75]
  - autotel@2.17.0

## 8.0.0

### Patch Changes

- Updated dependencies [8a6769a]
  - autotel@2.16.0

## 7.0.0

### Minor Changes

- c68a580: - **autotel**: Add correlation ID support for event-driven observability (stable join key across events, logs, and spans via AsyncLocalStorage; optional baggage propagation). Add events configuration for `init()`: `includeTraceContext`, `traceUrl`, and baggage enrichment with allow/deny and transforms. Event queue and event subscriber now attach correlation ID and trace context to events. New `autotel/correlation-id` and `autotel/events-config` types used internally; init accepts `events` option.
  - **autotel-subscribers**: EventSubscriber base class and adapters (PostHog, Mixpanel, Amplitude) updated to use `autotel/event-subscriber` types and AutotelEventContext; graceful shutdown and payload normalization aligned with new event context and correlation ID.
  - **autotel-edge**, **autotel-cloudflare**, **autotel-aws**, **autotel-backends**, **autotel-tanstack**, **autotel-terminal**, **autotel-plugins**, **autotel-cli**, **autotel-mcp**, **autotel-web**: Version bumps for compatibility with autotel core.

### Patch Changes

- Updated dependencies [c68a580]
  - autotel@2.15.0

## 6.0.2

### Patch Changes

- Updated dependencies [78202aa]
  - autotel@2.14.2

## 6.0.1

### Patch Changes

- acfd0de: Add comprehensive test coverage for Datadog backend configuration, including validation, direct cloud ingestion, agent mode, and OTLP logs export functionality.
- Updated dependencies [acfd0de]
  - autotel@2.14.1

## 6.0.0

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

## 5.0.0

### Minor Changes

- 8256dac: Add comprehensive awaitly integration example demonstrating workflow instrumentation with autotel OpenTelemetry. The new `awaitly-example` app showcases successful workflows, error handling, decision tracking, cache behavior, and visualization features. Updated prettier to 3.8.1 across all packages.

### Patch Changes

- Updated dependencies [8256dac]
  - autotel@2.13.0

## 4.0.1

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

## 4.0.0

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

## 3.0.0

### Patch Changes

- Updated dependencies [92206af]
  - autotel@2.11.0

## 2.1.0

### Minor Changes

- 723c889: ### autotel-terminal
  - Improve keyboard input handling with stdin detection for better compatibility in non-TTY environments
  - Add unique React keys to prevent rendering conflicts when spans have duplicate IDs
  - Gracefully handle environments where raw mode is not supported

  ### autotel-cloudflare
  - Update `@cloudflare/workers-types` dependency to latest version

  ### autotel-subscribers
  - Update `@cloudflare/workers-types` dependency to latest version

## 2.0.0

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

## 2.0.0

### Patch Changes

- Updated dependencies [86ae1a8]
  - autotel@2.10.0
