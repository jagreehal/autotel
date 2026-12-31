# autotel-mcp

## 30.1.3

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0
  - autotel-db@0.1.3
  - autotel-mcp-instrumentation@63.2.0

## 30.1.2

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel-mcp-instrumentation@63.2.0
  - autotel@9.15.0
  - autotel-db@0.1.3

## 30.1.1

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0
  - autotel-mcp-instrumentation@63.1.0
  - autotel-db@0.1.3

## 30.1.0

### Minor Changes

- 249e7af: See how each tool on your MCP server performs, and trace autotel-mcp itself.

  - `mcp_sessions` returns `tools`: calls, error rate, failure categories, p50/p95/p99, result size and repeated calls for each tool, slowest first.
  - Calls that run as background tasks take their outcome and duration from `tasks/get`. Sessions with an open task have the new outcome `running`.
  - `--self-trace <url>` (or `AUTOTEL_SELF_TRACE_ENDPOINT`) sends a span for each tool call autotel-mcp answers, joined to the caller's trace. Arguments and results stay private.
  - Tools set `isError: true` and use the standard error body when a call fails or finds no match.
  - `createApp` accepts `wrapServer`, to instrument each server before its tools register.

### Patch Changes

- 0fb912a: Run your app with the receiver, see Web Vitals, and read what happened around an error.

  - `autotel-devtools run -- <command>` starts the receiver and your app together, points `OTEL_EXPORTER_OTLP_*` at it, and exits with the app's code. Add `--verify` to exit 1 when no telemetry arrives, and `--timeout <seconds>` to check a server: it stops the app and passes at the first telemetry.
  - The full viewer has a Web Vitals tab: LCP, INP, CLS, FCP and TTFB per page, with the element, resource and timings behind each visit.
  - An open error shows the source line that threw, a link to your editor (now including Zed), the user's steps and the request's logs. "Copy for AI" copies it as a prompt for a coding agent.
  - Issues sent to Slack, webhooks and agents carry the failing request's own steps and logs, oldest first.
  - Log events without a body show their event name.
  - The `debug-missing-spans` skill that `autotel-mcp` serves uses `autotel-devtools run --verify` to check that telemetry leaves the app.

- e9024e8: Lambda invocations that time out leave a span, security signals say what they saw, and the MCP manifest digest covers the whole definition.

  - **`autotel-aws`**: 500 ms before the Lambda timeout, a running handler's span is ended as an error (`lambda.near_timeout: true`) and exported. Set `timeoutMargin` to change the margin, or `false` to turn it off.
  - **`autotel`**: `flush()` exports ended spans at once, runs overlapping flushes in turn and delivers events to each subscriber independently. New: `forceKeep(span)`, `keepMarkedSpans(sampler)`, `withEnvParent(context)` and `getContextSpan(ctx)`.
  - **`autotel-audit`**: new security outcome `detected`, for a signal that was observed.
  - **`autotel-genai`** (breaking): plan-risk, sequence, shared-channel and honey-token events have the outcome `detected`. Update alerts and type comparisons that use `denied` or `blocked`.
  - **`autotel-mcp-instrumentation`** (breaking): bridged security events have the outcome `detected`; upgrade `autotel-audit` with it. `mcp.security.manifest.digest` covers titles, schemas, annotations and metadata, and follows `update()`. Every digest changes once, so record new baselines. Classifiers and parameter budgets read Zod parameter descriptions.
  - **`autotel-plugins`**: `instrumentBigQuery` supports callbacks and promises on every wrapped method, traces `createQueryStream()` until the read ends, and keeps strings and comments out of query summaries.
  - **`autotel-mcp`**: the published debugging skill covers Lambda timeouts.

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0
  - autotel-mcp-instrumentation@63.0.0
  - autotel-db@0.1.3

## 30.0.2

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

- autotel-db@0.1.3

## 30.0.1

### Patch Changes

- a3a94a0: `createGlobalSetup()` now initializes autotel in every Playwright worker as well as the runner, so fixture spans reach your backend with a single `globalSetup` file. Workers receive the plain-data options (`service`, `endpoint`, `headers`, `resourceAttributes`, `sampling` and similar) and flush their spans when they finish. A worker that already ran `init()` keeps its own provider.

  The autotel-mcp skill now covers reading traces from a running autotel-devtools receiver.

## 30.0.0

The npm name `autotel-mcp` already holds versions 2.0.0 to 29.0.1 from its earlier history, so this release continues from 30.0.0. It contains the 2.0.0 and 2.0.1 changes below, which first reach npm here. `autotel-cli` depends on this version.

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.
- Updated dependencies [7fce0e6]
  - autotel-db@0.1.3

## 2.0.0

### Major Changes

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

### Patch Changes

- autotel-db@0.1.2

## 1.4.1

### Patch Changes

- 1042138: autotel-tanstack: request spans have kind `SERVER`. When the client closes the connection before the response finishes, the span gets `tanstack.request.aborted: true` and records no error.

  autotel-mcp: `discover_trace_fields` and `discover_log_fields` match plain search text anywhere in a field name, so `flags` finds `flags.cache`. `*` and `?` still match the whole name.

## 1.4.0

### Minor Changes

- 3639ef1: Feature flag decisions, coding-agent history and `autotel map` adapters.

  - **Feature flags.** `posthogCompatibility()` stores named flags as passive `posthog.feature_flags` JSON and emits no evaluations; you record decisions with `recordFeatureFlag`. `autotel-posthog/feature-flags` records the answers a server snapshot already holds, keeping `false`, unavailable results and SDK errors, with no extra PostHog call. Devtools (`GET /api/analysis/flags`, Compare tab) and autotel-mcp (`compare_feature_flags`) group evaluation logs by flag and answer, join each to the span that made it, and report a missing outcome as unknown. Span detail shows each decision. `autotel` omits an undefined evaluation value. PostHog baselines move to posthog-js 1.456.6 and posthog-node 6.3.0.
  - **Flagged replies.** With `--log-prompts`, `flagResponse` checks each `assistant_response` for overselling, justifying shortcuts, deflecting blame, avoiding work and faking understanding. A success claim with no shell command run for its prompt is `unbacked`. The Agents tab lists flagged replies per session.
  - **Side calls.** `query_source` separates the requests Claude Code makes for itself (title, suggestions, summaries, compaction). They count in session totals, `rollup.sideCalls` and `byQuerySource`, and stay out of `byPrompt`.
  - **What a request added.** A whole request body yields `request.added`: the prompt, `<system-reminder>` blocks, hook output and tool results since the last reply. `requestChanges` names a system-prompt or tool change between two requests. The billing-header block no longer counts toward `systemChars`.
  - **History search.** `searchSessions` finds sessions by prompt, reply, tool input and error text. Devtools serves it at `GET /api/agents/sessions`; autotel-mcp exposes it as `agent_sessions`. `autotel-devtools claude --log-prompts` also sets `OTEL_LOG_TOOL_DETAILS`.
  - **Map adapters.** Name an adapter in package.json (`"autotel": { "map": { "adapter", "options" } }`) or pass `--adapter`. Adapters implement `MapAdapter` from `autotel-cli/adapter`. The `context` check counts `requestCtx.setAttribute(s)` imported from autotel.
  - **New package `autotel-map-express-zod-api`** maps express-zod-api's `Routing` object: nested paths, method keys, method arrays, inline and imported endpoints, and spreads or calls into route functions. Options: `routing { file, export }`, `ambient`, `ignore`.

### Patch Changes

- autotel-db@0.1.2

## 1.3.0

### Minor Changes

- 0a94ff4: `autotel map` runs as a CI ratchet on its own:

  - `--check` fails the run when the committed `autotel.map.json` no longer matches the code. It compares findings only, so moving a handler or the lines around it leaves the map current. It never writes the map.
  - `--require-trace-on-new` fails a `--baseline` run when a new entry point's `trace` check fails. Exempt routes and waived checks don't count. `--format github` reports each one as an error annotation.
  - `--baseline` follows a handler moved to another file by its method and path, so the move compares with the route it was.

  In CI: `autotel map --check --baseline git:origin/main --require-trace-on-new`.

  autotel-mcp adds `import_traces`. It loads an OTLP file from a CI run into the built-in collector, so `get_trace` and the other tools read its spans. It takes what a Collector's `file` exporter writes: JSON, JSON lines or length-prefixed protobuf (`format: proto`). The tool reads files on the server's machine, so only the stdio transport registers it.

## 1.2.1

### Patch Changes

- 9ac5828: Query plans over postgres.js, semantic conventions 1.45, and the current OpenTelemetry JS releases.

  **autotel-drizzle**

  - `explain` captures plans when drizzle runs on postgres.js. Raw SQL goes through `sql.unsafe()`, and statements inside `db.transaction()` get their plan from a connection reserved with `sql.reserve()`, inside a rolled-back transaction with a lock timeout.
  - An integration suite runs drizzle over postgres.js and node-postgres against a real server: `POSTGRES_TEST_URL=postgres://... pnpm test:integration`.

  **autotel-aws**

  - Lambda spans carry the invocation ID as `faas.invocation.id`, the name semantic conventions 1.45 uses. Queries that read `faas.invocation_id` need the new name.

  **Dependencies**

  - OpenTelemetry JS SDK 3.1.1, the 0.301.2 experimental packages, `@opentelemetry/semantic-conventions` 1.45.0, `@opentelemetry/auto-instrumentations-node` 0.83.1.

- autotel-db@0.1.2

## 1.2.0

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

- autotel-db@0.1.2

## 1.1.2

### Patch Changes

- fb75d1c: Filter a large devtools history by service or duration in milliseconds. On 3,753 traces, `what_changed` for one service answers in under two seconds.

  **autotel-devtools**

  - Trace queries seek to their page by start time and look spans up through new `(trace_id, service)` and `(trace_id, duration)` indexes. A `--db` file gains them when devtools opens it; allow 20% headroom under `--db-max-size`.
  - Spans that tie on start time or duration keep the order they arrived in.

  **autotel-mcp**

  - Span searches send devtools the end of their window. autotel-mcp filters a window with an infinite end itself, and accepts relative times that resolve to a finite timestamp.

## 1.1.1

### Patch Changes

- Updated dependencies [571b886]
  - autotel-db@0.1.2

## 1.1.0

### Minor Changes

- 3907460: Follow a feature flag across services, receive telemetry as MCP Events, and rely on every baggage write.

  **autotel**

  - `autotel/feature-flags` adds `featureFlagBaggage()` and `featureFlagBaggageProvider()`. Evaluate flags once at the edge, carry the answers in W3C baggage, and read them downstream through OpenFeature, so every service in a request sees the same variant during a rollout. Downstream evaluations record `reason: cached` with the edge's `feature_flag.version`. The edge replaces inbound flag baggage, so a client cannot choose its own variant.
  - `ctx.setBaggage()` keeps a child operation's write for the rest of the request and honours a `context.with()` override inside its callback. Inside an autotel trace a write lasts for the request; inside another OpenTelemetry scope, such as an auto-instrumented request, it lasts for that scope; at the root autotel writes nothing. `@Trace()` methods open their own scope. Lone surrogates become U+FFFD, so the propagator encodes every entry.
  - `createSafeBaggageSchema()` and `BusinessBaggage` write through the same path, so `set()`, `setValue()`, `fromHeaders()` and `clear()` change what the request reads and sends. `fromHeaders()` imports only the header's values and keeps a hash the sender made, so a hashed ID stays the same at every hop. `maxTotalSize` (default and maximum 8192) counts the outgoing `baggage` header in bytes, the way OpenTelemetry sends it. The schema keeps the most writes of a batch that the propagator will send and reports the rest to `onError` as `size`; a write outside any scope reports `no_trace`. Reads fall back to a field's `defaultValue`, and a write never throws.

  **autotel-mcp**

  - Telemetry as MCP Events (SEP-3415) through `events/list` and `events/poll`: `autotel.issue.opened` for an error seen for the first time, and `autotel.deploy.detected` for a new `service.version` or a rollback, with error rate and p95 before and after. Cursors replay up to 24 hours and trail now by two minutes, so late-indexed records arrive. `maxAgeMs` bounds replay, and a skipped range or capped sample sets `truncated: true`. Event ids stay stable, so you can drop duplicates. Poll every 60 seconds, or every 5 minutes on Datadog. Payloads carry no error text; fetch it with `get_issue`.
  - `what_changed` reports `flagChanges`: each `feature_flag.version` change per service, with error rate and p95 before and after. It confirms a rollback after three spans in a row of the earlier version, and each change carries `confirmedAtUnixMs`. It splits a full quarter of its sample once more so a burst keeps both sides of a change (except on Datadog, to stay within its spans budget), and it says when its sample was capped.

  **autotel-mcp-instrumentation**

  - Traces MCP Events on both ends with no Events API in the SDK. Server handlers for `events/list`, `events/poll`, `events/subscribe` and `events/unsubscribe` get `{method} {event name}` spans; a poll records `mcp.event.count`, `mcp.event.truncated` and `mcp.event.has_more`. Each pushed occurrence gets a `send {event name}` producer span that writes its trace context into the occurrence's `_meta`.
  - On the client, `request()` traces the same methods, a `notifications/events/event` handler runs in a `process {event name}` consumer span, and `processEvent(event, react, { delivery })` does the same for polled and webhook occurrences.
  - Metrics `mcp.server.event.delivered`, `mcp.client.event.received`, `mcp.client.event.lag`, `mcp.client.event.gaps` and `mcp.client.event.subscription.terminated`, and attributes `mcp.event.name`, `mcp.event.id` and `mcp.event.delivery`. Spans and metrics record no payloads, and no metric carries an event id.

  **autotel-devtools**

  - Compare leaves out the fields its queries filter on, with the whole failure family when one of them is, and lists them as `ignoredFields`. Its picker offers feature flags beside experiments: pick a flag and a variant to compare against the others.

### Patch Changes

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

- autotel-db@0.1.1

## 0.15.0

### Minor Changes

- 5ddddca: OTLP/protobuf and gzip on both receivers, plus Jaeger 2.22 support.

  - autotel-mcp's collector accepts OTLP/protobuf, answers a protobuf request in protobuf and returns a 400 for a malformed body.
  - autotel-mcp's collector stores histogram, exponential histogram and summary points as their mean, and keeps sub-millisecond span durations.
  - autotel-mcp's Jaeger backend moves to `/api/v3` when `/api/services` answers 404. `AUTOTEL_BACKEND=auto` detects those servers.
  - autotel-devtools reads `fixed64` histogram and summary counts over protobuf.
  - Both receivers accept `Content-Encoding: gzip` up to 64 MiB inflated, and store a log record's `event_name` as `event.name` unless the record sets that attribute.
  - autotel-devtools answers protobuf requests per the OTLP spec: an empty body on success, a `google.rpc.Status` on error. The `accepted*` counts go to JSON clients.
  - autotel-devtools exports its protobuf decoder as `autotel-devtools/otlp-proto`.

## 0.14.3

### Patch Changes

- a42d45f: - `autotel-adapters/next` adds `withAutotelAction(name, action)` for server actions: span `action.<name>`, no HTTP fields, `useLogger()` inside, one wide event per call, and `redirect()`/`notFound()` as non-errors. `withAutotel()` reads its first argument as the request when it has a `url` and `headers`.
  - Cloudflare native tracing uses `span.spanContext()`, `setStatus()` and `updateName()`. `ctx.traceId` and `ctx.spanId` carry the ids Workers Observability shows, and `ctx.correlationId` derives from the trace id, with the `cf-ray` id as the fallback. `recordException` passes strings and `{ code, message }` objects through to the runtime.
  - `log.error()` reaches Cloudflare Workers Issues once per error: through the native span's exception, or through `console.error` when the span cannot record one natively (OTLP mode, traces off).
  - `log.set()` copies plain objects into the request context, so later calls leave the caller's objects untouched. A `Date` or class instance replaces the previous value, cycles are cut, and a `__proto__` key stays out of `Object.prototype`. The same applies to the edge execution logger and to `defineEnricher`.
  - Redaction: the email and JWT patterns run in linear time, the email pattern leaves pnpm store paths such as `foo@1.2.3` alone, and bearer tokens and IBANs mask whole before the card and JWT patterns run.
  - `autotel-mcp` retries a 408 from a backend, as it does a 429.
  - `autotel --version` and `autotel schema` report the installed `autotel-cli` version, read from its `package.json`.
- autotel-db@0.1.1

## 0.14.2

### Patch Changes

- e27fe95: **autotel**

  - A second `init()` shuts the previous pipeline down, flushing what it holds, and starts the new config. Instrumentations from the earlier call follow the new pipeline, and a provider or propagator your application registered stays in place. If the new config throws, the running pipeline keeps going. The console warning names the usual cause: two setup files that each call `init()`.
  - `shutdown()` releases the OpenTelemetry globals, so `init()` afterwards starts a fresh pipeline.
  - `trace()`, `span()` and tracers from `getTracer()` resolve the current provider on each span, so they follow a re-init. A tracer passed to `configure({ tracer })` stays as given.
  - `debug: 'pretty'` prints one tree per trace when the trace's root span ends, with `│` guides at every depth. A trace whose root never exports (a filtered parent) prints after two idle seconds, and `flush()` prints anything still waiting.

  **autotel-devtools**

  - Every route answers a malformed request: 400 with `{ "error": "Invalid JSON" }` for a body it cannot parse, 500 for any other error (also logged). The server keeps serving.

  **autotel-mcp**

  - Span filters accept the field names the tools use: `operation`, `operationName`, `operation_name` and `service` all resolve. camelCase spellings such as `serviceName` and `durationMs` work too, and `groupBy` shares the same vocabulary.
  - When `search_spans`, `search_traces` or `aggregate_spans` return nothing and none of 100 unfiltered results from the window carries a filter's field, the response's `hint` names that field.

  **autotel-vitest**

  - `autotel-vitest/setup`: list it in `setupFiles` and every test gets its span through Vitest's `aroundEach`, with test files unchanged.
  - A failed test marks its span `ERROR` and records the test's errors.
  - When no collector acknowledges a flush, the test keeps its own result. The fixture warns once and stops flushing in that worker, so you wait out one timeout, and `task.meta.otelSpans` still fills.
  - The `vitest` peer range is `>=5.0.0`.
  - README: how to trace packages loaded with `import` under Vitest, through a `resolve.alias` shim.

- autotel-db@0.1.1

## 0.14.1

### Patch Changes

- 3e5fb70: **autotel**

  - Log records follow the span redactor's rules when you set `init({ attributeRedactor })`: key rules, paths, built-in patterns and a custom `redactor`. The redactor walks object bodies and nested attributes under dotted keys (`customer.password`), and a sensitive key covers everything beneath it, binary values included. Each log processor gets a redacted view of the record, and a value stays redacted for every processor after it. `init({ logRecordProcessors })` processors get redacted too. `createStringRedactor()` applies the full value rules.
  - `autotel/register` wraps only `node_modules` and Node builtins, so your own modules load as written. `autotel/auto` registers through `autotel/register`.
  - Tail sampling decides each local root (no parent, or a remote one) on its own. A `spanFilter` that drops Next.js's `next.bubble` span keeps the request beside it, and two requests under one browser trace each get their own verdict.

  **autotel-adapters**

  - `http.route` holds the matched route template and request spans take the name `{METHOD} {route}`, per the OpenTelemetry HTTP conventions. The raw path goes to `url.path`. Next and Cloudflare set `url.path`; pass `http.route` through `enrichRequest` to name the route. The `http.get`, `express.GET`, `fastify.GET`, `nitro.GET`, `cloudflare.GET`, `next.request` and `nestjs.Controller.handler` span names give way to this format.
  - A 5xx response ends the span with status ERROR, and Hono records the error it caught on `c.error`. `markOutcome()` records status and error without emitting the snapshot, and `finishResponse()` takes an `error` option.

  **autotel-devtools**

  - The GenAI Trace view shows each run as a live waterfall: model calls, tool calls and sub-agents on a time axis with duration and cost, folded rows, the slowest and failed calls marked, and keyboard navigation. A run in progress draws its open parents as running.
  - Clear empties the server's store as well as the browser's. The Traces tab returns to the trace list.
  - Queries match nested attributes by dotted key: `bound.id = 2` finds `{ bound: { id: 2 } }`.

  **autotel-cli**

  - `autotel map` credits `autotelMiddleware()` per app: inside app factories, through aliases, and on parent apps, when its path pattern matches and it runs before the route. `.use()` calls stay out of the route map. The redactor check follows `init()` into the helpers it calls.

  **autotel-mcp**

  - Nested attributes come back as dotted keys (`nested.id: 1`) on every backend, and arrays as JSON. The built-in collector decodes OTLP `kvlistValue` and `arrayValue`.

- autotel-db@0.1.1

## 0.14.0

### Minor Changes

- 4157f58: Next.js, Prisma and Hono support, measured event consumers, and devtools logs in autotel-mcp.

  **autotel**

  - New `ignoreRoutes` option drops whole requests by route: the resolved `http.route` or `next.route` when the span has one, else `url.path` or `http.target` with dot segments resolved.
  - Under Next.js, `init()` drops the `AppRender.fetch` span when an undici span traced the same call, drops Next's telemetry call, and strips query strings from fetch span names.
  - Prisma spans export under Next.js: `init()` republishes `@prisma/instrumentation`'s provider once its own exists.
  - `init()` names any instrumentation running on a second copy of `@opentelemetry/api`.
  - **The `attributeRedactor` presets, including `'default'` in production, replace URL query and fragment values with `REDACTED`** in `url.full`, `url.query`, `http.url` and `http.target`, keeping parameter names. They also replace literals in MongoDB query text with `?`, keeping field paths inside `$expr` and expression stages such as `$group`. Custom configs opt in with `urlQueryValues: true` and `mongoQueryLiterals: true`.
  - `trace()` warns once when handed a `ctx => async () => …` factory, and points to `withTracing()` or `trace.run()`.
  - A status set through `getActiveSpan().setStatus()` inside `trace()` stays on the span.
  - `createTraceCollector()` spans start UNSET and expose `status`.
  - The resource keeps `host.name` and drops `datadog.host.name`.
  - README: span filtering, Next.js and Prisma setup.

  **autotel-adapters**

  - New `autotel-adapters/next-config`: `withAutotelConfig(nextConfig, { externals })` adds `@opentelemetry/api` and your instrumentations to `serverExternalPackages`, so every bundle shares one API copy. It throws when a package is missing from the app's dependencies.

  **autotel-cli**

  - `autotel map` reads Hono apps built with `@hono/zod-openapi` (`.openapi(createRoute(...))`) and `hono-openapi`, and follows `.route()` and `.basePath()` across files, default exports, factory functions and tsconfig `paths` aliases. Paths built from constants resolve.
  - On a Next.js app, `autotel map` reports the routes of a Hono app served from a `hono/vercel` catch-all in place of the catch-all.

  **autotel-hono**

  - New `getRoute(c)` option sets the route reported for `http.route`, the span name and the duration metric.
  - A failed request sets `error.type` on the span and the duration metric: the exception class, or the status for a 5xx.
  - Both instruments use `DOUBLE`, so the middleware runs on Deno's built-in meter.
  - A request built by a second copy of Hono reports the request's own `routePath`.

  **autotel-mcp**

  - The devtools backend reads devtools' stores: `search_logs` and `correlate` query its logs, and `get_trace`, listings and the service map read retained traces.
  - New `get_metric_series` tool returns a metric's data points over a time window.
  - Metrics endpoint errors surface as errors; a 404 marks an older devtools.

  **autotel-subscribers and autotel-eventcatalog**

  - `ArchitectureSnapshotSubscriber` gains a `spanProcessor` that records which consumers received each event, from `traceConsumer` spans linked to the producer span, under `observedConsumers`. A new `onConsumerObserved` option reports each receipt.
  - `autotel-eventcatalog map` reads measured snapshots: a declared consumer nobody received on shows as `declared-only`, and an undeclared one as `undocumented`. Live mode takes `liveConsumeEventName` for `{ event, consumer }` frames.

### Patch Changes

- autotel-db@0.1.1

## 0.13.1

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel-db@0.1.1

## 0.13.0

### Minor Changes

- 69217a8: New analysis tools for every backend:

  - `aggregate_spans` reports count, error rate and avg/p50/p95/p99/max latency grouped by service, operation, version or any span attribute, with optional time buckets. On Datadog it runs server-side over every span.
  - `aggregate_logs` counts logs by service, severity or attribute and lists the top message patterns.
  - `what_changed` lists services whose `service.version` changed in the window, with error rate and p95 before and after.
  - `find_root_cause` ranks spans by self time and returns the top five.

  Agent experience:

  - `AUTOTEL_TOOLSETS` (`core`, `llm`, `collector`, `semconv`, `estimate`) and `AUTOTEL_OMIT_TOOLS` choose which tools load.
  - Tools reject unknown arguments by name.
  - Results that reach their limit carry a `hint`, and traces carry a `url` into Datadog, Jaeger, SigNoz or Grafana.

  Datadog now serves logs and metrics alongside traces. `correlate` returns a trace with its logs, and `list_services` includes services that send OTLP spans. Spans keep their attributes as dotted keys and nanosecond durations, and searches stay within Datadog's rate limit.

  Grafana Cloud: set `GRAFANA_CLOUD_TOKEN` with `TEMPO_USERNAME`, `LOKI_USERNAME` and `PROMETHEUS_USERNAME` to query Tempo, Loki and Prometheus.

- d7716b2: **autotel-mcp**

  - `get_trace` comes with an interactive waterfall. Claude, ChatGPT, VS Code and other clients that render MCP Apps draw the trace inline in the chat, and a span you click reaches the model as context. Other clients get the JSON as before.
  - Spans carry `span.kind` from the collector, Tempo and devtools backends.

  **autotel-devtools**

  - `autotel-devtools/mcp-app/trace`: the waterfall as a standalone MCP App view.

### Patch Changes

- autotel-db@0.1.0

## 0.12.0

### Minor Changes

- 62394b8: Coding-agent spend you can trust, Codex support, live semantic-convention checks, and session correlation for stateless MCP servers.

  - **`autotel-agents`**: a Codex adapter (SSE and WebSocket transports). Every total says whether its cost and tokens are `complete`, `partial` or `unknown`, through `unpricedRequests`, `untokenedRequests` and `accountingStatus()`. `usageReport()` answers what a session, prompt, repository or agent spent, and an `autotel.agent.repository` event ties each session to its repository.
  - **`autotel-devtools`**: `agents enable | disable | status` routes Claude Code and Codex here for every new session and installs a SessionStart hook that tags sessions with their repository. The Agents tab filters by repository and shows `$?` or `$1.20+?` where spend is unknown or partial. New routes: `GET /api/agents/usage`, `GET /api/validation` and `POST /api/validation/run` (semantic-convention checks through `weaver`, when installed). `GET /api/coverage` reports when `autotel.map.json` is older than the source.
  - **`autotel-mcp`**: `agent_usage` and `semconv_validate` tools.
  - **`autotel-mcp-instrumentation`**: opt-in task handles for MCP 2026-07-28 servers. `sessionHandles` issues a `session_id` the agent echoes back (`gen_ai.conversation.id`, plus `gen_ai.agent.id` with `agentId: true`), `captureIntent` records why each tool was called, `reportMissingTools` adds a `get_more_tools` tool, and `identify` sets `user.id`. Handlers receive only their own arguments.

## 0.11.0

### Minor Changes

- 69c2b8e: Cloudflare: OpenTelemetry API spans join the native trace waterfall, and autotel-mcp reads what Cloudflare stores.

  - `autotel-edge` / `autotel-cloudflare`: under native tracing, spans from libraries that call `@opentelemetry/api` (AI SDK telemetry, `autotel-genai`, instrumentation packages) route to Cloudflare's `tracing.startActiveSpan()` and `tracing.startSpan()`, with `enterSpan()` on older runtimes. `NativeTracer` gains optional `startSpan` and `startActiveSpan`; `NativeSpanHandle` gains optional `end`. A second `WorkerTracerProvider.register()` reconfigures the installed tracer.
  - `autotel-mcp`: new `cloudflare` backend over Cloudflare's SQL API, serving traces (`logs.traces`) and Workers logs (`logs.workersLogs`). Set `AUTOTEL_BACKEND=cloudflare`, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (Account Analytics Read). `HttpError` carries the response body.
  - `autotel-cli`: `autotel investigate --backend cloudflare --cloudflare-account <id>`.

### Patch Changes

- autotel-db@0.1.0

## 0.10.1

### Patch Changes

- d7ec28e: Query insight for MongoDB and Postgres, with a Queries tab in devtools.

  - **`autotel-db`** (new): the shared vocabulary. `hashStatement()` for `db.statement.hash`, `planAttributes()` for `db.plan.*`, and `readPlan()` / `groupQueries()` for readers.
  - **`autotel-mongodb`** (new): `serializeMongoStatement()` and `serializeMongoCommand()` record each query with its values replaced by `?`, so repeats group. `planFromExplain()` reads `explain()` output, including an index suggestion by the Equality, Sort, Range rule.
  - **`autotel-mongoose`**: `db.query.text` records the value-free shape, and every operation sets `db.statement.hash`. To capture values, pass `dbStatementSerializer: (_op, payload) => JSON.stringify(payload)`. The new `explain: 'plan' | 'analyze'` option adds the plan to query and aggregate spans after the query settles.
  - **`autotel-drizzle`**: plans use the shared names (`db.plan.full_scan` for a full scan) and add stages, blocking sorts and a capture status. Inside `db.transaction()`, plans come from a separate pooled connection.
  - **`autotel-devtools`**: a Queries tab groups statements per database with count, p95, rows examined against returned, the plan and its stages, the index to create, and repeats within a trace. The waterfall marks full scans and repeats.
  - **`autotel-mcp`**: `find_repeated_queries` groups through `autotel-db`.

- Updated dependencies [d7ec28e]
  - autotel-db@0.1.0

## 0.10.0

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

## 0.9.1

### Patch Changes

- f039b65: `autotel-web`: `initFull` skips the per-resource `resourceFetch` spans in development (`NODE_ENV !== 'production'` where a bundler substituted one, otherwise a page served from localhost), since a dev server turns one page load into hundreds of spans about the bundler. `documentLoad` and `documentFetch` stay, and `captureResourceTiming: true | false` overrides the default. The library build leaves `process.env.NODE_ENV` for the consuming bundler to substitute, and the filter keeps the provider's parent-based sampling for other spans.

  `autotel-devtools`: error groups read the message from the span's `exception` event, and an exception with an empty message is grouped under its type.

  `autotel-mcp`: `backend_health` for the devtools backend names the URL it reached, so a stale devtools on another port is visible from the message.

## 0.9.0

### Minor Changes

- a72aaef: `trace()`, `withTracing()` and `dbClient()` resolve the tracer per call, so a wrapper created at module load honours a `configure({ tracer })` made afterwards. `createTraceCollector()` records spans from modules imported before it was created, and registers the SDK's `AsyncLocalStorageContextManager` when none is active, so the ambient `ctx`, parent/child nesting and `context.bind()` work in a jest or vitest project that never called `init()`. `@opentelemetry/context-async-hooks` is now a dependency. The `require` condition of every export points at the `.d.cts` declarations, so CommonJS consumers under `module: Node16` type-check.

  `autotel map` reads CommonJS bindings: `const { trace } = require('autotel')`, aliased destructuring and `const autotel = require('autotel')` count the same as `import` declarations, and a bare `require('passport')` marks the file as handling auth.

  `autotel-mcp`: `find_anomalies`, `find_errors`, `check_slos` and `explain_slowdown` take `serviceName`, the argument name every other tool uses; `service` is removed. `score_span_instrumentation` accepts `{ traceId, spanId }` from any search or diagnosis result as well as a span object, and scores without asking for a `trace.id` tag. A single-span result keeps the span's own attributes on the span and hoists only resource-convention namespaces (`service.*`, `host.*`, `process.*`, ...).

  Docs and skills: every command reads `npx autotel-cli <command>`, the package that has the `bin`. The `autotel-terminal` skill, README and `renderTerminal()` JSDoc show the `StreamingSpanProcessor` created before `init()` with its stream passed explicitly, plus the `import()` form a CommonJS app uses for the ESM-only package.

## 0.8.1

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.

## 0.8.0

### Minor Changes

- f0c4266: Split Claude Code spend by what drove it, and record the span hierarchy.

  A session reported one bill. It now splits five ways, from attributes Claude
  Code sends on `api_request` and its cost/token metrics:

  ```ts
  rollup.byModel['claude-opus-5']; // { requests, costUsd, inputTokens, … }
  rollup.byEffort['high'];
  rollup.bySkill['tdd'];
  rollup.byAgent['Explore'];
  rollup.byPrompt['0b4e…']; // one user prompt, start to finish
  ```

  Every breakdown is the same `UsageBreakdown` shape, so one reader covers all
  five, and the Agents tab shows the split by effort, skill, sub-agent and model.
  `effort`, `speed`, and the skill and sub-agent behind a call show on its
  timeline row. A request naming no skill is filed under none.

  `agent.name` and `skill.name` are read where the spend is — on the requests a
  sub-agent or skill makes — so the delegate that spent the tokens is the one
  they land on. `byPrompt` keys on `prompt.id`, shared by every event from one
  user prompt. Each total lives in the rollup, so it outlives the ring-buffered
  timeline and stays exact across a long session.

  Keys like these arrive over the wire, so every telemetry-keyed record has a
  null prototype: `__proto__` and `constructor` are ordinary keys, held in their
  own slice like any other.

  `api_refusal` is modelled with its own `rollup.apiRefusals` — a completed call
  that returned no answer, kept apart from `apiErrors`. `permission_mode_changed`
  and `auth` are recorded as known-and-unmodelled, so the drift guard keeps
  flagging genuinely new events.

  `autotel-devtools claude` now sets `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1` and
  `OTEL_TRACES_EXPORTER=otlp`, so Claude Code emits `claude_code.interaction` →
  `llm_request` / `tool` with the sub-agent tree on `parent_agent_id`, and the
  Traces tab renders it. The Agents session model reads metrics and events alone,
  which carry the same cost, so each call counts once.

  `autotel-mcp` gains `--allowed-hosts` and `--allowed-origins` (also
  `AUTOTEL_ALLOWED_HOSTS` / `AUTOTEL_ALLOWED_ORIGINS`), for naming the hostnames a
  hosted server answers for. The localhost default stands until one is set, and
  naming hosts replaces it rather than adding to it — name `localhost` too if a
  local client still needs in, which the startup banner now spells out alongside
  the hostnames that do answer.

  Both take hostnames — `app.example.com`, not `https://app.example.com` — because
  each guard compares the hostname it parses from the header. Entries are
  lowercased to match, since that header hostname already is. An entry carrying a
  scheme, port or path is named at startup with what to remove. A bracketed IPv6
  literal such as `[::1]` is a hostname and is accepted. Neither flag adds
  authentication.

  A settings mistake now reads as a sentence naming the setting:

  ```
  invalid configuration:
    allowedOrigins: "https://app.example.com" is not a hostname — remove the scheme.
  ```

  Every `autotel-mcp` config error prints this way, message only. The stack that
  used to come with it pointed at the parser rather than at the line to change.

## 0.7.0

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

## 0.6.0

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

## 0.5.2

### Patch Changes

- 42cb79a: Route value decoding through `lib/values`, and fix two bugs an assertion hid.

  `lib/values.ts` documents itself as the module that turns unread JSON into typed
  values, and a dozen modules re-derived it anyway: `discovery`, `tempo` and
  `span-mapping` each carried a private `asNumber` identical to the shared one,
  `llm-analytics` and `query-filters` had their own string and tag decoders, and
  several backends inlined the same checks by hand. They now call the shared
  decoders, which gained `asTagValue`, `tagText` and `tagKind` to cover what the
  call sites needed.

  Two latent bugs surfaced on the way. The fixture backend's `serviceMap` passed a
  `lookbackMinutes` that `TraceSearchQuery` has never declared — an assertion was
  discarding it, so the argument had never narrowed anything. `readDashboard`'s
  catalog is now a `Map`, and listing it no longer goes through `Object.values`,
  which returns nothing for one.

  Lookup tables keyed by user input (CLI flags, duration units, dashboard ids) are
  `Map`s, so a miss reads as `undefined` instead of an index signature promising a
  value for every string. Assertions that only restated a declared type are gone,
  and the ones that remain state the invariant they rest on.

## 0.5.1

### Patch Changes

- 00d4aad: Keep metric dimensions through the collector, and honour the query window.

  **Dimensions survive ingest.** OTel puts a metric's labels on the data point,
  not the resource, but the OTLP receiver only read `resource.attributes`. Every
  label set for a metric collapsed into one series at write time, so a counter
  split by `lane` or `http.route` arrived as a single undifferentiated timeline
  and the dimension was unrecoverable. Data-point attributes are now parsed and
  merged with the resource attributes, one series per distinct set.

  **`list_metrics` reports the series it found.** Series were keyed by metric name
  alone, so two label sets merged into one series labelled with whichever row
  SQLite returned first — wrong values under a real label, not missing ones. The
  key is now name plus attributes, matching `getMetricSeries`, and `serviceName`
  filters the result.

  **`lookbackMinutes` is applied.** The tool always sends a window and defaults it
  to 60 minutes; the collector ignored it and returned every point inside the
  retention period. Point history is capped per call, with `detail` set when the
  cap truncates a series.

  **One definition per type.** `ServiceMap`, `ServiceMapNode`, `ServiceMapEdge`
  and `TraceSummary` were declared both in `types.ts` and again in the modules
  that build them. The declarations were structurally identical, so the duplicate
  forced every backend to launder its result through `as unknown as` — fourteen
  double assertions across seven backends, each one discarding the type evidence
  it was written to preserve. The modules now re-export the canonical types and
  the assertions are gone.

## 0.5.0

### Minor Changes

- d303348: ## `trace` wraps, `trace.run` runs

  Reaching the span from inside a traced function is back, and nothing about the
  existing `trace()` forms changed to make room for it.

  Every `trace(...)` form returns a **wrapper** and executes nothing, exactly as
  before. `trace.run(...)` is the new immediate form:

  | Call                        | Returns                | Use for                          |
  | --------------------------- | ---------------------- | -------------------------------- |
  | `trace(fn)`                 | wrapper, name inferred | a reusable function              |
  | `trace(name, fn)`           | wrapper, name explicit | a reusable function, stable name |
  | `trace(name)(fn)`           | wrapper, curried       | one config applied to many fns   |
  | `trace.run(name, ctx => r)` | the operation's result | one operation, run right here    |

  ```ts
  // unchanged
  export const createUser = trace('user.create', async (data: NewUser) => {
    return db.users.create(data);
  });

  // new
  const user = await trace.run('user.create', async (ctx) => {
    ctx.setAttribute('user.id', input.id);
    return db.users.create(input);
  });
  ```

  **This is additive. No `trace()` call changes meaning, so there is nothing to
  migrate.** An earlier draft of this change overloaded `trace(name, fn)` to run
  immediately, which would have turned every existing wrapper into a call that
  fires once at import with `data` bound to a `TraceContext` - a break that
  compiles clean and surfaces far from its cause. Keeping the immediate form
  under its own name avoids it entirely.

  Two names also means no call shape is ambiguous, so nothing inspects a
  callback's parameter name to decide what to do. That heuristic is what
  [#166](https://github.com/jagreehal/autotel/issues/166) removed after esbuild
  renamed `ctx` to a single letter, `trace()` fell into the wrong mode, and
  deployed Lambdas crashed handing the runtime a function to serialise. The
  `markAsImmediate()` escape hatch it needed is gone with it.

  `trace(name)` with a single argument returns a wrapper factory, for applying
  one configuration to several functions. `instrument({ key, fn })` remains the
  options form, and `withTracing({ name })(ctx => fn)` the reusable context
  factory. An explicit `ctx.setStatus()` is no longer overwritten by the
  automatic OK, and core `autotel` exposes its baggage helpers on the context.

  `autotel-edge` carries the identical shape, so a call means the same thing on
  both runtimes. Both packages pin it with a regression test asserting that no
  `trace(...)` form runs its function, whatever the parameter is called.

  ### Reaching the span: prefer the ambient `ctx`

  `trace.run`'s context parameter is for when an explicit binding reads better -
  it is not the only way in, and usually not the best one:

  ```ts
  import { trace, ctx } from 'autotel';

  export const createUser = trace('user.create', async (data: NewUser) => {
    ctx.setAttribute('user.id', data.id);
    return db.users.create(data);
  });
  ```

  The ambient `ctx` resolves to the active span at any depth, so a helper several
  frames inside a traced body sees the same span without being handed anything -
  which a context parameter cannot do without being threaded through every call.

  ## Telemetry surfaces carry their own types

  **Breaking:** several public types stop being open dictionaries and name what
  they actually hold.

  - `EventAttributes` values are `EventAttributeValue` - a JSON-serializable
    value - instead of `unknown`. The type always documented this; now it says so.
  - `autotel-schema`'s `SpanShape` is `EmittedSpan`, with attributes typed as
    `Record<string, EmittedAttributeValue>`. `EmittedAttributeValue` is exported
    alongside it: a string, number, boolean, null, or an array of those.
  - Attribute bags across `autotel` - the builders, `mergeAttrs`,
    `safeSetAttributes`, `validateAttribute`, `autoRedactPII` - are OTel's own
    `Attributes` rather than `Record<string, unknown>`.
  - `SentryLinkable`'s event processor is typed against a named `SentryEvent`,
    and `contexts.trace` against `SentryTraceContext`.
  - `traceConsumer` is generic over the message it consumes, so the extractors
    you give it receive your own type instead of `unknown`. `subscribeChannel`
    and `subscribeTracingChannel` are likewise generic in their message.
  - `autotel-cloudflare`'s `instrumentBindings` takes and returns `WorkerEnv`
    (`Record<string, unknown>`) rather than `Record<string, any>`. Reading a
    binding off the result now needs a narrowing step that `any` used to skip.
    `ActorConstructor`'s `env` parameter is `Record<string, unknown>` rather than
    `unknown`, and the type now also carries the class `name` the instrumentation
    reads.
  - `autotel-audit`'s `SUSPICIOUS_REQUEST_PATTERNS` is the shape of the object it
    actually is, not `Record<string, RegExp>`, so its keys are known. Indexing it
    with an arbitrary string no longer type-checks.
  - New exported names for shapes that were previously anonymous:
    `FlatAttributes`, `FlatMetadata`, `CorrelatedAttributes`, `BaggageFieldValue`,
    `YamlValue` / `YamlMapping`, `InstrumentationSwitches`, `TraceDecorator`,
    `WithTraceContext`, and `ImagesLike` in `autotel-cloudflare`.

  **Breaking:** `autotel-edge`'s `toAttributeValue` drops non-finite numbers
  instead of emitting them. OTLP cannot encode `NaN` or `Infinity`, and
  `JSON.stringify` renders both as the string `"null"` - an attribute claiming to
  hold null. The key is now omitted, and one `NaN` likewise stops an array being
  sent as numbers.

  ## PostHog is one package

  **Breaking:** `PostHogSubscriber` moves out of `autotel-subscribers` into
  `autotel-posthog`, which is now the join between autotel traces and PostHog in
  both directions. `autotel-subscribers/posthog` and the root re-export are gone.

  ## Also
  - `session.id` propagation and exception fingerprinting across `autotel`,
    `autotel-web`, `autotel-mcp`, `autotel-cli` and `autotel-devtools`.
  - `TelemetryOptions` accepts an `outbox`, so a tool can queue pending runs
    somewhere other than a file under the telemetry directory, and a test can
    watch what a run appended without mocking the module. Exported as `OutboxLike`.

## 0.4.1

### Patch Changes

- b37813b: Fix log attribute filtering, result totals, and the devtools dashboard title.

  **autotel-mcp** — `searchLogs` filtered attributes with a JSON path built by
  string interpolation (`$."key"`). SQLite's path parser does not honour the `\"`
  escape, so any attribute key containing a quote or backslash matched **zero
  rows** silently. Filtering now goes through `json_each`, which takes the key as
  a bound value and removes path quoting from the picture entirely.

  `searchLogs` and `listMetrics` also reported `totalCount` as the post-`LIMIT`
  row count, so a caller could not tell one matching record from one of four
  hundred. Both now count against the same predicate without the limit, matching
  the fixture backend. The in-memory attribute matcher duplicated in the fixture
  backend is now the shared `matchesAllTags` from `modules/query-filters`.

  **autotel** — pretty log output rendered the OTel `SpanStatusCode` in the HTTP
  status slot, printing a non-HTTP span as `1` and colouring a failed span green.
  The slot is now HTTP-only; non-HTTP spans are named by their operation instead,
  and a span that failed while its level was overridden below `error` is marked so
  the failure is still visible.

  **autotel-devtools** — `--title` / `AUTOTEL_DEVTOOLS_TITLE` was documented as
  the dashboard title but only ever changed the startup banner; every browser tab
  still read `autotel-devtools`. The title now reaches the served page and the
  Picture-in-Picture window, HTML-escaped. `DevtoolsRoutesOptions` gains an
  optional `title`.

## 0.4.0

### Minor Changes

- 09888cd: Add experimental Telemetry Policy support, and close the BigQuery job, stream, and cost gaps.

  **Telemetry Policies (OTEP 4738)** — policies are portable, fail-open rules
  describing what telemetry to keep and how to transform it. The same JSON runs in
  an SDK, a Collector, or any other conforming implementation. Point `init()` at a
  policy file or directory:

  ```typescript
  init({ service: 'api', policies: './policies' });
  ```

  ```json
  {
    "id": "drop-debug-logs",
    "log": {
      "match": [{ "log_field": "severity_text", "regex": "^(DEBUG|TRACE)$" }],
      "keep": "none"
    }
  }
  ```

  Policies compile onto autotel's existing `spanFilter` and log record processors —
  no new pipeline. Files are watched, so the policy set can change without a
  restart. Supported stages are `trace.keep.percentage` (deterministic per-trace
  sampling), `log.keep`, and `log.transform` (`remove` → `redact` → `rename` →
  `add`). Unsupported stages cause the _policy_ to be skipped, never the
  telemetry: `metric` targets, and `trace.keep.mode` / `sampling_precision` /
  `hash_seed` / `fail_closed` (OTEP 235 consistent-probability sampling). Adds a
  `policies:` key to `autotel.yaml` and a new `autotel/policy` export.

  **BigQuery plugin** — three call paths were previously untraced. `createJob()`,
  the generic escape hatch used for GCS-to-BigQuery load jobs built from an
  explicit configuration, now gets a span, as does `Job.promise()`, the wait for
  that job to finish. Without the latter a multi-minute load looked instantaneous:
  job creation was traced and the work was not. `createQueryStream()` is now
  instrumented for result sets too large to buffer, with the span held open and
  closed when the stream ends, errors, or closes, so its duration is the read
  rather than the few milliseconds of setup.

  `JOB_WAIT` and `GET_QUERY_RESULTS` spans now carry job cost statistics —
  `gcp.bigquery.job.total_bytes_processed`, `total_bytes_billed`, `total_slot_ms`
  and `cache_hit` — answering which query burned the bytes and slots. These are
  read from job metadata that is already present, so there is no extra API round
  trip.

## 0.3.0

### Minor Changes

- fb6bee2: Keep telemetry that used to disappear on the way out: flush when a process finishes, drain subscribers, record the GenAI metrics, and read the MCP server's own flags.

  ## `autotel`: flush when the process finishes on its own

  `processHandlers` covers a process that is stopped or that crashes. Neither fires when a script runs to completion: Node drains the event loop and exits, and everything the batch span processor is still holding goes with it. No error, no warning, no spans.

  That is the default shape of a CLI, a cron job, a CI step, a migration and a seed script. It is also how the failure presents: `trace()` records the span, `debug: true` prints it to the console, and the collector stays empty, so the console argues the export worked.

  Autotel now listens for `beforeExit` and flushes there:

  ```ts
  init({ service: 'my-cli' });
  await doWork();
  // event loop drains -> flush -> exit. No shutdown() call needed.
  ```

  Set `flushOnExit: false` if your process manages its own exit and you would rather autotel added no listener.

  Notes:

  - A flush, never a shutdown. `beforeExit` fires on any event-loop drain, not only the last one, so the SDK, the process handlers and the tracer provider stay in place: a process that goes on to do more work keeps its telemetry. Subscribers are drained, since they buffer independently of our queue and are the reason a short-lived process loses events on the way out.
  - One listener, however many times `init()` runs, and one flush however many times Node re-emits `beforeExit`.
  - Bounded by `processHandlers.shutdownTimeoutMs` (default 2s), and the bound is an exit. An exporter that accepts the connection and never answers holds a ref'd socket, so a timeout that only settles a promise would leave the CLI waiting out the exporter's own retry schedule.
  - A signal landing mid-flush queues behind it rather than tearing down the queues it is draining.
  - `beforeExit` does not fire on `process.exit()`, on a signal, or after an uncaught exception. Those remain the job of `processHandlers`, and serverless still wants an explicit `flush()`.

  ## `autotel`: subscribers now get shut down

  `EventQueue.shutdown()` drained its own queue into the subscribers and stopped there. It never called `subscriber.shutdown()`, which the `EventSubscriber` interface documents as the place a subscriber flushes its buffer.

  Subscribers batch too. `LokiSubscriber` holds up to 100 events on a 5 second timer, so a process that exits before that timer fires loses whatever is in the buffer, silently. That is every Lambda, CLI, cron job and script: the exact shape of process that calls `shutdown()` and exits.

  Each subscriber's `shutdown()` is now called after the queue drains, isolated so one failure cannot strand the others. A subscriber that fails to drain is logged and marked unhealthy, because that failure is the data loss this call exists to prevent.

  That call is terminal for the client a subscriber wraps, while the queue is not: `shutdown()` resets it, and the next `track()` builds a fresh queue from the same config. A rebuilt queue therefore drops a subscriber it has already shut down and says so, rather than accepting events into a closed client.

  ## `autotel-genai`: metrics and `error.type` from `traceGenAI`

  `traceGenAI` wrote rich `gen_ai.*` spans and left the metric instruments to you. `genAiMetricViews()` supplied bucket advice for instruments the package never created, so a service using autotel alone got no GenAI metrics at all.

  It now records the canonical instruments on every completed operation:

  - `gen_ai.client.operation.duration`
  - `gen_ai.client.token.usage`, split by `gen_ai.token.type`
  - `gen_ai.client.operation.time_to_first_chunk`
  - `gen_ai.client.cost.usd` (an autotel extension; the spec publishes no cost metric)

  The values come from what the handler already wrote to the span — through the injected `ctx` or through `getActiveTraceContext()` — so `recordGenAiUsage`, `recordLLMCost` and `recordStreamTiming` need no changes and you never report a number twice. Attributes carry the operation, provider, request model, response model and `error.type`. Instruments are rebuilt when the `MeterProvider` changes, so metrics survive a `shutdown()` / `init()` cycle.

  This is on by default and a no-op without a registered `MeterProvider`, so a traces-only setup pays nothing. Set `metrics: false` when something upstream already emits `gen_ai.client.*` and you would double-count:

  ```typescript
  traceGenAI({ provider: 'openai', model: 'gpt-4o', metrics: false });
  ```

  `traceGenAI` also sets `error.type` on a failed operation, using the error's name. The spec requires it, and `gen_ai.client.operation.duration` splits on it, so an error-rate query over that metric was impossible before.

  New exports: `recordGenAiMetrics` for instrumenting a GenAI call some other way, and `GEN_AI_METRIC.COST_USD` for the cost metric name.

  ## `autotel-mcp`: speak the current MCP revision (`2026-07-28`)

  The server was built on `@modelcontextprotocol/sdk` v1, which tops out at protocol `2025-11-25`. It now uses the `@modelcontextprotocol/server` / `@modelcontextprotocol/node` v2 packages and serves `2026-07-28`: no `initialize` handshake, no `Mcp-Session-Id`, `server/discover` for capability discovery, `resultType` on every result, and `subscriptions/listen` in place of the GET stream.

  2025-era clients keep working. Claude Code, Claude Desktop, Cursor and the rest ship the v1 SDK, which opens with the `initialize` handshake; the SDK's stateless legacy path answers them from the same tool definitions, so no MCP client config needs to change. `test/legacy-client.test.ts` drives the real v1 client against the real entry point, over the handshake, `tools/list`, `tools/call` and `resources/list`.

  **Breaking:**

  - `--transport sse` is gone. HTTP+SSE has been deprecated since protocol `2025-03-26` and is scheduled for removal; `--transport http` is Streamable HTTP, which serves both eras from one endpoint.
  - `createApp()` returns `createServer` (a factory) instead of `server` (an instance). There is no handshake and no session to pin an instance to, so the HTTP entry builds one per request and stdio builds one per connection. Anything expensive — the backend, the signal-availability probe — is still built once, at `start()`.

  **Security:** the HTTP endpoint now validates the `Origin` and `Host` headers against localhost, which the spec has required of local servers since `2025-06-18`. Binding to `127.0.0.1` was never the mitigation: a page on any origin can post to it.

  **Tool metadata:** all 41 tools carry `readOnlyHint` / `idempotentHint` annotations — they read telemetry and nothing else — so a client that honours annotations can run an investigation without stopping to ask about each query. `tools/list` and `resources/list` carry a `ttlMs` / `cacheScope` hint (SEP-2549): the catalog is fixed once the backend is probed and identical for every caller, which matters more now that there is no session to amortise the fetch over.

  ## `autotel-mcp`: parse the command-line flags the README has always documented

  `npx autotel-mcp --transport http --port 3000` and `npx autotel-mcp --persist ./autotel.db` appear in the README, in the MCP client config examples, and in the feature list. Nothing read them. Configuration came from the environment only, so those invocations started a stdio server on the default ports and said nothing about it.

  Every environment variable now has a matching flag, and flags win over the environment:

  ```bash
  npx autotel-mcp --transport http --port 3000
  npx autotel-mcp --persist ./autotel.db
  npx autotel-mcp --backend jaeger --jaeger-url http://localhost:16686
  ```

  `--help` and `--version` work. A flag missing its value exits 2 with a message instead of starting up misconfigured. An unknown flag is reported on stderr and ignored: argv was read by nobody until now, so client configs already in the wild carry flags this binary never defined, and refusing to start would break them.

  Credentials stay environment-only, because argv is readable by any process that can list the process table. Passing `--datadog-api-key` is now an error that names `DD_API_KEY` rather than a silent leak. `--datadog-site` is an ordinary flag: a region hostname is not a secret, and `autotel-cli` already exposes it as one.

  `createApp()` takes an options object: `createApp({ argv, env })`, or `createApp({ config })` when you have already resolved one. It reads no argv by default, so an embedder's own command line cannot turn into "unknown option" errors. `loadConfig(argv?, env?)` takes both as parameters for the same reason, and `resolveConfig(parsed, env?)` resolves from an already-parsed command line so a caller that needs `--help`, `--version` or the error list does not parse argv twice and reach two different verdicts about it.

## 0.2.0

### Minor Changes

- 0f518c6: Query hosted observability vendors from `autotel investigate`.

  Until now the investigate backends were all self-hosted or local (Jaeger, Tempo,
  Prometheus, Loki, the built-in collector). Three hosted vendors now work too, as
  trace-only backends:

  - `--backend logfire` — Pydantic Logfire, over the `/v2/query` SQL API
  - `--backend datadog` — Datadog APM, over the v2 spans search API
  - `--backend signoz` — SigNoz, over its trace endpoints

  Each declares `metrics` and `logs` as `unsupported` rather than returning empty
  results, so a caller can tell "this backend cannot answer that" from "there is
  nothing there".

  Credentials come from the environment only — never flags — because argv is
  readable from the process table:

  | Backend   | Base URL                                  | Credentials                             |
  | --------- | ----------------------------------------- | --------------------------------------- |
  | `logfire` | `LOGFIRE_BASE_URL` / `--logfire-base-url` | `LOGFIRE_READ_TOKEN`                    |
  | `datadog` | `DD_SITE` / `--datadog-site`              | `DD_API_KEY` + `DD_APP_KEY`             |
  | `signoz`  | `SIGNOZ_BASE_URL` / `--signoz-base-url`   | `SIGNOZ_API_KEY` (optional self-hosted) |

  `DD_SITE` accepts a bare Datadog site (`uk1.datadoghq.com`) as well as a full API
  URL, since a bare site is what Datadog's own `DD_SITE` holds.

  Two details that are easy to get wrong, both now handled:

  - **Logfire's read and write paths are asymmetric.** Ingest accepts the
    token-routed host `logfire-api.pydantic.dev` and infers the region from the
    token; the query API does not, and needs the region host (`logfire-us` /
    `logfire-eu`) explicitly. A wrong region and a wrong token scope both return an
    indistinguishable bare 401, so the error now names both causes and the fix.
  - **Datadog reads need two credentials.** An org API key alone gets a 403; a
    personal application key is also required. Missing credentials are reported
    before the request is built, so the error names the variable rather than
    failing on URL construction.

  `jsonGet`/`jsonPost` now retry HTTP 429 honouring `Retry-After`. Hosted vendor
  read APIs rate-limit aggressively and an investigation naturally fires bursts;
  nothing else is retried, so a 500 or 404 still reaches the caller unchanged.

### Patch Changes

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

## 0.1.19

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.

## 0.1.18

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.

## 0.1.17

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

## 0.1.16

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

## 0.1.13

### Patch Changes

- e7f63f9: Keep signal tools enabled when the startup probe can't reach the backend. The runtime signal probe runs once at MCP startup; if `searchTraces`/`listMetrics`/`searchLogs` threw — because an HTTP backend (Jaeger, Tempo, autotel-devtools) was momentarily down or still starting when the server connected — the catch marked the signal `unsupported`, gating its tools off for the entire session even after the backend recovered.

  Capabilities already declare which signals a backend supports, so a transient probe failure no longer overrides that. A new `unconfirmed` state (`enabled: true`, `hasData: false`) is returned from the probe's catch branches, so trace/metric/log tools stay registered and live queries retry on demand. Only an explicit `unsupported` result from the backend (or a capability that isn't `available`) disables a signal.

## 0.1.12

### Patch Changes

- 0818a9b: Add devtools telemetry backend that reads traces from a running autotel-devtools receiver via its GET /v1/traces read-back API. Extract shared span-mapping utilities (normalizeTagValue, normalizeTags, readNumericTag, inferErrorStatusFromTags) to eliminate duplication across jaeger, tempo, and devtools backends.

## 0.1.11

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

## 0.1.10

### Patch Changes

- 3966db0: Make `createRequire(import.meta.url)` survive ESM→CJS rebundling by downstream consumers.

  `packages/autotel/src/node-require.ts` and three other call sites
  (`autotel-backends/src/{datadog,grafana}.ts`, `autotel-mcp/src/version.ts`) used `createRequire(import.meta.url)` directly. That works in:
  - native CJS (autotel's published `.cjs`) — `import.meta.url` is rewritten by tsup
  - native ESM (autotel's published `.js`) — `import.meta.url` is the real URL

  …but **breaks** when a downstream consumer (e.g. CDK's `aws-lambda-nodejs`, which runs esbuild with `format: cjs`) re-bundles the ESM `.js` files into a CJS Lambda output. esbuild rewrites `import.meta` to `{}` in CJS output, so `createRequire(import.meta.url)` collapses to `createRequire(undefined)` and throws `ERR_INVALID_ARG_VALUE` at cold start:

  ```
  TypeError [ERR_INVALID_ARG_VALUE]: The argument 'filename' must be a file URL object,
  file URL string, or absolute path string. Received undefined
    at createRequire (node:internal/modules/cjs/loader:2025:11)
  ```

  All four sites now use the cross-format pattern:

  ```ts
  declare const __filename: string | undefined;
  createRequire(typeof __filename === 'string' ? __filename : import.meta.url);
  ```

  `typeof __filename` is safe against an undeclared identifier (it returns `'undefined'` rather than throwing), so the ESM build evaluates the conditional cleanly and falls through to `import.meta.url`. esbuild's CJS output wrapper provides `__filename` at runtime, so bundled CJS picks that branch.

  This is the third in a series of fixes (after #164 and #166) that make `autotel-aws/lambda` work end-to-end inside a CDK-bundled Lambda. With this patch landed, no consumer-side `define: { 'import.meta.url': '__filename' }` workaround is required.

## 0.1.9

### Patch Changes

- bc6a75c: Add CloudWatch OTLP exporters for `autotel-aws` and wire a richer investigate surface in `autotel-cli` backed by shared `autotel-mcp` modules.
  - `autotel-aws`
    - Add `autotel-aws/cloudwatch` export with SigV4-signed OTLP HTTP exporters for traces, logs, and metrics.
    - Add endpoint/signing helpers and documentation for direct CloudWatch OTLP usage.
  - `autotel-cli`
    - Add `investigate` command groups (`health`, `discover`, `query`, `trace`, `topology`, `diagnose`, `correlate`, `llm`, `semconv`, `score`, `collector`) with JSON envelopes.
    - Improve Commander error handling so parse/validation failures are returned in the CLI JSON error contract.
  - `autotel-mcp`
    - Extract backend selection into a reusable backend factory and export shared query/module helpers used by CLI investigate commands.

## 0.1.8

### Patch Changes

- 3a21282: Live-tail filter and pause/resume for autotel-devtools, full-state snapshot export/import, an `Autotel: Open Devtools UI` webview in the VS Code extension, and a small ergonomics fix that aligns `span()` with `trace()` across `autotel` and `autotel-edge`.

  **`autotel` and `autotel-edge` — `span()` accepts a string name**

  `span()` now mirrors `trace()` and accepts a span name as the first argument for the common case where no extra attributes are needed. Existing `span({ name, attributes }, fn)` calls are unchanged.

  ```ts
  // Before — only the object form was available
  await span({ name: 'payment.charge' }, async () => charge(order));

  // Now — string shorthand, same calling convention as trace('name', fn)
  await span('payment.charge', async () => charge(order));
  ```

  **`autotel-devtools` — live-tail controls and snapshots**
  - **Pause / resume** on the Traces and Logs tabs. While paused, incoming traces and logs go into a buffer; the resume button surfaces a `+N` count so you can see what's queued. Resume flushes the buffer (no data loss); `Drop buffer` discards it if you don't want it.
  - **Filtering** on Traces (text query against service / span name / trace id / correlation id, plus an `All / Errors / OK` status filter) and on Logs (text query against message / resource / trace id, plus an `All / Errors / Warn+ / Info` severity filter). The header count flips to `X of Y` when a filter is active.
  - **Full snapshot export / import** via a new bar above the tab content. `Download snapshot` writes a versioned JSON file containing traces, logs, errors and metrics. `Load snapshot` reads one back and switches the widget into a frozen "snapshot mode" (live updates suppressed, amber banner with `Exit` to return to live).
  - New Storybook coverage for the paused-with-buffer state on Traces / Logs and for the SnapshotBar's live and snapshot modes. CI now also runs `build-storybook` as part of `pnpm quality`.

  **`autotel-vscode` — embed the devtools UI**
  - New `Autotel: Open Devtools UI` command opens a webview panel beside the editor with an iframe of a running `autotel-devtools` instance. Uses `vscode.env.asExternalUri` so it works over SSH / Codespaces / dev containers.
  - New `autotel.devtools.url` setting; falls back to `http://<receiver.host>:<receiver.port>` if unset.
  - The previously-introduced static instrumentation tree and entity-graph webview have been removed because they didn't pull weight against the live OTLP view. Net deletion of ~1k LOC and one workspace package (`autotel-entity-indexer`).

  **`autotel-mcp` — bind-to-random-port support**
  - `OtlpReceiver.start()` now resolves the actual bound port after `listen()` so passing `port: 0` works for tests and dev setups that need OS-assigned ports. New `getPort()` accessor exposes the resolved port.

  **Internal**
  - `autotel-devtools` CLI tests now spawn the built `dist/cli.js` directly under the current Node binary, which is ~10× faster and removes the `npx tsx` dependency from the CI test path.

## 0.1.7

### Patch Changes

- 5e146a7: Streamline package surface and align skills with the [Agent Skills specification](https://agentskills.io/specification).
  - Drop `@tanstack/intent` from runtime and dev dependencies, plus the auto-generated `bin/intent.js` shims. Skills still ship under each package's `skills/` directory and are discovered by spec-compliant agents (Claude Code, Cursor, Cline, etc.) via filesystem scan — no consumer-side CLI required.
  - Remove the `autotel/workers` and `autotel/cloudflare` entry points from `autotel`. Cloudflare Workers users should import directly from `autotel-cloudflare` (and its `/logger`, `/sampling`, `/events` subpaths). `autotel` no longer peer-depends on `autotel-cloudflare` or `autotel-edge`.
  - Strip non-spec frontmatter (`type`, `library`, `library_version`, `sources`, `requires`) from all `SKILL.md` files; keep only spec-defined fields (`name`, `description`, optional `license`).
  - Move user-facing skills (`migrate-to-autotel`, `tune-sampling`, `debug-missing-spans`, `build-audit-trails`) into `packages/autotel/skills/` so consumers receive them automatically via npm. Contributor-only skills (`create-autotel-adapter`, `create-autotel-instrumentation`, `create-autotel-exporter`) remain under the repo-root `skills/` directory.
  - Realign `autotel`'s peer dependency ranges to match published versions on npm.
  - Release workflow now refreshes `pnpm-lock.yaml` after `changeset version` so the next Version Packages PR ships with a consistent lockfile.

## 0.1.6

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

## 0.1.5

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.

## 0.1.4

### Patch Changes

- c1b5f60: - `autotel-drizzle`: add `db.statement.hash` span attribute so SQL queries can be grouped even when statement text capture is disabled.
  - `autotel-mcp`: improve Jaeger parent span mapping via `references[].refType === "CHILD_OF"`, clamp root-cause percent-of-trace to a sane range, and include backend signal capabilities in `backend_health`.

## 0.1.3

### Patch Changes

- dc4908d: Updated deps

## 0.1.2

### Patch Changes

- abe7674: **autotel-mcp**
  - **LLM cost attribution in USD.** `get_llm_usage`, `get_llm_expensive_traces`, `get_llm_slow_traces`, and `get_llm_model_stats` now compute and return `costUsd` alongside tokens, and `rankExpensiveTraces` sorts by spend rather than token count. Pricing catalog covers current Anthropic (Claude 3/4/4.5/4.6/4.7), OpenAI (GPT-4/4.1/4o, o1/o3), Google Gemini 1.5/2.0/2.5, Mistral, and Llama families; unknown models are tracked as `unpricedRequests` so coverage gaps are visible. Override via `AUTOTEL_LLM_PRICES_JSON=/path/to/prices.json`.
  - **Grafana LLM dashboard as MCP resource.** New `otel://dashboards` index and `otel://dashboards/grafana-llm` payload serve a six-panel Grafana dashboard (request rate, error rate, tokens/sec by type, p50/p95/p99 latency, per-model breakdown) targeting OTel GenAI Prometheus metric names. Agents can hand users the JSON to import directly.
  - **Import convention.** Stripped `.js` extensions from 170 relative imports across `src/` and `test/` to match the no-extension style used by `autotel` core and `autotel-drizzle`. External package subpath imports (e.g. `@modelcontextprotocol/sdk/server/mcp.js`) are unchanged.

  **autotel**
  - **LLM-tuned histogram buckets.** New `GEN_AI_DURATION_BUCKETS_SECONDS` (0.01s–300s, covers reasoning-model tails), `GEN_AI_TOKEN_USAGE_BUCKETS` (1–4M, right-skewed), and `GEN_AI_COST_USD_BUCKETS` (sub-cent–$50) exported from `autotel`. Pass `genAiMetricViews()` to your `MeterProvider` to apply them to the OTel GenAI instrument names (`gen_ai.client.operation.duration`, `gen_ai.client.token.usage`, `gen_ai.client.cost.usd`), or use `llmHistogramAdvice(kind)` for per-instrument advice.
  - **GenAI span event helpers.** New `recordPromptSent`, `recordResponseReceived`, `recordRetry`, `recordToolCall`, and `recordStreamFirstToken` helpers pin event names and attribute keys to the OTel GenAI semantic conventions. Produces timestamped markers (`gen_ai.prompt.sent`, `gen_ai.response.received`, `gen_ai.retry`, `gen_ai.tool.call`, `gen_ai.stream.first_token`) that render as dots on trace timelines in Jaeger / Tempo / Langfuse / Arize.

## 0.1.1

### Patch Changes

- e08acc0: Added otel MCP functionality
