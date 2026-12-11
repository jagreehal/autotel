# autotel-effect

## 9.2.3

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 9.2.2

### Patch Changes

- 4cdaa1e: Set minimum supported autotel peer versions for MCP instrumentation, Skybridge, Effect, EventCatalog, and the express-zod-api adapter. Preserve these ranges during Changesets releases and check the release configuration.

## 9.2.1

### Patch Changes

- a0e8d66: Telemetry follows the OpenTelemetry GenAI semantic conventions v0.1.0 and their pending changes, MCP included.

  - `autotel-genai`: each operation records its own duration metric (`gen_ai.client.inference.duration`, `gen_ai.client.embeddings.duration`, `gen_ai.invoke_agent.duration`, `gen_ai.execute_tool.duration`, `gen_ai.retrieval.duration`) with the spec's bucket boundaries. Token counts go to `gen_ai.client.inference.operation.input_tokens` / `output_tokens` and `gen_ai.client.embeddings.operation.input_tokens`, recorded for failed calls too, in place of `gen_ai.client.token.usage`. Streaming timings move to `gen_ai.client.inference.*`. Workflows run as `invoke_agent` spans named by `gen_ai.agent.name`, and only the outermost invocation carries `gen_ai.agent.invocation.root`, including when a tool makes its own AI SDK call. Through `subscribeAiTelemetry`, that nested call's spans sit under the tool span. Inference spans are CLIENT, exception events are named per operation, `gen_ai.request.service_tier` / `gen_ai.response.service_tier` are recorded, `mistral` and `ollama` are provider values, and an aborted AI SDK call finishes as `interrupted`.
  - `autotel-builtin-ai`: spans follow the GenAI name templates (`generate_content`, `embeddings {model}`, `invoke_agent`) as CLIENT spans on `gen_ai.client.inference.duration` and `gen_ai.client.embeddings.duration`; a cancelled call finishes as `interrupted`. A tool error result records `error.type` `_OTHER` with ERROR status, and its result under capture. Message roles come only from the API. `gen_ai.tool.description` is always recorded, `gen_ai.tool.definitions` sits on agent and inference spans, and detection timings use `builtin_ai.detect.duration`.
  - `autotel-genai` observers (`autotelTelemetry`, `subscribeAiTelemetry`, LangChain, Mastra) record the per-operation metrics and the five `gen_ai.client.inference.usage.*` counters, set `error.type` on failures, and leave a model call inside `traceGenAI` to the wrapper so nothing is measured twice. `gen_ai.agent.name` is only the agent's own name (AI SDK `functionId`, LangChain run name), so an unnamed agent span is `invoke_agent`. Provider-executed tools map to `server_tool_call` / `server_tool_call_response`, input roles are kept as supplied, AI SDK chat spans carry `gen_ai.tool.definitions` under content capture, a tool error result records `error.type` `_OTHER` (`recordGenAiErrorResult` for `traceGenAI`), `time_to_first_chunk` carries the service tier only when known by the first chunk (`firstChunkServiceTier`), and a remote invocation records `gen_ai.client.invoke_agent.duration`.
  - `autotel-mcp-instrumentation`: spans and duration metrics record the JSON-RPC error code on `rpc.status_code` and as `error.type`, with the HTTP status as the client's fallback. Server spans treat parse, invalid-request, method-not-found, invalid-params and resource-not-found responses as caller errors (status UNSET, no `error.type`). An `isError` tool result records `error.type` `_OTHER`, and duration histograms use the spec's buckets. Peers: `autotel >=3.0.0`, `autotel-edge >=7.2.0`.
  - `autotel-mcp` and `autotel-cli`: LLM analytics and trace filters read `gen_ai.provider.name`, then `gen_ai.system`. The provider filter is `genAiProvider` in the MCP tools and `--gen-ai-provider` in `autotel investigate llm` and `query traces`. The Grafana LLM dashboard queries the new metric names.
  - `autotel-devtools`: the GenAI view reads `gen_ai.request.service_tier` / `gen_ai.response.service_tier` (`extras.serviceTier`) and shows Mistral spans as `mistral`.
  - `autotel-webmcp` and `autotel-skybridge`: a tool result that reports an error records `error.type` `_OTHER`, and WebMCP sets ERROR status through `SpanApi.setStatus`. `autotel-web`'s full-mode span handle gains `setStatus`. `autotel-skybridge` peers on `autotel >=3.0.0`.
  - `autotel`: `subscribeTracingChannel(name, handlers, scope)` hands each traced operation the scope it started inside.
  - `autotel-edge`: `ctx.recordError(cause)`, matching `autotel`, sets ERROR status, `error.type` and the exception, takes any value a `catch` receives, and never throws. `error.type` names the class (`PaymentDeclined`), on spans and on execution log lines.
  - Peer dependencies on autotel packages declare the first version with every API each package uses: `autotel-effect` `autotel >=2.23.0`, `autotel-eventcatalog` `autotel-subscribers >=32.1.0`, `autotel-map-express-zod-api` `autotel-cli >=1.2.0`.

- Updated dependencies [a0e8d66]
  - autotel@9.10.0

## 9.2.0

### Minor Changes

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

## 9.1.0

### Minor Changes

- 80a7f9a: Server events and spans join the visitor's PostHog session.

  - `autotel`: `track()` copies baggage allowed by `events.enrichFromBaggage`, as `Event` does.
  - `autotel-posthog`: `PostHogSubscriber` sends `session.id` as `$session_id`. An event with no user id goes out personless under its session id, or a fresh UUID, so userless events keep separate profiles. `captureException()` without a `distinctId` does the same. Trace and session ids in their exact shape skip value-pattern redaction; `redactPaths` covers every field.
  - `autotel-effect`: `webHandler` wraps `HttpRouter.toWebHandler` for Vercel and Lambda. It activates the request's baggage from the server span down, gives handlers `WaitUntil` for work after the response, and flushes spans through the platform's `waitUntil`, or before returning on Lambda. `baggageMiddleware` does the baggage half for `HttpRouter.serve`, and `runtime()` builds a `ManagedRuntime` for effects started from Promise-based callbacks.

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0

## 9.0.0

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

## 8.0.0

### Major Changes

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

### Patch Changes

- Updated dependencies [615995a]
  - autotel@8.4.1

## 7.1.1

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2

## 7.1.0

### Minor Changes

- 32cf958: Issues for every autotel runtime: failures group into issues you can triage, resolve and hand to a coding agent.

  - **Signals.** `console.error(err)` inside a span records a handled exception (`captureConsoleErrors`). A log line repeated past `logFloodThreshold` in one invocation records `autotel.LogFlood`, and a Durable Object alarm running in a loop records `autotel.RunawayAlarm` (`runawayAlarm`).
  - **autotel-devtools.** Groups thrown and handled exceptions, 5xx responses, error logs and detector reports into issues with status (active, resolved, ignored), counts, trend, versions and affected users. Automations send an issue after N occurrences or when it returns after a quiet period, to a signed webhook, a Claude Code routine, Cursor, Devin, Slack or PagerDuty, with retries and run history. Stack traces map back to source through local bundle maps or `AUTOTEL_DEVTOOLS_SOURCEMAPS`. New exports: `autotel-devtools/issues` and `autotel-devtools/sourcemaps`.
  - **autotel-mcp.** `list_issues` and `get_issue` use the same fingerprint as devtools and read its stored status. The collector, Tempo and Jaeger backends keep exception events, and `AUTOTEL_ISSUES_DESTINATION` sends issues from any backend, with persisted state.
  - **Cloudflare.** Native tracing uses the span methods the runtime provides, nests spans from Durable Objects, Workflows and entrypoints, and writes the handler body to the invocation's root span, so Workers Issues shows `user.id` and request context. `autotel-cloudflare/tail` observes Workers with no SDK through a Tail Worker.
  - **autotel-effect.** Supports Effect 4.0.0.

  **Migrating (autotel-devtools):** call `aggregator.addTrace(trace)` in place of `addErrorsFromTrace(trace)`, and `aggregator.add(occurrence)` with the `Occurrence` type from `autotel-devtools/issues` in place of `addError()`. `ErrorGroup` gains a `source` field.

  **Migrating (autotel-edge):** `ensureGlobalContextManager()` returns `void`; read the active context from `@opentelemetry/api` instead.

### Patch Changes

- Updated dependencies [32cf958]
- Updated dependencies [4b9125f]
  - autotel@7.10.0

## 7.0.0

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0

## 6.0.0

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0

## 5.0.2

### Patch Changes

- f039b65: `Effect.withLogSpan` durations reach the log record as `logSpan.<label>` in milliseconds, and the record's timestamp comes from the fiber's clock.

## 5.0.1

### Patch Changes

- 1265f07: Document that `Data.TaggedError` must carry its detail in a `message` prop for failed `withSpan` spans to record a real `exception.message`.

## 5.0.0

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0

## 4.1.0

### Minor Changes

- dfacb4d: Connect a trace to the things around it — the test that produced it, the effect that ran inside it, the search that finds it, and the product that prices it.

  **`autotel-web`** — `traceparent` goes to same-origin destinations and to the cross-origin APIs named in a new top-level `propagateTo`, the same default full mode has always used (`initFull` takes the same field). Browser spans are recorded whether or not the header goes out, so a cross-origin call keeps its timing, status and errors. `privacy` keeps DNT, GPC and `blockedOrigins`, each of which only subtracts; `privacy.allowedOrigins` still works and is deprecated in favour of `propagateTo`. A host named in `baggage.allowedOrigins` propagates too. `init()` also runs in a window with no `XMLHttpRequest`.

  ```ts
  init({ service: 'my-spa', propagateTo: ['api.myapp.com'] });
  ```

  **`autotel-effect`** — new `withAutotel(effect)`. `Effect.runPromise(withAutotel(program))` hands Effect the autotel span active around the run, so `Effect.withSpan` lands in that request's trace. The span is read when the effect runs, so a program built once at startup still joins the request it runs inside.

  **`autotel-genai`** — hosted model ids price as the model they name, so Bedrock, Vertex and cross-region inference profiles (`eu.anthropic.claude-...`) resolve against the built-in table. `createGenAiObserver({ pricing })` and `autotelTelemetry({ pricing })` take your own rates once, merged over it.

  **`autotel-backends`** — `createDatadogConfig` sends `dd-otlp-source: llmobs` on direct ingestion, so `gen_ai.*` spans reach Agent Observability with model, provider, usage and cost mapped from the canonical conventions. `llmobs: false` sends only the API key.

  **`autotel-vitest`, `autotel-playwright`** — each test carries an `otel-trace` annotation so the report links to its trace, and the reporters put the recorded browser trace, video and screenshot paths onto the test span.

  **`autotel-devtools`** — free-text search matches attribute values as well as span name, service and trace id, on traces and logs, as the viewer displays them and including array elements. Search by key with `key = value`. Preflights are answered with the headers they ask for.

  **`autotel-subscribers`** — `PostHogSubscriber` resolves from the package root and `autotel-subscribers/posthog`, deprecated and naming its home in `autotel-posthog/subscriber`.

## 4.0.1

### Patch Changes

- ec24ab1: Carry rich values onto the attributes autotel emits.

  A `Map` now flattens to dot-notation keys the way a nested object does, and a `Set` is read as the array it carries. This holds across every path that turns a value into an attribute — `flattenToAttributes`, `flattenMetadata`, `toAttributeValue`, and the edge execution logger — so the same input gives the same attributes wherever it is attached: structured error details, request logger fields, execution log lines, and spans.

  `Effect.annotateLogs` values flow through the same helper, so an exported log record carries the shape the rest of autotel emits: nested objects as dot-notation keys, a `Date` as an ISO string, an `Error` as its message. The log severity mapping comes from `@effect/opentelemetry` rather than a local copy.

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2

## 4.0.0

### Major Changes

- 3926832: Draw the event catalog by what the runtime actually did, and bridge Effect logs.

  **`autotel-eventcatalog`** gains a `map` command that renders the catalog topology as one self-contained HTML file, with every edge labelled by the evidence behind it:

  ```bash
  autotel-eventcatalog map --snapshot snap.json --catalog ./catalog --output map.html
  ```

  - **observed** — a real `track()` call crossed it, stroke weight scaled to volume
  - **declared, never seen** — the catalog says it happens and this run never saw it
  - **ran, not in the catalog** — it happened and nobody wrote it down
  - **consumer asserted** — the event fired; its delivery is a claim from the catalog

  Three modes: `static` (commit it and read it in a PR), `replay` (markers move at a rate drawn from observed counts), and `live` (`--live-url`, and a marker crosses an edge the moment that event fires). Motion is reserved for evidence, so a declared-but-never-seen edge stays still in every mode.

  The map and the drift report pair a rename together as one finding, while still listing both sides. `buildLiveMap()` and `renderLiveMapHtml()` are exported for building your own view, and `normaliseEventId()` is now public so callers can match dotted `track()` names to PascalCase catalog ids the same way the drift report does. The live page is covered by browser tests (`pnpm test:browser`) driving the real artifact in Chromium.

  **`autotel-subscribers`**: `ArchitectureSnapshotSubscriber` now records `sources` on each observation — one entry per distinct `(producer, channel)` pair, with that pair's own count and first/last-seen — so two services publishing the same event name each keep their own traffic. Additive and sorted, so existing readers are unaffected and a committed snapshot stays byte-stable.

  **`autotel-effect`**: `layer()` now bridges logs as well as spans, from the same single call.

  ```typescript
  const AutotelEffect = layer({ serviceName: 'my-api' }); // spans + logs
  ```

  `Effect.log*` is emitted as an OpenTelemetry log record — reaching any OTLP log backend, autotel-devtools included — plus a trace-correlated structured line on stdout, so a log written inside `Effect.withSpan` carries that span's trace and span ids. `Effect.annotateLogs` values become attributes, and an `Error` or `Cause` is reported as `err` with its stack.

  **Breaking:** `Effect.log*` previously went to Effect's console logger and stayed there. Pass `logs: false` to keep `layer()` bridging spans only, or an options object (`level`, `pretty`, `mergeWithExisting`, `console`) to configure the logger. `loggerLayer()` is exported for the case where something else owns the tracer.

## 3.0.0

### Patch Changes

- Updated dependencies [10c3f93]
  - autotel@7.6.0

## 2.0.0

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0

## 1.0.0

### Minor Changes

- 29546bf: New package: bridge autotel and Effect v4.

  `layer({ serviceName })` provides Effect's `Tracer` from the global
  OpenTelemetry provider that `autotel.init()` registers, so `Effect.withSpan`
  spans export through autotel and nest under its HTTP and fetch spans. Wraps
  `@effect/opentelemetry`'s `OtelTracer.layerGlobal` with the `Resource` it
  requires — the wiring every Effect app was otherwise copying, including the v4
  subpath imports and the `--import` init ordering.

  Effect v4 only; autotel owns export, `@effect/opentelemetry` owns the tracer.

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0
