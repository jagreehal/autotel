# autotel

## 9.16.0

### Minor Changes

- 248943f: Mask credentials in more places by default.

  - `attributeRedactor` reads the JSON in tool calls, tool definitions, chat messages and system instructions: `{"password":"…"}` exports as `{"password":"[REDACTED]"}`. Content stays within your `maxContentBytes`.
  - The `'default'` preset masks Bearer tokens and JWTs, in Node and in the browser.
  - Development and staging redact credential keys such as `user.password`. Set `AUTOTEL_REDACT_PII=off` to see the values.

## 9.15.0

### Minor Changes

- 0021bb0: Trace MCP Apps built with mcp-use, and see more of each MCP request.

  - **mcp-use** (`autotel-mcp-use`, new): `mcpUseTracing()` traces tool calls, resource reads and prompts. `instrumentMcpUse()` flushes on close.
  - **MCP** (`autotel-mcp-instrumentation`): `traceWholeRequest` includes validation in each span. Cancelled requests carry `mcp.request.cancelled`, call events carry `geo.country.iso_code`, spans report output schema failures, and view URIs drop their cache key.
  - **Skybridge** (`autotel-skybridge`): `viewErrorTool()` traces errors from your views and links them to the call that rendered the view.
  - **Core** (`autotel`, `autotel-edge`): an error you record and rethrow appears once on its span. In `autotel`, spans you set to `UNSET` leave out `operation.success`.

## 9.14.0

### Minor Changes

- 2c2ab43: Find the vulnerable packages your services run, plant decoys, and investigate an incident from the terminal.

  - **Exposure** (`autotel-audit`, `autotel-cli`): `startRuntimeInventory()` reports the package versions a process has loaded. `autotel security exposure` matches them with `--affected`, an OSV file or `--osv`, and shows the requests that reach each service.
  - **Incidents** (`autotel-cli`): `autotel security investigate` lists what is confirmed, inferred and not visible. `autotel security destinations` lists hosts called for the first time. Security counts carry `truncated`.
  - **Signals** (`autotel-audit`): `createSecuritySignalProcessor()` takes `decoyPaths`, `outbound` and `automation`. `createDecoyCredential()` checks for a planted credential. Register the processor in `spanEnrichers`.
  - **MCP** (`autotel-mcp-instrumentation`): `mcp.tool.since_list_ms` on the first tool call after a `tools/list`.
  - **Processors** (`autotel`): the filtering, renaming, redacting and tail-sampling processors forward `onEnding`.
  - **Decoy tool** (`autotel-genai`, breaking): `createHoneyTokenTool()` takes `description` and `result` in place of `bait`, and `execute()` returns text.
  - **Node 24** is the minimum version, declared in `engines` by `autotel-cli` (breaking).

## 9.13.0

### Minor Changes

- e9024e8: Lambda invocations that time out leave a span, security signals say what they saw, and the MCP manifest digest covers the whole definition.

  - **`autotel-aws`**: 500 ms before the Lambda timeout, a running handler's span is ended as an error (`lambda.near_timeout: true`) and exported. Set `timeoutMargin` to change the margin, or `false` to turn it off.
  - **`autotel`**: `flush()` exports ended spans at once, runs overlapping flushes in turn and delivers events to each subscriber independently. New: `forceKeep(span)`, `keepMarkedSpans(sampler)`, `withEnvParent(context)` and `getContextSpan(ctx)`.
  - **`autotel-audit`**: new security outcome `detected`, for a signal that was observed.
  - **`autotel-genai`** (breaking): plan-risk, sequence, shared-channel and honey-token events have the outcome `detected`. Update alerts and type comparisons that use `denied` or `blocked`.
  - **`autotel-mcp-instrumentation`** (breaking): bridged security events have the outcome `detected`; upgrade `autotel-audit` with it. `mcp.security.manifest.digest` covers titles, schemas, annotations and metadata, and follows `update()`. Every digest changes once, so record new baselines. Classifiers and parameter budgets read Zod parameter descriptions.
  - **`autotel-plugins`**: `instrumentBigQuery` supports callbacks and promises on every wrapped method, traces `createQueryStream()` until the read ends, and keeps strings and comments out of query summaries.
  - **`autotel-mcp`**: the published debugging skill covers Lambda timeouts.

- a947ffd: Redact secrets inside text, see why a drain dropped events, trace AI SDK decisions, and rank logs by a question.

  - **Redaction** (`autotel`, `autotel-web`): `password=…`, `{"apiKey":"…"}`, `Authorization: …` and `?access_token=…` lose their values in error text, log bodies and URLs, following your key rules. Card masking checks the Luhn checksum, so order numbers stay readable. A value your redactor throws on becomes `[REDACTED]`.
  - **Drains** (`autotel`): retries cover recoverable failures and follow `Retry-After`. `onDropped` receives a reason, `stats()` counts events, and `DrainDeliveryError` lets your own drain say whether to retry.
  - **Decisions** (`autotel-genai`): `autotelTelemetry()` and `subscribeAiTelemetry()` trace `experimental_decide`. **Breaking:** the AI SDK renamed `evaluate` to `decide`, so `wrapEvaluationModel` is `wrapDecisionModel`, `scriptedEvaluationModel` is `scriptedDecisionModel`, the types are `AiSdkDecision*`, and the `evaluation` option of `createSignals` is `decision`.
  - **Signals** (`autotel-genai`): `knownError([catalog])` matches thrown errors to your catalog, `errorFingerprint` shares one verdict between alike errors, and `budget.maxConcurrent` and `cacheTtlMs` limit model calls.
  - **CLI** (`autotel-cli`): `autotel query logs --ask "<yes/no question>" --model <id>` ranks logs by the probability of yes through your project's `ai` package. `--dry-run` shows the cost.

## 9.12.0

### Minor Changes

- 512c29e: Test event-driven flows across services from the traces they send.

  - `autotel-vitest/matchers`: `toHavePublished`, `toHaveConsumed`, `toHaveReceivedRequest` and `toConformTo`.
  - `autotel-vitest`: each test has its own trace, linked to Vitest's span, with `experimental.openTelemetry`. Import `otelTestCollector` from `autotel-vitest/collector` in the `sdkPath` file.
  - `autotel-devtools/testing`: `waitForDistributedTrace` returns a finished flow, including consumers that link to the producer. The receiver keeps the most recently updated traces.
  - `autotel-schema`: scenarios and proposals follow span links. An event declared `status: 'error'` has to end with that status at least once: after closure, an event whose spans all succeed gets a `missing_error` violation, and `status: 'any'` accepts either status on every span. A consumer that links into a flow continues it under `root-span-closed`.
  - `autotel-aws`: EventBridge and Kinesis spans carry the standard `messaging.*` attributes. Kinesis record handlers record `messaging.operation.type: process`. `SNSPublisher.publish` with a `targetArn` records it as `aws.sns.target_arn`.
  - `autotel`: batch consumers record `messaging.operation.type: process`, and `SerializedSpan` includes links.

## 9.11.1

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

## 9.11.0

### Minor Changes

- cc108c9: Product analytics for MCP servers. `instrumentMcpServer(server, { trackCalls: true })` sends one event per request to your `init()` subscribers and to any OTLP backend, whatever the trace sampling rate. `trackCalls: { content: true }` adds redacted arguments, results and failure text. `PostHogSubscriber` sends these as PostHog's `$mcp_*` events for its MCP Analytics views, and with `serverless: true` the answer waits for PostHog to have them.

  - `autotel`: `flushRootTelemetry()` delivers events tracked after a root span ends. `forceFlushOnShutdown` also flushes log records. `shutdown()` waits up to 1.5 seconds for deliveries in progress. Sampled-out calls get the full trace context, including `ctx.track`.
  - `autotel-mcp-instrumentation`: `captureModel` also covers `reportMissingTools`, and `redact` applies to the missing-tool description. Needs `autotel` 9.11 or later, as does `autotel-skybridge`.
  - `autotel-posthog`: events keep their own timestamp.
  - `autotel-edge`: `autotel-edge/events` loads from CommonJS.

## 9.10.1

### Patch Changes

- 5ef7958: When `isError` accepts a thrown value, `trace` keeps a span status your code set. An explicit `ERROR` counts the call as failed in metrics, `operation.success` and tail sampling. autotel-tanstack leaves the request span `UNSET` when the client disconnects.

## 9.10.0

### Minor Changes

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

## 9.9.0

### Minor Changes

- 2f69e24: Add `trustIncomingTraceContext`. Set `init({ trustIncomingTraceContext: false })` on a service public clients reach directly and each incoming request starts its own trace: autotel deletes `traceparent`, `tracestate` and `baggage` before `@opentelemetry/instrumentation-http` reads them, on instances autotel loads and ones you pass in `instrumentations`. `instrumentHttp` from `autotel/diagnostics` takes the same option. The default, `true`, continues the caller's trace.

## 9.8.2

### Patch Changes

- 3639ef1: Feature flag decisions, coding-agent history and `autotel map` adapters.

  - **Feature flags.** `posthogCompatibility()` stores named flags as passive `posthog.feature_flags` JSON and emits no evaluations; you record decisions with `recordFeatureFlag`. `autotel-posthog/feature-flags` records the answers a server snapshot already holds, keeping `false`, unavailable results and SDK errors, with no extra PostHog call. Devtools (`GET /api/analysis/flags`, Compare tab) and autotel-mcp (`compare_feature_flags`) group evaluation logs by flag and answer, join each to the span that made it, and report a missing outcome as unknown. Span detail shows each decision. `autotel` omits an undefined evaluation value. PostHog baselines move to posthog-js 1.456.6 and posthog-node 6.3.0.
  - **Flagged replies.** With `--log-prompts`, `flagResponse` checks each `assistant_response` for overselling, justifying shortcuts, deflecting blame, avoiding work and faking understanding. A success claim with no shell command run for its prompt is `unbacked`. The Agents tab lists flagged replies per session.
  - **Side calls.** `query_source` separates the requests Claude Code makes for itself (title, suggestions, summaries, compaction). They count in session totals, `rollup.sideCalls` and `byQuerySource`, and stay out of `byPrompt`.
  - **What a request added.** A whole request body yields `request.added`: the prompt, `<system-reminder>` blocks, hook output and tool results since the last reply. `requestChanges` names a system-prompt or tool change between two requests. The billing-header block no longer counts toward `systemChars`.
  - **History search.** `searchSessions` finds sessions by prompt, reply, tool input and error text. Devtools serves it at `GET /api/agents/sessions`; autotel-mcp exposes it as `agent_sessions`. `autotel-devtools claude --log-prompts` also sets `OTEL_LOG_TOOL_DETAILS`.
  - **Map adapters.** Name an adapter in package.json (`"autotel": { "map": { "adapter", "options" } }`) or pass `--adapter`. Adapters implement `MapAdapter` from `autotel-cli/adapter`. The `context` check counts `requestCtx.setAttribute(s)` imported from autotel.
  - **New package `autotel-map-express-zod-api`** maps express-zod-api's `Routing` object: nested paths, method keys, method arrays, inline and imported endpoints, and spreads or calls into route functions. Options: `routing { file, export }`, `ambient`, `ignore`.

## 9.8.1

### Patch Changes

- 9ac5828: Query plans over postgres.js, semantic conventions 1.45, and the current OpenTelemetry JS releases.

  **autotel-drizzle**

  - `explain` captures plans when drizzle runs on postgres.js. Raw SQL goes through `sql.unsafe()`, and statements inside `db.transaction()` get their plan from a connection reserved with `sql.reserve()`, inside a rolled-back transaction with a lock timeout.
  - An integration suite runs drizzle over postgres.js and node-postgres against a real server: `POSTGRES_TEST_URL=postgres://... pnpm test:integration`.

  **autotel-aws**

  - Lambda spans carry the invocation ID as `faas.invocation.id`, the name semantic conventions 1.45 uses. Queries that read `faas.invocation_id` need the new name.

  **Dependencies**

  - OpenTelemetry JS SDK 3.1.1, the 0.301.2 experimental packages, `@opentelemetry/semantic-conventions` 1.45.0, `@opentelemetry/auto-instrumentations-node` 0.83.1.

## 9.8.0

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

## 9.7.1

### Patch Changes

- 83343d0: `shutdown()` resolves with a warning when the final flush times out or finds no collector, so your app exits cleanly when no collector is running. Other flush errors still reject.

## 9.7.0

### Minor Changes

- 571b886: Trace MongoDB commands and Mongoose transactions, and mark returned error Results on the span.

  **autotel**

  - `trace({ name, result: true }, fn)` marks the span ERROR and sets `error.type` when the function returns `{ ok: false, error }`.
  - One warning names an OTLP endpoint that refuses connections, with the command that starts `autotel-devtools`.

  **autotel-mongodb**

  - `traceMongoCommands(new MongoDBInstrumentation())` gives native driver spans (3 to 7) value-free `db.query.text` and the `db.collection.name` of the command they ran. It supersedes `serializeMongoCommand`, now deprecated, which shows the collection as `?`.
  - `serializeMongoPayload` and `mongoPayloadKey` give a Mongoose operation's text and hash key.
  - `serializeMongoStatement` keeps one entry per shape in `$or`, `$and` and `$nor`, and each entry of other arrays in order.

  **autotel-mongoose**

  - `mongoose.transaction` spans with `db.transaction.attempts` and `db.transaction.outcome`, plus commit and abort spans.
  - One `db.statement.hash` per write, whatever document it carries or fields it sets. Text shows written documents as `?`, shorthand updates as `$set`, and up to 512 characters of an update. Write hashes and text take new values.
  - `SerializerPayload.updatePipeline` holds an update that is a pipeline.

  **autotel-db**

  - `queryIdentity()` groups statements by collection as well as text, under new key strings.

## 9.6.0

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

## 9.5.2

### Patch Changes

- 6574e6b: **autotel-datacontract** (new): ODCS v3 data contracts with evidence.

  - `/runtime`: `createContractGuard` validates records and records the contract's track record as OpenTelemetry metrics and Logs API events.
  - `/db`: `auditDatabase` and `draftContractFromDatabase` work with any driver. Audits run verified statements; `tolerantSelect` writes named-column queries.
  - CLI and API: `lint`, `diff`, `check` (version bump against the change), `satisfies` (consumer expectations), `verify --record` (track record file), `json-schema`.

  **autotel-mcp-instrumentation**

  - Traces the low-level `Server` API and records `mcp.client.name` / `mcp.client.version`, including on stateless Streamable HTTP (`statelessClientIdentity`).
  - Session order: application (`resolveSessionId`, baggage `session.id`, `{ argument }`), then the agent's `session_id`, then the transport session, which tool spans now record as `gen_ai.conversation.id` by default. `sessionHandles: { inject: true }` keeps the agent fallback.
  - `captureModel`, `{ argument }` on `captureIntent` / `captureModel`, and `resolveOriginalTool` for caller-dependent schemas.
  - `redactPayload` and `redact` for captured content on server and client. Failure text is recorded with `captureErrorMessages: true`, now off by default.
  - `recordableError` export, used by `autotel-skybridge`.

  **autotel-aws**: `autotel-aws/durable` targets `@aws/durable-execution-sdk-js` 3 and `@aws/durable-execution-sdk-js-otel` 2.1. `durableFlush()` returns a plugin factory to register beside `createOtelPluginFactory()`.

  **autotel**: `flush()` flushes metrics with spans and logs, under the same timeout.

## 9.5.1

### Patch Changes

- 150bc3f: Errors thrown out of `trace()` now carry `error.type`, resolved the same way as `ctx.recordError()`, so thrown and recorded errors group together.

  - `error.type` (and the thrown span's `exception.type`) is the error's own `name`, otherwise its class. `{ name: 'Timeout' }` records as `Timeout`. An `error.type` you set before throwing stays.
  - Errors from `node:vm` or an iframe keep their name, message and stack.
  - Your original error reaches the caller and your `shouldKeepTrace()` unchanged, even when its getters throw. The span records the failure and ends.
  - An `isError` option that throws counts the value as a failure.
  - The exception event keeps the error's `code` as its `exception.type`.

## 9.5.0

### Minor Changes

- 30f6fd4: **autotel**

  - `ctx.event(name, attributes)` records an OpenTelemetry event correlated to the span, the same call as autotel-web's `s.event`. `ctx.track` stays product analytics for subscribers.
  - Events export by default once there is an endpoint. With `logs` unset, autotel's log exporter sends records with an `eventName`; `logs: true` adds every log record. `logs: false` turns it off and warns once when an event reaches no destination.
  - `ctx.event`, `transition()` history and feature-flag evaluations share one record shape: the name as `eventName`, body and `event.name`, at INFO.

  **autotel-mongoose**

  - A query or aggregate read through `.cursor()`, `for await`, `eachAsync()` or a stream gets one span that ends with the cursor.
  - `replaceOne()`, `distinct()` and `connection.aggregate()` are traced.
  - `server.address`, `server.port` and `db.namespace` come from each model's connection. `dbName`, `peerName` and `peerPort` override them.

  **autotel-devtools**

  - The trace hover card lists "Where the time went" in start order and skips spans under 1% of the trace. A trace with nothing beyond its name opens no card.
  - The span panel opens "Resource & auto" when the app set no attributes.

## 9.4.0

### Minor Changes

- 25a7255: **autotel-devtools**: Timeline rows and trace-list rows show only the span name; the attributes moved into hover cards. Hover a trace-list row, or press Space on the cursor row, for a card with the operation name, the services it crossed, the span where the failure started, the spans with the most self time, and the root span's attributes.

  **autotel-web**:

  - `autotel-web/metrics`: `initMetrics()`, `createCounter`, `createUpDownCounter`, `createHistogram`, `flushMetrics`, `shutdownMetrics`. Takes the service, endpoint and release from `init()` / `initFull()`, exports delta temporality to `/v1/metrics` every 15s and when the page is hidden, and stays out of the lean and full bundles.
  - `spanExporters` adds span destinations beside `endpoint`, each in its own batch. `propagator` sets the header format, e.g. B3.
  - The `span()` handle gains `event()`, a log record carrying the span's trace and span id.
  - Sessions take `maxDurationMs` and `onStart` / `onEnd` callbacks in both modes.

  **autotel**: With `logs: true`, `debug: 'pretty'` prints one line per log record beside the span trees, and `debug: true` prints the raw records. No endpoint needed.

## 9.3.0

### Minor Changes

- ec63862: Browser spans in Playwright tests, and readback helpers.

  - autotel-playwright records each page request as a CLIENT span under the test span, timed from Playwright's request timing. Console errors and warnings, and uncaught page errors, become log records through the Logs API, correlated to the test span, with an `otel-logs` annotation on the test. `otelBrowserSpans: false` turns it off.
  - It adds an `otel-trace-id` annotation, nests `step()` spans under the test span, and includes every span it starts in the `otel-spans` annotation.
  - `autotel-devtools/testing` adds `waitForSpan`, `findSpans`, `fetchSpans` and `clearTraces` over the receiver's readback. `waitForSpan` holds every request to its deadline; both helpers take a caller's `signal`. `GET /v1/logs` returns the logs the receiver holds.
  - `serializeSpan` keeps span events and `kind`; `autotel` re-exports the OpenTelemetry `logs` API.

## 9.2.0

### Minor Changes

- e3cf957: **autotel**

  - `createValueRedactor()` masks structured values, such as response bodies and serialized errors, with the span and log redaction rules. Call it before you write to stdout or a custom destination. It needs no `init()`.
  - `OTEL_NODE_RESOURCE_DETECTORS` takes a comma-separated list: `env`, `host`, `os`, `process`, `serviceinstance`, `all` or `none`. `init({ resourceDetectors })` sets the detectors in code.

  **autotel-aws**

  - SDK spans record the resource each call touched, following the OpenTelemetry AWS SDK conventions: S3 bucket and key, DynamoDB tables (batch, transact and DocumentClient included), SQS queue, SNS topic, Kinesis stream, Lambda function, Step Functions state machine and EventBridge bus. `aws.sdk.attempts` and `aws.sdk.total_retry_delay_ms` record retries. A custom service name keeps these attributes.
  - DynamoDB spans set `db.system.name` to `aws.dynamodb`.
  - `autotel` moves to a peer dependency, and the AWS SDK client peers accept `^3.300.0`.

## 9.1.0

### Minor Changes

- 80a7f9a: Server events and spans join the visitor's PostHog session.

  - `autotel`: `track()` copies baggage allowed by `events.enrichFromBaggage`, as `Event` does.
  - `autotel-posthog`: `PostHogSubscriber` sends `session.id` as `$session_id`. An event with no user id goes out personless under its session id, or a fresh UUID, so userless events keep separate profiles. `captureException()` without a `distinctId` does the same. Trace and session ids in their exact shape skip value-pattern redaction; `redactPaths` covers every field.
  - `autotel-effect`: `webHandler` wraps `HttpRouter.toWebHandler` for Vercel and Lambda. It activates the request's baggage from the server span down, gives handlers `WaitUntil` for work after the response, and flushes spans through the platform's `waitUntil`, or before returning on Lambda. `baggageMiddleware` does the baggage half for `HttpRouter.serve`, and `runtime()` builds a `ManagedRuntime` for effects started from Promise-based callbacks.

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

### Minor Changes

- 092e810: Canonical log lines sent through the OTel Logs API no longer repeat what an OTLP record already carries.

  - Each record now belongs to its span's trace through the record's own trace context, even when the span ends after its request's context is gone. Before, such a line had no trace context at all.
  - `traceId` and `spanId` are no longer copied into the record's attributes. Every OTLP backend reads them from the record's trace context.
  - Resource attributes (`service.name`, `service.version`, and so on) are no longer copied into the attributes either. The record's resource already holds them. In Loki, the copies showed up as `*_extracted` fields.

  `correlationId` stays: OTLP has no native field for it. Lines sent to a `logger` (pino, console) are unchanged, as are the events passed to `shouldEmit` and `drain`.

  **Migration:** queries that filter on the `traceId` or `spanId` log attribute should use the backend's trace id field instead, such as `trace_id` in Loki. If your LoggerProvider was built with a different resource than your tracer, set `canonicalLogLines.includeResourceAttributes: true` to keep copying them.

- 6e32484: `setHttpServerRoute(route)` hands a matched route to the HTTP server span `@opentelemetry/instrumentation-http` opened, which then records `http.route` and is named `METHOD route`. The framework adapters call it, so their requests can be grouped and joined by route.
- 092e810: Tie a request rejected before routing to its session and user.

  - **autotel**: an HTTP server span that fails (4xx other than 404, or 5xx) before any route was recorded, such as a 401 from auth middleware, is named from its path with ids replaced (`GET /users/:id/clients`) and carries `url.template`; `http.route` stays unset. Successes and 404s without a route keep `METHOD`. Express route handlers keep their span again (`ignoreLayersType` now defaults to `['middleware']`): an ignored layer records no exception, so a handler's thrown error was missing from the trace. Use `requestCtx` for request-wide attributes set inside a handler. `init({ baggage: { keys, prefix? } })` copies only the listed baggage keys onto spans, so a browser cannot set server-owned attributes such as `user.id` through the header. In development, a span dropped by its own `trace()` sampler while its parent is exported warns once that the trace is incomplete.
  - **autotel-web**: `identify(userId, attributes?)` and `clearIdentity()` tag every later span, log and event with `user.id`. `session: { propagate: true }` sends `session.id` in the `baggage` header (same-origin plus `baggage.allowedOrigins`), so with `init({ baggage: { keys: ['session.id'] } })` the API's server spans carry it. Full mode now sends baggage on XHR (axios), not only on `fetch`.

- 3c872f2: Span and route names that group in every backend.

  - **autotel**: `setHttpServerRoute(route, { keepExisting: true })` keeps a route already recorded, and `captureHttpServerRoute()` in `autotel/testing` tests the handoff. `httpClientUrlTemplate` names outbound `http` and `fetch` spans `{method} {url.template}`. `spanEnrichers` receive `onEnding`. A hand-built `ExpressInstrumentation` gets the default `ignoreLayersType`. The `default` and `strict` redactor presets cover bank details and date of birth.
  - **autotel-adapters**: a fuller route already on the server span, such as Express instrumentation's template across nested routers, stays.
  - **autotel-backends**: `otlpRelay` forwards the browser's `user-agent`.
  - **autotel-datadog**: `datadogNames()` from `autotel-datadog/names` sets Datadog's `resource.name` on outbound HTTP and MCP spans and `operation.name` on internal spans.
  - **autotel-devtools**: the logo and favicon are 🔭.
  - **autotel-mongoose**: `instrumentHooks: true` traces every hook except `init`, which fires once per hydrated document. Pass `{ exclude: [] }` to trace it.
  - **autotel-tanstack**: server functions are named `METHOD /_serverFn` with the function id as an attribute. With `router: getRouter()`, requests take their matched route, `basepath` and `rewrite` included, and request spans run under the HTTP server span.
  - **autotel-web**: full-mode fetch and XHR spans with an id in the path are named `METHOD /clients/:id` with `url.template`, lean-mode spans `browser /clients/:id`, and `urlIdPatterns` adds id formats. `captureException()` records an `exception` span, failed chunk loads group as `chunk_load_error`, lean-mode spans carry the response status, and web-vital targets stay under 100 characters.

## 8.8.1

### Patch Changes

- 8feeb23: - Exporters print one warning when a backend rejects an export (HTTP 401, 403 or 404; gRPC `UNAUTHENTICATED`, `PERMISSION_DENIED` or `UNIMPLEMENTED`), naming the signal, endpoint and response.
  - `attributeRedactor` redacts span event and link attributes as well as span attributes.
  - `traceConsumer({ extractBaggage: true })` runs the handler under the W3C baggage from the message's `baggage` header.
  - `createTraceCollector()` spans record `recordException()` as an `exception` event.

## 8.8.0

### Minor Changes

- 89cb674: `autotel`:

  - `createMemoryExporter()` records span links on `RecordedSpan.links`.
  - `traceConsumer` reads lag from the message's own partition, and `messaging.kafka.consumer_lag` counts the messages after the current one, matching `kafka-consumer-groups`.
  - `ordering.detectOutOfOrder` marks a message that arrived after a later one with `messaging.ordering.out_of_order`, and a skip ahead with `messaging.ordering.gap_count`. `ordering.detectDuplicates` tracks each consumer group on its own.
  - Producer and consumer spans add `messaging.destination.partition.id` and `messaging.kafka.offset`, and a failing handler sets `error.type` and calls `onError`.
  - `ConsumerConfig.onDLQ` is deprecated: call your own code after `ctx.recordDLQ()`.
  - `traceStep` records each step's position in its workflow as `workflow.step.index`, from 0 in run order.

  `autotel-aws`: `SQSConsumer.processMessages` runs each message under a CONSUMER span named `process <queue>` (it was `sqs.process`), linked to its producer, with `recordRetry`, `recordDLQ` and `recordReplay` on the handler's context. A failing message records its error on its span and stays on the queue for redelivery, the rest of the batch runs, and `processMessages` resolves with the number of messages that succeeded.

  New package `autotel-kafka`: the Kafka instrumentation from `autotel-plugins/kafka`, with the same API. Spans and metrics report the instrumentation scope `autotel-kafka`. `instrumentConsumerEvents` reads KafkaJS group, member, leader and partition-count payloads, records each event as a span when you give no `lifecycleSpan` (and requires one for `mode: 'events'`), and records `consumer.disconnect` as a lifecycle event. A `consumer.crash` records the error KafkaJS sends with it.

  `autotel-plugins`: `autotel-plugins/kafka` and the root entry's Kafka exports re-export `autotel-kafka` and are deprecated. Import from `autotel-kafka`. The package no longer depends on `@opentelemetry/instrumentation` or `@opentelemetry/semantic-conventions`.

  `autotel-subscribers`: the architecture snapshot records what each observed consumer did with its deliveries (`failed`, `retried`, `deadLettered`, `replayed` and the top ten `deadLetterReasons`), and a `workflows` map of each `traceWorkflow` run by end status and each step's failures, skips and compensations. The consumer join reads `messaging.destination.template` when a span sets it, so per-run topics count as one channel.

## 8.7.0

### Minor Changes

- d753d18: **autotel**

  - `init({ tailSampling: { traceTimeoutMs, maxBufferedSpans } })` sets the tail sampler's limits, so a long-running job keeps its whole trace until `shutdown()` decides it. When the buffer fills, the sampler decides the oldest trace on the spans it has once its root ends.
  - `processHandlers` ends the spans still running on SIGTERM, SIGINT or a fatal error, with ERROR status and `error.type`. A stopped job exports its whole trace.
  - `shutdown()` waits up to 10s for the SDK. Set the limit with `init({ shutdownTimeoutMs })` or `shutdown({ timeout })`.
  - `requestCtx` in a batch job or queue consumer tags the local root `trace()` started, and it stays within one trace across `withNewContext()`.
  - A process started with `TRACEPARENT` (and `TRACESTATE`, `BAGGAGE`) continues that trace. Opt out with `init({ traceContextFromEnv: false })`.
  - `service.version` reads `SERVICE_VERSION`, `DD_VERSION`, `APP_VERSION` or the deployed commit before package.json. An explicit `version` and `OTEL_RESOURCE_ATTRIBUTES` take precedence.
  - Metrics sent to a Datadog intake host use delta temporality. `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` takes precedence.
  - Default PII redaction matches the production environment in any letter case.
  - `ctx.addLink()` and `ctx.addLinks()` accept `null` and `undefined`, so `createLinkFromHeaders()` passes straight in.

  **autotel-aws**

  - `autoInstrumentAWS()` finds the SDK's base Client beside each installed `@aws-sdk/client-*`, including pnpm's isolated installs and `@smithy/core/client` in current SDKs, patches each Smithy version in use, and forwards every argument to `send`.

## 8.6.2

### Patch Changes

- a42d45f: - `autotel-adapters/next` adds `withAutotelAction(name, action)` for server actions: span `action.<name>`, no HTTP fields, `useLogger()` inside, one wide event per call, and `redirect()`/`notFound()` as non-errors. `withAutotel()` reads its first argument as the request when it has a `url` and `headers`.
  - Cloudflare native tracing uses `span.spanContext()`, `setStatus()` and `updateName()`. `ctx.traceId` and `ctx.spanId` carry the ids Workers Observability shows, and `ctx.correlationId` derives from the trace id, with the `cf-ray` id as the fallback. `recordException` passes strings and `{ code, message }` objects through to the runtime.
  - `log.error()` reaches Cloudflare Workers Issues once per error: through the native span's exception, or through `console.error` when the span cannot record one natively (OTLP mode, traces off).
  - `log.set()` copies plain objects into the request context, so later calls leave the caller's objects untouched. A `Date` or class instance replaces the previous value, cycles are cut, and a `__proto__` key stays out of `Object.prototype`. The same applies to the edge execution logger and to `defineEnricher`.
  - Redaction: the email and JWT patterns run in linear time, the email pattern leaves pnpm store paths such as `foo@1.2.3` alone, and bearer tokens and IBANs mask whole before the card and JWT patterns run.
  - `autotel-mcp` retries a 408 from a backend, as it does a 429.
  - `autotel --version` and `autotel schema` report the installed `autotel-cli` version, read from its `package.json`.

## 8.6.1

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

## 8.6.0

### Minor Changes

- d62deb1: **autotel**

  - `init()` registers the OpenFeature hook when `@openfeature/server-sdk` is installed and turns on log export for its `feature_flag.evaluation` events. `logs: false` keeps export off, `openFeature: false` skips the hook, and `openFeature: { includeValue: true }` passes options.
  - `span()`, `withNewContext()`, `finalizeSpan()`, the decorators and the db helpers keep a status the code set on the span, and mark it OK when nothing chose one.
  - `recordFeatureFlag({ key, value })` records onto the active span with no `ctx`. Passed a span, it emits every evaluation as a log record.
  - Each evaluation emits a complete event. The span keeps its first evaluation, and `error.type` goes on the event, taken from OpenFeature's error code.
  - `feature_flag.result.value` goes on when the flag has no variant and is opt-in beside one (`includeValue`). `feature_flag.set.id` and `feature_flag.version` come from the provider's `flagMetadata`.

  **autotel-posthog**

  - `posthogCompatibility({ featureFlags })` reads flags with `send_event: false`, so a span label never counts as an experiment exposure. A multivariate answer goes on as `feature_flag.result.variant`.

  **autotel-adapters**

  - `autotel-adapters/hono` reads the matched route through the app's own copy of Hono when the two differ, and warns once.

  **autotel-devtools**

  - `/v1/logs` and `/v1/traces` store an empty OTLP value as `null`. A log record, span or metric point that cannot be stored is set aside with a warning naming the reason, and the rest of its batch is kept. A trace whose root span is set aside shows as partial.

  **autotel-cli**

  - `autotel map` keeps each framework adapter in its own file. Output is unchanged.
  - `collector --kind` accepts only the catalog's kinds, `query traces|spans --status-code` accepts `OK`, `ERROR` or `UNSET`, and `health --otlp-encoding` falls back to the backend default for an unknown encoding.
  - The `score` error's `expected` field is flat: `{ operationName, serviceName, tags, hasError }`.
  - The Sentry preset calls `Sentry.setOpenTelemetryContextAsyncContextStrategy()`, so captured errors join the active trace.

  **autotel-sentry**

  - The docs and setup call `Sentry.setOpenTelemetryContextAsyncContextStrategy()` after `Sentry.init()`, so captured errors carry the active span's trace and span ids. `example-sentry` sends pino logs to Sentry on the same trace.

## 8.5.0

### Minor Changes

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

## 8.4.1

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

## 8.4.0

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

## 8.3.0

### Minor Changes

- dfea242: **autotel**

  - Sampling decides whole traces, auto-instrumented spans included. `TailSamplingSpanProcessor` holds a trace until its local root and every span started under it end, then keeps or drops all of it. A child that fails or calls `forceKeep()` after the root returns still keeps the trace. With `sampling` set, HTTP, database and queue roots follow the same rules as `trace()` roots: errors and slow traces stay, the rest at the baseline rate. Services that rely on auto-instrumentation send fewer spans. With no sampler set, autotel keeps everything.
  - `AdaptiveSampler` hashes the trace id for its baseline, so nested spans and services on the same rate agree. `SamplingContext` gains `traceId`.
  - `autotel.debug` baggage keeps the whole trace.
  - `TailSamplingSpanProcessor` options: `sampler`, `maxBufferedSpans` (default 20,000) and `traceTimeoutMs` (default 30 s). `init()` gives a `TailSamplingSpanProcessor` in your own `spanProcessors` its sampler.
  - `spanFilter` keeps trace shape: filtering a local root such as `GET /health` drops its trace, and filtering a middle span re-parents its children to the nearest kept ancestor.
  - Telemetry policies accept `metric` targets (OTEP 4738) with a boolean `keep`, matched per data point on `metric_field`, `metric_type`, `datapoint_attribute`, resource and scope attributes. `init()` applies them to the exporters it builds; wrap your own in `PolicyMetricExporter` from `autotel/policy`.
  - `trace(fn)` and `withTracing()` name a span after the `const` it is assigned to, from source and from the built package in ESM and CommonJS.
  - `init()` warns once when a tail sampler is configured and none of your `spanProcessors` holds a `TailSamplingSpanProcessor`.

  **autotel-edge**: a `WorkerTracerProvider` built with span processors records spans with a parent-based, always-on head sampler, without a `setHeadSampler` call.

  **autotel-cli**: `autotel add --no-install` skips installing packages.

  New `production-observability` skill, skills aligned with the current APIs, and a CI check that every import in a skill resolves to a real export.

## 8.2.2

### Patch Changes

- eab108d: Update dependencies to their latest releases.

## 8.2.1

### Patch Changes

- c45d662: - `autotel-cloudflare`: `instrumentWorkflow` with `nativeTracing: 'off'` registers the OTLP provider itself and exports the run and step spans before `run()` resolves. Step calls and RPC methods on an instrumented service binding go through `Reflect.apply`, which RPC stubs support.
  - `autotel-edge`: `startSpan` and `startActiveSpan` read the native-tracer opt-out from the context you pass, so `withoutNativeTracer()` keeps a span on OTLP. Overlapping flushes of one trace export it once.
  - `autotel`: `flush()` also flushes batched log records, including from a logger provider registered by a custom `sdkFactory`. Spans and logs flush independently under the same timeout.

## 8.2.0

### Minor Changes

- 77093ad: `autotel-aws/durable` adds Lambda durable functions support on top of AWS's OpenTelemetry plugin (`@aws/durable-execution-sdk-js-otel`):

  - `durableFlush()` flushes autotel at the end of each invocation.
  - `autotelContextExtractor` keeps the trace from Lambda's X-Ray header, lets autotel's sampler decide, and puts an execution started by `ctx.invoke()` with `withInvokeTraceContext()` in the caller's trace.
  - `durableExecutionContext(event)` gives a consumer of `Durable Execution Status Change` events the execution's trace.

  In `autotel`, a span under a parent in the same process keeps the parent's sampling decision, so a trace stays whole. A root span, or a span under a remote parent, asks the configured sampler as before.

## 8.1.0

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

- 86124a8: - `withTracing()` types the wrapper from the factory: an async handler gives `(...args) => Promise<T>`, a sync one `(...args) => T`, and one that returns either gives `(...args) => T | Promise<T>`.
  - `createTraceCollector()` registers the W3C trace-context and baggage propagator, so `propagation.inject`/`extract` work in tests without `init()`. A propagator the test set stays in place.

## 8.0.0

### Major Changes

- db02467: Logger setup and `autoInstrumentations` that do what they say.

  **`autoInstrumentations: [...]` is an allowlist.** Only the names you list load. Add `'http'` for per-request server spans and the canonical log lines built on them, or pass `true` for every instrumentation. The object form keeps its meaning: `{ http: { enabled: false } }` loads everything except http. `init()` warns when a listed name loads nothing, such as a typo or `'fastify'`, which `@opentelemetry/auto-instrumentations-node` does not provide.

  **Application loggers.** Give pino, winston or bunyan trace context with `autoInstrumentations` and create the logger in its own module after `init()`. The `logger` option carries autotel's own diagnostics only, and canonical log lines go to `canonicalLogLines.logger` or the OTel Logs API. Pino passed as `logger` now works, because autotel calls its methods on the logger.

  **Startup warnings.** `init()` prints setup warnings to the console when you pass no `logger`, and respects `silent`. It warns when an ESM app starts without `--import autotel/register`, when a logger it instruments loaded before `init()`, and when `@opentelemetry/auto-instrumentations-node` is missing. ESM detection reads the entry file's extension first, so a `.cjs` entry in a `"type": "module"` package counts as CommonJS.

  **Embedded devtools.** `devtools: { embedded: true }` binds the configured port and warns when it can't, so exporters and the server always agree on the port. `createDevtools` takes `maxPortTries` (default 20). Embedded mode needs a fixed `devtools.port`.

  **`autotel init`.** The CLI lists every detected logger and library in `autoInstrumentations`, plus `'http'`, and auto-instruments pino like winston and bunyan.

  **Docs and examples.** The pino, winston and bunyan examples, the Express and Fastify guides and the logging guide use this setup. Winston OTLP export needs `@opentelemetry/winston-transport`.

## 7.10.1

### Patch Changes

- 0472a97: Add `autotel-skybridge`. `skybridgeTracing()` traces tool calls, resource reads and prompts in Skybridge MCP Apps, parents each span to the caller's `_meta` trace context, and puts the original exception and structured error fields on the span.

  `autotel-mcp-instrumentation` exports `traceMcpHandler()` for frameworks with a request hook. An `isError` tool span carries the failure text as its status message. The duration metric keeps client-supplied names out: a request the SDK rejects takes the bare method name, and resource URIs stay on the span.

  `autotel` treats a span with a remote parent as a root for `flushOnRootSpanEnd` and `forceFlushOnShutdown`, so a serverless server exports the spans of each request. When an operation sets an `ERROR` status and returns, `trace()` records `operation.success: false` and `error: true`, and metrics and tail sampling count it as failed.

## 7.10.0

### Minor Changes

- 32cf958: Issues for every autotel runtime: failures group into issues you can triage, resolve and hand to a coding agent.

  - **Signals.** `console.error(err)` inside a span records a handled exception (`captureConsoleErrors`). A log line repeated past `logFloodThreshold` in one invocation records `autotel.LogFlood`, and a Durable Object alarm running in a loop records `autotel.RunawayAlarm` (`runawayAlarm`).
  - **autotel-devtools.** Groups thrown and handled exceptions, 5xx responses, error logs and detector reports into issues with status (active, resolved, ignored), counts, trend, versions and affected users. Automations send an issue after N occurrences or when it returns after a quiet period, to a signed webhook, a Claude Code routine, Cursor, Devin, Slack or PagerDuty, with retries and run history. Stack traces map back to source through local bundle maps or `AUTOTEL_DEVTOOLS_SOURCEMAPS`. New exports: `autotel-devtools/issues` and `autotel-devtools/sourcemaps`.
  - **autotel-mcp.** `list_issues` and `get_issue` use the same fingerprint as devtools and read its stored status. The collector, Tempo and Jaeger backends keep exception events, and `AUTOTEL_ISSUES_DESTINATION` sends issues from any backend, with persisted state.
  - **Cloudflare.** Native tracing uses the span methods the runtime provides, nests spans from Durable Objects, Workflows and entrypoints, and writes the handler body to the invocation's root span, so Workers Issues shows `user.id` and request context. `autotel-cloudflare/tail` observes Workers with no SDK through a Tail Worker.
  - **autotel-effect.** Supports Effect 4.0.0.

  **Migrating (autotel-devtools):** call `aggregator.addTrace(trace)` in place of `addErrorsFromTrace(trace)`, and `aggregator.add(occurrence)` with the `Occurrence` type from `autotel-devtools/issues` in place of `addError()`. `ErrorGroup` gains a `source` field.

  **Migrating (autotel-edge):** `ensureGlobalContextManager()` returns `void`; read the active context from `@opentelemetry/api` instead.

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

## 7.9.0

### Minor Changes

- 5c6efd2: `requestCtx` attributes now reach every span the request starts afterwards, such as handlers, database calls and outgoing HTTP. Set `user.id` in auth middleware and you can filter on it anywhere in the trace. The copy stays in-process and never rides baggage. A span's own value for a key wins.

  New in `autotel-genai`: `runConversationSignals()` and `CONVERSATION_SIGNAL_QUESTIONS` ask five yes/no questions about a conversation (frustration, follow-up, disagreement, resolved, agent corrected) in one pass through an evaluation model such as TypeSafe Jev. `wrapEvaluationModel` accepts `booleanThresholds`, so each answer lands as a `gen_ai.evaluation.result` labelled `yes` or `no`.

## 7.8.0

### Minor Changes

- c9323a9: New package `autotel-bedrock`: `bedrockCompatibility()` normalises inference-profile ids and ARNs to the foundation model and adds `cloud.*` attributes; `bedrockProviderAttributes` records Bedrock's own stop reason, whether a guardrail intervened and which one; `BEDROCK_PRICING` prices the models that exist only behind Bedrock.

  `autotel-genai`: `autotelTelemetry({ providerAttributes })` hands the provider's raw finish reason and `providerMetadata` (from the model call's result or its stream's `finish` part) to a hook that adds attributes to the `chat` span. `subscribeAiTelemetry` reads the unified finish reason from AI SDK 7 model responses. `wrapEvaluationModel` and `evaluationScore` for evaluation calls.

  `autotel-aws`: `wrapHandler` and `traceLambda` flush telemetry before the handler returns, so spans export before Lambda freezes the sandbox (`{ flush: false }` opts out); a flush that fails leaves the handler's own result or error in place.

  `autotel`: `init()` registers providers through its own `AutotelSdk`, so bundles that contain `init()` no longer carry the gRPC, Prometheus and file-config exporters `@opentelemetry/sdk-node` imports. `sdkFactory` still accepts a `NodeSDK` built from the same options. `shutdown()` flushes every provider before shutting it down.

## 7.7.1

### Patch Changes

- a72aaef: `trace()`, `withTracing()` and `dbClient()` resolve the tracer per call, so a wrapper created at module load honours a `configure({ tracer })` made afterwards. `createTraceCollector()` records spans from modules imported before it was created, and registers the SDK's `AsyncLocalStorageContextManager` when none is active, so the ambient `ctx`, parent/child nesting and `context.bind()` work in a jest or vitest project that never called `init()`. `@opentelemetry/context-async-hooks` is now a dependency. The `require` condition of every export points at the `.d.cts` declarations, so CommonJS consumers under `module: Node16` type-check.

  `autotel map` reads CommonJS bindings: `const { trace } = require('autotel')`, aliased destructuring and `const autotel = require('autotel')` count the same as `import` declarations, and a bare `require('passport')` marks the file as handling auth.

  `autotel-mcp`: `find_anomalies`, `find_errors`, `check_slos` and `explain_slowdown` take `serviceName`, the argument name every other tool uses; `service` is removed. `score_span_instrumentation` accepts `{ traceId, spanId }` from any search or diagnosis result as well as a span object, and scores without asking for a `trace.id` tag. A single-span result keeps the span's own attributes on the span and hoists only resource-convention namespaces (`service.*`, `host.*`, `process.*`, ...).

  Docs and skills: every command reads `npx autotel-cli <command>`, the package that has the `bin`. The `autotel-terminal` skill, README and `renderTerminal()` JSDoc show the `StreamingSpanProcessor` created before `init()` with its stream passed explicitly, plus the `import()` form a CommonJS app uses for the ESM-only package.

## 7.7.0

### Minor Changes

- 0fc0c29: Instrument a request from anywhere in it, with values as rich as the data.

  - **`requestCtx`** is the ambient `ctx` aimed at the **request** span, for
    context that describes the whole request — the authenticated user, the tenant,
    the plan — set from a shared middleware. `ctx` keeps pointing at the span the
    code is in, so both are available at once. Outside a request it falls back to
    the active span, and with nothing active the methods no-op, so the same call
    runs under `vitest` and under a plain `node server.js`.

    ```typescript
    app.use((req, _res, next) => {
      requestCtx.setAttributes({ user: req.user }); // on GET /users/:id
      ctx.setAttribute('auth.cache_hit', cached); // on the middleware's own span
      next();
    });
    ```

  - **Attribute values may be objects, `Map`s, `Set`s and `Date`s.**
    `ctx.setAttribute('user', user)` records `user.id`, `user.plan`, … — the
    dot-notation rule the request logger and structured errors already follow, so
    nothing needs flattening by hand. Conversion is total: a value that cannot be
    represented is recorded as a marker rather than raised at the call site.

  - **Express layer spans are ignored by default**
    (`ignoreLayersType: ['middleware', 'request_handler']`), so `ctx` inside a
    middleware already means the request and a pile of noise spans goes away with
    it. `express: { ignoreLayersType: [] }` asks for per-middleware timing back.

  - **`autoInstrumentations` takes per-instrumentation options**, and expands short
    names to package names, so `{ express: { ignoreLayersType: [] } }` reaches the
    instrumentation's own constructor.

  - **`autotel-web` never traces or propagates to the configured OTLP paths**, so
    reading the telemetry never becomes telemetry. `collectorOwnsOrigin: true`
    extends that to the collector's whole origin, for one that serves its UI and
    query API beside `/v1/traces`.

  - **`autotel-genai` records `gen_ai.system_instructions` from the AI SDK's
    standardized prompt**, in each shape `instructions` allows, through both the
    `Telemetry` integration and the tracing channel, under the existing
    content-capture gate.

  - **`registerModelPricing()`** registers prices process-wide, for models the
    built-in table cannot know, and `gen_ai.usage.cost.unpriced_model` names a
    model whose cost could not be priced.

## 7.6.2

### Patch Changes

- ec24ab1: Carry rich values onto the attributes autotel emits.

  A `Map` now flattens to dot-notation keys the way a nested object does, and a `Set` is read as the array it carries. This holds across every path that turns a value into an attribute — `flattenToAttributes`, `flattenMetadata`, `toAttributeValue`, and the edge execution logger — so the same input gives the same attributes wherever it is attached: structured error details, request logger fields, execution log lines, and spans.

  `Effect.annotateLogs` values flow through the same helper, so an exported log record carries the shape the rest of autotel emits: nested objects as dot-notation keys, a `Date` as an ISO string, an `Error` as its message. The log severity mapping comes from `@effect/opentelemetry` rather than a local copy.

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.

## 7.6.1

### Patch Changes

- cb05004: Show one tracing shape across the examples, the agent docs, and the skill.

  Reusable work is wrapped with `trace('operation.name', fn)`, and the span is
  read through the ambient `ctx` import:

  ```ts
  import { trace, ctx } from 'autotel';

  export const createUser = trace('user.create', async (data) => {
    ctx.setAttribute('user.id', data.id);
    return db.users.create(data);
  });
  ```

  `ctx` resolves the active span at property access, so a helper several frames
  inside a traced body reaches the same span without being handed anything, and
  `getRequestLogger()` reads that span when called with no arguments.

  `withTracing({ name })((ctx) => fn)` keeps its place for wrappers that want the
  context as an argument, and `instrument({ key, fn })` remains the options form
  of the wrapper. `AGENTS.md`, `docs/AGENT-GUIDE.md` and
  `.claude/skills/autotel` now name when each one fits.

  The `apps/book-chapters` examples run on these forms, under explicit span
  names, and `pnpm --filter @autotel/book-chapters test` covers every one.

## 7.6.0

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

## 7.5.0

### Minor Changes

- a271e71: Trace Chrome's built-in AI APIs, stop exporting to collectors nobody
  configured, and fix four ways browser telemetry went missing.

  ## New package: autotel-builtin-ai

  OpenTelemetry instrumentation for
  [Chrome's built-in AI APIs](https://developer.chrome.com/docs/ai/built-in).
  Traces `availability()`, `create()` and every session method across all eight
  built-in AI globals, and records the facts the platform does not keep:

  - **Whether an availability guard was passed the options it was guarding.**
    `availability()` answers for the options you hand it, not for model readiness,
    so `availability() !== 'available'` — the guard Chrome's own docs show —
    refuses on browsers where the call would have worked.
  - **How long `create()` blocked on a model download.** 190,163 ms measured,
    against 1–3 ms warm.
  - **Whether a download monitor firing meant a download happened.** It fires
    either way, so a progress bar flashes 0→100 for returning visitors.
  - **Time to first token** on streaming calls, which exists only while the stream
    is running.
  - **Whether a session could report its own sampling mode.** `samplingMode` reads
    back `null` when `topK` or `temperature` was used.

  Two entry points, matching `autotel-webmcp`: the default wires autotel-web's
  `span()` in, and `autotel-builtin-ai/core` takes your own span factory with no
  telemetry dependency. Payload capture is off by default.

  ## No endpoint means no export

  With no endpoint from `init()`, YAML or `OTEL_EXPORTER_OTLP_ENDPOINT`, autotel
  now exports nothing. The Node SDK's default is the opposite: leave the processor
  lists unset and it installs its own OTLP exporter aimed at
  `http://localhost:4318`, so "no endpoint configured" quietly became "export to
  localhost" — a doomed request per batch, forever, with no error naming the
  cause. Autotel passes empty processor lists for **both traces and logs**
  instead. `OTEL_LOGS_EXPORTER` is still left to govern itself, because that is
  the specification's own switch.

  Not exporting and not tracing are different things, so a `TracerProvider` is
  still registered when there is nothing to export. Without one nothing records,
  `traceparent` stops being injected, and a service with no endpoint of its own
  can no longer pass the trace to the next one.

  A caller's explicit `spanProcessors: []` is a real off switch too; empty and
  absent used to be indistinguishable.

  ## Canonical log lines to a logger and OTLP at once

  `canonicalLogLines.logger` now takes an array, and the new `canonicalLogLines.otel`
  sends the same wide line through the OpenTelemetry Logs API alongside it — so a
  platform's own log view keeps the lines while OTLP carries them to Loki or
  another backend. It defaults to `true` only when no `logger` is given, which is
  the previous either/or behaviour. Setting `otel: true` also wires the endpoint's
  log exporter, unless `logs: false` says otherwise; without that the lines went
  to a no-op provider and never arrived. A failing logger no longer stops the
  others from receiving the line.

  ## autotel-backends

  `createGrafanaConfig()` no longer doubles the signal path when the endpoint you
  paste already ends in `/v1/traces` — traces went to `/otlp/v1/traces/v1/traces`
  while logs, built from the stripped base, arrived correctly.

  Every preset that selects a non-default `protocol` now names the optional peer
  dependency it needs, in the JSDoc and in the error thrown when it is missing.
  Bundlers do not follow the lazy `require` that loads those exporters, so they
  have to be direct dependencies of the application — and the failure otherwise
  surfaces at `init()`, which in a serverless app means the first traced request
  in production.

  ## autotel-web fixes
  - **`endpoint: ''`** is honoured as the documented same-origin configuration
    again, rather than read as "no endpoint". It was disabling every export in
    lean mode: spans, logs and events, silently.
  - **Full mode beacons on the way out**, as lean mode already did. Events and
    console logs sit in a 2-second batch and a page being navigated away from has
    no next tick, so the end of every visit — `session.end` included — was exactly
    the part that never arrived.
  - **A partial remote frustration override no longer disables the other
    detector.** Remote `{ captureDeadClicks: false }` stopped rage clicks too,
    even though their remote value was absent and documented to leave the local
    setting alone.
  - **A failed model stream is recorded as a failure.** The source erroring left
    the span either successful or open forever, while the caller saw a broken
    stream.
  - **`debug` plus `captureConsoleLogs` no longer loops.** The exporter narrates
    each flush on the console, and exporting its own narration queued the record
    that caused the next flush, for as long as the page was open.

## 7.4.0

### Minor Changes

- 29546bf: Emit browser telemetry under the names and signal types OpenTelemetry already
  defines, add the signals it has no name for, and stop losing data on the way out.

  ## Canonical names, emitted as events

  Every browser signal had a specification name and was going out under a
  homegrown one — so a dashboard built on the conventions found an empty panel and
  read it as "this never happened".

  | before                                    | now                                                     |
  | ----------------------------------------- | ------------------------------------------------------- |
  | span `click: x`, `user.interaction.type`  | `app.widget.click` + `app.widget.*` / `app.screen.*`    |
  | `web_vitals.lcp` on one shared span       | `browser.web_vital` per metric, with `delta` and `id`   |
  | span `long_task`, `long_task.duration_ms` | `app.jank` + `app.jank.period` / `.threshold` (seconds) |
  | `session.id` only                         | plus `session.start` / `session.end`                    |
  | `feature_flag.<key>` (autotel-posthog)    | canonical `feature_flag.*` + `feature_flag.evaluation`  |

  **These are log records, not spans.** An OpenTelemetry event _is_ a log record;
  a zero-duration span is invisible to event dashboards and produces nothing at
  all in lean mode. Query them where your logs are. `packages/autotel-web/src/semconv.ts`
  is the source of truth, pinned by a test.

  **Breaking for queries, not for types.** Anything matching the old span names or
  attributes needs updating.

  ## New in autotel-web
  - **`captureFrustration`** — dead and rage clicks as
    `app.widget.click.frustration`. A click that does nothing runs no code, so the
    trace is empty exactly where the user is stuck; no tracing backend can produce
    this for itself.
  - **`breadcrumbs`** — a byte-bounded trail of clicks and console output,
    attached to exceptions as `exception.breadcrumbs`.
  - **`captureEngagement`** — `browser.page_engagement` with scroll depth **and**
    content depth: on a page shorter than the viewport nothing scrolls, so scroll
    depth alone reads a fully-read page as a bounce.
  - **`captureConsoleLogs`** — `console.*` as OTLP log records. The package had a
    trace signal and no log signal at all.
  - **`remoteConfigUrl`** — sampling and capture toggles from a JSON file you
    already serve, cached and applied synchronously on the next visit. Capture
    toggles let remote win both ways; suppression rules are additive only, because
    there the failure mode is silently losing errors.
  - **`browser.*` resource context**. `user_agent.*` is left to the collector,
    which has a real UA database.
  - **Session-consistent sampling.** `sampleRate` hashes `session.id` (or a
    private page key when sessions are off) and covers spans, logs and events
    alike. Random per-span sampling kept a tenth of every session and left none
    reconstructable.

  ## New in autotel

  `autotel/feature-flags` — `recordFeatureFlag()` and `autotelOpenFeatureHook()`
  emit the canonical `feature_flag.*` attributes plus a `feature_flag.evaluation`
  log record, so a rollout can be split by variant in any backend. Values keep
  their type, reasons are normalised to the registry's lower snake case, and
  `feature_flag.error.message` replaces the deprecated
  `feature_flag.evaluation.error.message`.

  ## Delivery

  Browser spans were posted once and dropped on failure — silently, and
  indistinguishably from a user who never showed up. Now: jittered backoff,
  offline queueing, a 1000-record cap, and `fetch` while the page is alive so
  there is a status to retry against. `sendBeacon` is kept for unload, clears the
  queue only when it returns `true`, and carries the batch mid-backoff. Retry
  exhaustion discards only the exhausted batch. A responseless failure while
  online is treated as blocked, not broken — that is an ad blocker, and retrying
  it forever only burns battery.

  Lean mode grows from ~3.7KB to ~5.4KB gzipped for this; full mode from ~34KB to
  ~39KB.

  ## autotel-genai
  - **Inline binary is redacted, not inflated.** Buffers and data URLs were being
    base64-encoded into `gen_ai.input.messages`, so one multimodal call produced a
    multi-megabyte attribute that collectors truncate mid-string. They now become
    `[base64 image/png redacted]`.
  - **Content is capped at 200KB and stays valid JSON** — long string leaves are
    cut first, keeping every message, role and part in place. Slicing serialised
    JSON at a byte offset lands mid-token, and autotel's own devtools then drop
    the attribute entirely.
  - **Server-side tools are priced.** `serverToolCalls` bills web search and file
    search, which fall outside the token counts. Only per-call-billed tools are in
    the table: pricing a session-billed tool per call overstates it by two orders
    of magnitude, and a confident wrong number is harder to catch than a missing
    one — unpriced tools surface as `gen_ai.usage.cost.unpriced_tools`.
  - **`cacheTokensExclusive`** for providers that report cache tokens on top of
    `inputTokens` rather than inside it, and **`tokenSource`** labelling counts as
    observed or estimated.
  - **Prompt versions** — `gen_ai.prompt.version` / `.label` / `.hash`.
  - Repeated object references are no longer mistaken for cycles: redaction
    tracked visited objects globally, so one message appearing twice became
    `[message, null]`.

  **Breaking in effect, not in types:** anything reading `{"__type":"base64"}` out
  of `gen_ai.input.messages` now finds a placeholder string.

## 7.3.0

### Minor Changes

- 78c7131: Four things that read as configured and were not: a sampler, a subpath, a tool
  call's span, and an unpriced model.

  **A sampler on `init()` now governs the functions you wrap.** `withTracing()`,
  `trace()` and `instrument()` read `options.sampler` and fell back to
  `AlwaysSampler`, so a sampler passed to `init()` never reached the sampling
  decision: `init({ sampling: 'production' })` read as configured while every
  wrapped span was still exported, and the bill was the only signal. The wrapper
  now resolves `options.sampler ?? init's sampler ?? AlwaysSampler`, per call
  rather than at wrap time, because a wrapper is usually created at module load
  and `init()` has not run yet. **Breaking, in effect:** an app that set
  `sampling` and relied on the old behaviour will start sampling for real. A
  sampler passed at the wrapper still wins.

  **The subpaths these packages advertise now ship.**
  `autotel-subscribers/testing` and `autotel-web/privacy` were declared in their
  exports maps with no matching build entry, so importing either one threw
  `ERR_MODULE_NOT_FOUND` for every consumer while the repo's own tests, which
  import from source, passed. Both are now built, and
  `scripts/check-exports-map.mjs` fails a build that advertises an entry point the
  build did not write.

  **A tool call is a span.** `withAgentToolCall` (and `defineAgentToolCall`)
  recorded onto whatever span was open, so a second tool call in the same span
  overwrote the first and neither kept its own duration. Each call now runs in
  `execute_tool {name}`, per the GenAI semantic conventions. A caller that passes
  `options.ctx` is stating where the call belongs, and keeps the old placement.

  **Breaking (`autotel-genai`).** The wide event carried the tool fields
  camelCased (`tool.inputHash`, `tool.executionMs`) while the span attributes used
  snake_case, and the logger flattens onto the same span, so every tool call
  landed twice under two spellings. The event now uses `input_hash`,
  `output_hash`, `call_id` and `execution_ms`. Queries against the camelCase names
  need updating.

  **An unpriced model is visible.** `estimateLLMCost` returns `undefined` when no
  pricing entry matches, and the cost attribute was simply never set: a cost
  ceiling could not fire and a dashboard read zero. `recordGenAiUsage` and the
  agent runtime now set `gen_ai.usage.cost.unpriced_model` to the model id
  instead, so an unpriced call is distinguishable from a free one.

  **A refused tool says it was refused.** `recordHumanApproval` names the tool on
  the span, so `tool.name` alone stopped meaning "the tool ran". A denial now also
  sets `tool.status: 'blocked'`; an approval leaves the status to the tool call
  itself.

  **`track()` says when an event is dropped.** With no subscribers configured the
  call was a silent no-op, so `recordEvaluationResult` and audit events looked
  recorded when nothing received them. It now warns once per process.

  **`createMemoryExporter()`** from `autotel/testing` collects finished spans as
  plain objects (`name`, `traceId`, `parentSpanId`, `durationMs`, `attributes`,
  `status`) with `findSpan(name)`, `findSpans(name)` and `reset()`. Asserting on
  telemetry used to mean hand-writing a `SpanExporter` against the OpenTelemetry
  SDK types; the examples in `apps/` now use this instead.

  **The WebMCP tool lifecycle is traced, and shown.** `autotel-webmcp` now records
  withdrawal (`webmcp.tool.withdraw`, emitted when a tool's registration signal
  aborts) and installation identity (`webmcp.install` plus
  `webmcp.installation.id` on every span). Registrations alone only ever grow, so
  a tool set gated by page state was previously unreadable.

  `autotel-devtools` gains a WebMCP tab over those spans: which tools the agent
  can currently see, what the browser dropped or mangled on the way, and what the
  result surface costs in bytes. The fold runs server-side behind
  `POST /api/query/webmcp`, so an inventory is never built from one page of
  results. Full-page viewer only — the view is chart-free but still does not fit
  the embedded widget's gzip budget.

## 7.2.0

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

## 7.1.0

### Minor Changes

- 559ec46: Say what a trace could not see, and what a sequence of calls means.

  A trace that lost a fact and a trace that never could capture it look identical
  once they reach a backend — both read as complete, because the timeline has a
  start and an end. These packages now narrow that claim in-band, on the spans
  themselves.

  **Evidence quality** (`autotel/evidence`). `recordEvidence()` labels one field
  (`observed` / `inferred` / `estimated` / `truncated` / `redacted` / `absent` /
  `unobservable`); `captureCoverageAttributes()` declares which capture surfaces a
  process observes at all. No label means unknown — nothing here asserts
  completeness. The lossy paths now announce themselves: truncated captures set
  `autotel.evidence.input|output`, `recordLLMCost()` labels its figure `estimated`
  (or `unobservable` when no pricing matched) so a price-table number is never
  mistaken for a bill, and `sanitizeAuditPayloadWithEvidence()` reports what a
  privacy profile removed, with the counts covered by the audit event hash.

  **Approvals say whether anyone saw them.** `recordHumanApproval()` stamps
  `agent.consent.evidence`, defaulting to `inferred`: no runtime reports the
  human's click, so most approvals are deduced from the tool having run, and that
  deduction must never be citable as a human decision.

  **Sequence detection** (`autotel-genai/agent`). Ordered steps within one
  session: `denied-then-executed` requires the denial to come first, and
  reversed it does not fire. `emitSequenceDetections()` writes each finding as its
  own correlated log record, and `recordDetectionDisposition()` records what a
  human decided — refusing to close a finding as `false_positive` or
  `risk_accepted` without a written reason. Both sides carry the same flat
  `detection.rule_id` / `detection.correlation_id` keys, which is what joins a
  finding to a decision made hours later in a different trace.
  `sequenceRulesToSigma()` generates SIEM rules from the same rule set.

  **Context compaction** (`autotel-agents`, `autotel-devtools`). Agents replace
  the conversation with a summary and carry on; nothing announces it, but the
  token counts show the discontinuity. Detected per query-source lineage, ignoring
  estimated token counts, surfaced on the Agents timeline as a boundary — not an
  error, since compaction is the agent working correctly. `postCompactionRegression()`
  reports whether the agent started re-reading what it had already seen.

  **Also**: `mcp.security.manifest.digest` fingerprints a tool's text surface, so
  a manifest rewritten after you trusted it reads as changed rather than merely
  scanning clean; `scoreGenAiCompleteness()` distinguishes a missing field from
  one the deployment cannot capture, with a `healthy`/`partial`/`unknown`/`invalid`
  verdict; `autotel doctor --capture` reports which surfaces a project can observe
  at all; and `autotel-mongoose` restores its Mongoose 8 peer range, which had
  been ratcheting with its devDependency while the README always said 8+.

## 7.0.1

### Patch Changes

- 4c859aa: Join PostHog sessions to traces in both directions, and make the join work in a
  real browser.

  `joinPostHog()` wires PostHog's `before_send` half and returns the span enricher,
  so one call covers both directions: spans carry `session.id`, `user.id` and a
  timestamped `session.replay.url`; PostHog events carry `$trace_id`, `$span_id`
  and `$trace_url`; and the session id rides W3C baggage to the server span.

  Verified end to end against a live project — which is how the rest of this list
  was found. `apps/example-posthog` now runs against a real PostHog when
  `POSTHOG_KEY` is set, with a smoke test wired into CI.

  **autotel-posthog**

  - Events captured after an `await` now carry the trace. The browser has no
    `AsyncLocalStorage`, so the active context is gone by the time a fetch
    resolves — which is exactly when the events worth joining fire. The processor
    falls back to the spans it has seen start and not end, bounded so leaked spans
    cannot accumulate, and refuses when more than one trace is in flight rather
    than naming an unrelated request.
  - `traceProperties()` spreads the current ids onto a capture for the case the
    fallback cannot resolve. Caller-set ids win, and still earn their
    `$trace_url`.
  - `debug` explains every quiet exit — no usable PostHog, a rotated session,
    replay not recording — once per reason. On by default in development, silent
    in production.
  - `session.id` reaches baggage during `joinPostHog()`, not on the first span, so
    the page's first request carries it too.
  - Repeated calls (strict mode, HMR) no longer break the fallback or accumulate
    state.
  - `autotel-web` is a required peer of the root entry, which imports
    `autotel-web/baggage`.

  **autotel-web** — full-mode baggage now honours `privacy` (`blockedOrigins`,
  `respectDoNotTrack`, `respectGPC`), matching lean mode; previously only the
  destination allowlist applied. It also survives `fetch(request, init)` when
  `init.headers` is set, which used to discard the injected header.

  **autotel** — `init({ baggage: '' })` is a prefix ("copy baggage on, unprefixed"),
  not an off switch. The guard was truthiness, so the empty string silently
  disabled the processor and `session.id` never landed on server spans.

  **autotel-genai** — `autotelTelemetry()` covers `generateObject`/`streamObject`
  and live embedding duration, and stamps `user.id` / `gen_ai.conversation.id` from
  `runtimeContext`. Structured output now honours the per-call `recordOutputs`,
  which only the language-model and tool handlers checked. Abandoned embedding
  attempts are reported as errors instead of healthy spans — the SDK announces an
  attempt that succeeded and says nothing about one that threw. For `embed()`, and
  for any retry that reuses an attempt id, the failed attempt is closed when its
  replacement starts; under `embedMany()` the events carry no batch identity, so
  its duration is an honest upper bound rather than a guess that would truncate a
  concurrent batch.

## 7.0.0

### Major Changes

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

## 6.5.0

### Minor Changes

- e8f2d0f: Langfuse compatibility, verified against a self-hosted Langfuse v4 and Langfuse
  Cloud, plus a Mastra observer.

  - **New package `autotel-langfuse`.** `langfuseCompatibility()`, a span processor
    filling the fields Langfuse keeps in dedicated columns and no OpenTelemetry
    convention covers: trace name, tags, release, version, prompt linking, and the
    absolute "time to first token" derived from streaming timing. It depends on no
    Langfuse package, which is the point: Langfuse ingests plain OTLP and reads
    canonical `gen_ai.*`, so types, usage, cost, input/output, user and session all
    arrive with nothing but a `destinations` entry.
  - **`langfuseScores()`**: evaluation results as Langfuse scores. Scores are the
    one thing OTLP cannot carry, so the bridge posts to `/api/public/scores` with
    the same Basic auth as the OTLP endpoint, rather than depending on
    `@langfuse/client`. `autotel-genai` already emits the evaluation event and
    autotel already stamps it with its trace, so it is an event subscriber.
  - **`langfuseMedia()`**: base64 payloads uploaded once and referenced by a token,
    instead of megabytes of `data:` URI through the OTLP pipeline on every request.
    `replaceDataUris()` works on the serialised messages directly, so there is no
    message tree to walk. It is an async call in application code rather than a
    span processor, because `onEnd` is synchronous and Langfuse assigns the media
    id — there is nowhere in a processor to await the upload the attribute depends
    on.
  - **`gen_ai.prompt.name` and `gen_ai.prompt.version` are now removed from the
    span once mapped**, not copied. Langfuse reads anything under the
    `gen_ai.prompt` prefix as the legacy prompt-content convention and then takes
    input and output from that convention alone, so a span naming its prompt
    arrived with `{"name": ..., "version": ...}` as its input and `{}` as its
    output, discarding `gen_ai.input.messages` and `gen_ai.output.messages`
    entirely. An enricher runs once for the whole pipeline, so this pair is now
    absent from every destination, not only Langfuse.
  - **A contract test against a real Langfuse.** `pnpm --filter autotel-langfuse
test:contract` sends spans, a score and a media payload to the stack in
    `docker/langfuse.yml` and reads them back through public API surfaces only.
    `/api/public/v2/metrics` rejects a query naming a dimension it does not have,
    so a rename upstream fails the suite by name instead of quietly emptying a
    column. It runs against Langfuse Cloud too, reading through the entity
    endpoints where they exist and waiting out the rate limiter rather than racing
    it. Nightly in CI, and on pull requests that touch the mapping. The default
    `test` run skips it and needs no Docker.
  - **Observed spans attach to the surrounding span.** `createGenAiObserver` forced
    a detached root whenever an event carried no tracked parent, so every AI SDK
    call landed in a trace of its own and a backend that groups by trace id showed
    the pipeline and the model calls it made as unrelated. It now falls back to the
    active context. Pass `resolveParentContext: () => undefined` for the queue and
    background-worker case where the ambient context is the wrong parent.
  - **Cost survives the trip.** `gen_ai.usage.cost` is emitted alongside autotel's
    `gen_ai.usage.cost.usd`. Langfuse, and everything else that followed
    OpenLLMetry, reads the former, and a cost recorded only under a name the
    backend does not know is a cost you cannot see.
  - **`spanEnrichers`**: span processors that are added to the exporting pipeline
    rather than replacing it. `spanProcessors` takes the pipeline over, so a
    processor that only decorates spans would silently switch off every configured
    destination.
  - **`createMastraObserver()`** — Mastra spans as autotel spans. Mastra's
    observability pipeline dispatches `span_started` / `span_ended` events with
    `id` and `parentSpanId`, which is exactly the shape `createGenAiObserver`
    consumes, so the adapter is an `ObservabilityExporter` you pass to the `Mastra`
    constructor. `agent_run` → `invoke_agent`, `model_generation` → `chat`,
    `rag_embedding` → `embeddings`, every tool-call type → `execute_tool`,
    `workflow_run` / `workflow_step` → `invoke_workflow`. Plumbing — model steps
    and chunks, processors, scorers, mappings — is dropped and its children
    reparent to the nearest kept ancestor; pass `skipSpan` to drop additional
    supported types. `model_step` and `model_inference` are dropped deliberately:
    their usage is already summed on the enclosing `model_generation`, so keeping
    both would double-count `gen_ai.usage.*`. `@mastra/otel-exporter` already emits
    canonical `gen_ai.*` to any OTLP endpoint, so this is not about making Mastra
    observable at all — it is about the spans being autotel's. That exporter owns
    its own endpoint and its own span processor and rebuilds spans from Mastra's
    trace ids after the fact, which leaves the agent run in a trace of its own,
    outside every `spanEnricher` — so `langfuseCompatibility` never names its trace
    or links its prompt — and without cost. Mastra dispatches its events
    synchronously, so this adapter emits them on autotel's tracer under the ambient
    context instead: the run nests inside the request span that triggered it,
    reaches every configured destination, and gets priced. Typed structurally, so
    it adds no Mastra dependency, and verified end to end against a real Mastra
    1.57 app running a tool-calling agent on local Ollama.

## 6.4.1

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

## 6.4.0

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

## 6.3.0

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

## 6.2.1

### Patch Changes

- 7bad202: Fix `Metric` recording into a no-op meter, and honour `OTEL_METRIC_EXPORT_INTERVAL`.

  Two bugs that combined to mean business metrics never reached Prometheus.

  `Config` resolves `metrics.getMeter()` when the module is imported, which is always before `init()` registers a MeterProvider. The metrics API hands back a no-op meter until a provider exists and never revisits that decision, so every counter and histogram created through `new Metric(...)` or `getMetrics(...)` silently recorded nothing. The meter is now re-resolved on read unless the caller supplied their own instance. Existing tests missed it because they call `configure({ meterName })` in setup, which happened to re-resolve.

  `PeriodicExportingMetricReader` hardcodes a 60s interval and only `NodeSDK` reads the standard env var, but autotel builds the reader itself. `OTEL_METRIC_EXPORT_INTERVAL` and `OTEL_METRIC_EXPORT_TIMEOUT` are now honoured, so a short-lived process or a local demo can export often enough for `rate()` to return anything. Unset, the SDK defaults are untouched.

## 6.2.0

### Minor Changes

- 0f518c6: Support OTLP protobuf, and send to PostHog.

  **`protocol: 'http/protobuf'`** is now a first-class option alongside `'http'`
  and `'grpc'`. Until now autotel could only send OTLP/HTTP with a **JSON** body,
  because `protocol: 'http'` resolves to
  `@opentelemetry/exporter-trace-otlp-http`, which serializes JSON. Several
  vendors — Pydantic Logfire and PostHog among them — accept protobuf only and
  drop a JSON body without an error, so telemetry silently went nowhere.

  The protobuf exporters are optional peer dependencies, loaded on demand like the
  gRPC ones, so nothing is added to the default install:

  ```bash
  pnpm add @opentelemetry/exporter-trace-otlp-proto
  ```

  `OTEL_EXPORTER_OTLP_PROTOCOL` now follows the spec: `http/protobuf` selects
  protobuf rather than being treated as a synonym for `http`, `http/json` and
  `http` both select JSON, and `grpc` is unchanged. **If you already set
  `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`, you were getting JSON and will now
  get protobuf** — which is what you asked for, but it means installing
  `@opentelemetry/exporter-trace-otlp-proto` or your exporter will fail loudly at
  startup rather than quietly sending the wrong encoding.

  **`createLogfireConfig` is fixed on two counts**, both confirmed by a live
  write-then-read round trip:

  - it emitted `protocol: 'http'`, so traces were serialized as JSON and Logfire
    discarded them silently
  - it defaulted to the shared `logfire-api.pydantic.dev` host, which returns 401
    for ingest. Logfire's own SDK resolves the region host from the token
    client-side rather than relying on server-side routing

  `region` is now **required** — both ingest and the query API are region-specific,
  and a mismatch returns a bare 401 that names neither cause, so guessing it is
  worse than asking. Anyone who adopted this preset should upgrade; the previous
  version delivered nothing.

  **`createPostHogConfig`** is new. PostHog ingests OTLP traces, logs and metrics,
  so product analytics and distributed traces can share a destination:

  ```typescript
  import { createPostHogConfig } from 'autotel-backends/posthog';

  init(
    createPostHogConfig({
      projectToken: process.env.POSTHOG_PROJECT_TOKEN!,
      service: 'my-app',
      region: 'eu', // or 'us'
    }),
  );
  ```

  It handles the `/i` path prefix PostHog's OTLP receiver lives under, so signals
  land on `/i/v1/traces`, `/i/v1/logs` and `/i/v1/metrics`. This is the telemetry
  path; `autotel-subscribers/posthog` remains the separate route for product
  events.

  `createLangfuseConfig` is unaffected — Langfuse accepts both JSON and protobuf.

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

## 6.1.0

### Minor Changes

- 85a0e88: Add `autotel map`, plus request lifecycle correctness fixes.

  **`autotel map`** scores the observability of every entry point in a project. It
  reads the source (no runtime, no network), detects the framework, finds every
  entry point, and reports what context you would have when each one breaks:
  whether it produces a span, whether that span carries business context, whether
  thrown errors explain themselves, whether catch blocks record the failure,
  whether money and auth paths leave an audit trail, and whether data-loading
  pages handle request failures.

  - `autotel map` — score plus the three entry points worth fixing first
  - `autotel map --all` — every entry point as a check matrix
  - `autotel map <route|file>` — one entry point, every check, and the code that fixes it
  - `autotel map --json` — every finding with `evidence` and `fix`, for agents
  - `autotel map --min-score <n>` / `--baseline [path|git:<ref>]` — CI gates; the
    baseline compares per check, so a refactor that instruments one route and
    breaks another still fails
  - `// autotel-map-disable <check> -- reason` waives a check in code; waived
    checks cost no score and are counted separately from real coverage
  - Opportunities highlight repeated inline errors in projects with an error
    catalog, and uncovered writes in projects that already record audit signals

  Frameworks: Next.js, Nitro/Nuxt, TanStack Start, SvelteKit, Hono, Express,
  Fastify, Elysia, Cloudflare Workers.

  **Request lifecycle:**

  - add `RequestLogger.setLevel()` for explicit canonical snapshot severity
  - add retry classification to `createDrainPipeline()` so permanent failures can
    be dropped without repeated delivery attempts
  - keep Next.js navigation signals out of error telemetry, including wrapped
    signals
  - defer Hono SSE, NDJSON, and AI-stream snapshots until the response body
    settles

## 6.0.0

### Major Changes

- 756345d: Process shutdown handlers are now opt-in instead of auto-registered on import.

  Importing `autotel` no longer installs `SIGTERM`/`SIGINT` listeners. Long-running
  applications opt in via `init()`:

  ```typescript
  init({
    service: 'checkout-api',
    processHandlers: true, // SIGTERM/SIGINT + fatal errors, 2s shutdown timeout
  });
  ```

  Or override individual defaults:

  ```typescript
  init({
    service: 'checkout-api',
    processHandlers: {
      signals: ['SIGTERM'], // default: ['SIGTERM', 'SIGINT']
      fatalErrors: false, // default: true (uncaughtException + unhandledRejection)
      shutdownTimeoutMs: 5_000, // default: 2_000
    },
  });
  ```

  Enabled signals flush telemetry via `shutdown()` (bounded by `shutdownTimeoutMs`,
  default 2s) and exit with the conventional signal status (143 for SIGTERM, 130 for
  SIGINT); fatal errors exit with status 1. Applications that manage their own
  shutdown should keep their own handlers and call `await shutdown()` explicitly.

  Also: `shutdown()` now suppresses unreachable-endpoint exporter errors
  (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`) across `AggregateError` and `cause`
  chains, not just a top-level `ECONNREFUSED`.

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.

## 5.0.0

### Major Changes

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

## 4.3.0

### Minor Changes

- 4f4f074: Scenario conformance: flow-level contracts with completion boundaries.

  `autotel-schema` gains a `scenarios` section in `defineContract()` — declare which events one exercised flow must emit, their cardinality (`'exactly 1'`, `'at most 3'`, ranges), required ancestor→descendant topology edges, and a first-class completion boundary (`terminal-event`, `root-span-closed`, `externally-reconciled`). `checkScenario()` polls collected spans until the boundary closes, a definitive violation appears, or the observation budget is spent, and returns one of **three** outcomes: `conformant`, `non-conformant`, or `incomplete` — so infrastructure slowness is never reported as behavioural regression. Absence is definitive only after closure; unexpected errors and exceeded `max` cardinality fail fast while the flow is still open; undeclared events are additive (reported, never failing). `proposeScenario()` drafts a contract from N recorded runs (record → propose → commit).

  `autotel` gains `TestSpanCollector.peekTrace(traceId, rootSpanId?)` — a non-destructive read of a trace's finished spans, so a scenario checker can poll while an async flow is still emitting. Its `SerializedSpan` output feeds `checkScenario()` directly.

### Patch Changes

- 4f4f074: Fix `flush()` silently exporting nothing on `@opentelemetry/sdk-node` 0.220+.

  `flush()` and flush-on-shutdown force-flushed spans via `sdk.getTracerProvider()`, which returns `undefined` on sdk-node 0.220+ (OpenTelemetry 2.x). The guard treated `undefined` as "nothing to flush", so pending spans were never exported — breaking flush-before-return in serverless and any synchronous read of a span collector right after a traced call. A new `getForceFlushableProvider()` helper falls back to the globally registered provider and unwraps the API's `ProxyTracerProvider` to reach the delegate that actually implements `forceFlush`. Applied to `flush()` and all three auto-flush sites in the functional API.

## 4.2.5

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.

## 4.2.4

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

## 4.2.3

### Patch Changes

- 830b6a4: docs(test-span-collector): fix stale `@example` for OpenTelemetry SDK v2

  The `TestSpanCollector` JSDoc example used `getAutotelTracerProvider().addSpanProcessor(...)`, which no longer exists on SDK v2 providers, so following it produced a collector that never received spans. The example now shows the working wiring — construct a `NodeTracerProvider` with the processors and register it via `setAutotelTracerProvider()`, then create spans through `getAutotelTracer()` — and points to `createTraceCollector()` (`autotel/testing`) and `InMemorySpanExporter` (`autotel/exporters`) for high- and low-level testing.

## 4.2.2

### Patch Changes

- 0b1e332: Refresh the AI SDK guidance across published skills and docs.
  - document `autotelTelemetry()` as the primary Vercel AI SDK integration
  - document `subscribeAiTelemetry()` as the zero-config fallback
  - move `observeAiSdkResult()` and `autotel-genai/ai-sdk` guidance into the legacy/enrichment path
  - update review skills to stop recommending `experimental_telemetry`

## 4.2.1

### Patch Changes

- 38ae023: Fix browser/edge bundlers failing to build when `autotel` is in the module graph.

  Several modules imported Node builtins with **named** imports (e.g.
  `import { createRequire } from 'node:module'`,
  `import { AsyncLocalStorage } from 'node:async_hooks'`, plus `node:crypto`,
  `node:fs`, `node:url`). When a downstream app bundles for the browser, tools like
  Vite rewrite Node builtins to a stub that exports nothing, and Rollup hard-errors
  on the unresolved named binding ("`createRequire` is not exported by
  `__vite-browser-external`") — breaking the consumer's build even when the code is
  only ever reached on the server.

  These are now namespace imports (`import * as nodeModule from 'node:module'`,
  accessed as `nodeModule.createRequire`), which carry the runtime value without a
  named binding for the bundler to resolve. Where a builtin was used only as a type
  (`AsyncLocalStorage<T>`), a `import type` is used, which is erased at build. Node
  runtime behaviour is unchanged. The built `dist` now contains no named imports of
  Node builtins.

  A lint guard (`no-restricted-syntax` in `eslint.config.mjs`) now bans named value
  imports of `node:` builtins in `src`, so this can't silently regress —
  `import type` and namespace imports remain allowed.

  Also includes incidental, behaviour-preserving lint cleanups in `request-logger.ts`
  (`let` → `const`, redundant `?? {}` spreads removed) surfaced while touching the file.

## 4.2.0

### Minor Changes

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

## 4.1.0

### Minor Changes

- 12c6b6d: Add MCP security observability and CLI investigation — the protocol-boundary half of the agentic-web defense-in-depth model (aligned with Chrome/Google's WebMCP security guidance). All additive, dependency-free, and off-by-default where it could be noisy.

  **autotel-mcp-instrumentation**
  - **Annotation hints** captured as `mcp.tool.*` span attributes (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`, `untrustedContentHint`) — surfaces the "malicious manifest" vector and a tool's trust profile.
  - **Payload-size signals** (`mcp.tool.arguments.size` / `mcp.tool.result.size`) for token-exhaustion / contaminated-output detection (sizes only, no content).
  - **Output character budgets** (`outputCharBudget` + `MCP_CHAR_BUDGETS`) that emit a `mcp.security.budget_exceeded` event when tool output overflows.
  - **Pluggable injection classifier** (`securityClassifier`) scanning arguments (server + client) and results (the contaminated-output vector), recording `mcp.security.injection.*` signals + a `mcp.security.injection_suspected` event. Failures never break the traced call.
  - **`heuristicInjectionClassifier()`** — a dependency-free first-pass detector.
  - **`spotlight()`** — delimit/base64 untrusted-content demarcation helper (runtime-agnostic: `Buffer`→`btoa` fallback, runs on Workers/edge).
  - **`validateToolBudget()`** — check a tool's text surface against WebMCP limits.
  - **Guard bridge** — a `guard` config option (duck-typed `GuardLike`, no genai dependency) records each tool call as a step against an `autotel-genai` guard, so the kill-switch enforces against MCP traffic (detection → enforcement).
  - New `mcp.security.events` counter and `autotel-mcp-instrumentation/security` subpath export.

  **autotel-cli**
  - Add `autotel security mcp` — aggregates the MCP protocol-boundary security signals emitted by `autotel-mcp-instrumentation`: prompt-injection classifier verdicts (`mcp.security.injection.*`), output character-budget breaches (`mcp.security.budget.exceeded`), and untrusted-content tool calls (`mcp.tool.untrusted_content`). Returns injection counts by verdict/source/tool, budget breaches by tool, and untrusted-content tool-call totals — one JSON document, same backend model as the other `investigate` commands.

## 4.0.0

### Major Changes

- db0cce2: **BREAKING:** Move all GenAI / LLM instrumentation out of core `autotel` into the
  dedicated **`autotel-genai`** package (published separately), which emits the
  canonical OpenTelemetry GenAI semantic conventions (`gen_ai.*`, semconv v1.42.0).
  Core `autotel` is now generic and AI-free.

  Removed from `autotel`:
  - `traceLLM` / `LLMConfig` (from `autotel` and `autotel/semantic-helpers`).
  - `estimateLLMCost`, `recordLLMCost`, `MODEL_PRICING`, `GEN_AI_COST_ATTRIBUTE`,
    `ModelPricing`, `TokenUsage`, `EstimateCostOptions`.
  - `genAiMetricViews`, `llmHistogramAdvice`, `GEN_AI_DURATION_BUCKETS_SECONDS`,
    `GEN_AI_TOKEN_USAGE_BUCKETS`, `GEN_AI_COST_USD_BUCKETS`.
  - `recordPromptSent`, `recordResponseReceived`, `recordRetry`, `recordToolCall`,
    `recordStreamFirstToken` and their event types.
  - The `genAI` attribute builder, `GenAIAttributes`, and the `GenAIAttrs` type
    (these used a non-spec `gen.ai.*` namespace and are not carried over).

  `traceDB`, `traceHTTP`, and `traceMessaging` remain in core.

  **Migration:** install `autotel-genai` and update imports — attribute names are
  now canonical (`gen_ai.*`, `input_tokens`/`output_tokens`, `gen_ai.provider.name`):

  ```diff
  - import { traceLLM, recordLLMCost, genAiMetricViews } from 'autotel';
  + import { traceGenAI } from 'autotel-genai/trace';
  + import { recordLLMCost } from 'autotel-genai/cost';
  + import { genAiMetricViews } from 'autotel-genai/metrics';
  ```

  Agent identity/delegation/policy/audit helpers (formerly the `autotel-agent`
  package) now live in `autotel-genai/agent`.

  **`autotel-cloudflare`:** the Workers AI binding now emits the canonical
  `gen_ai.provider.name` (`cloudflare-workers-ai`) instead of the deprecated
  `gen_ai.system`.

## 3.7.0

### Minor Changes

- 140fc76: Best-effort agent/audit instrumentation, OpenTelemetry-portable context, and LLM telemetry
  - **Best-effort by default — observability never throws into business logic.**
    `withAudit`, `withAgentAction`, `withAgentToolCall`, `recordPolicyDecision`, and
    `securityEvent` / `withSecurity` no longer throw when there is no active trace
    context. A new `onMissingContext: 'throw' | 'warn' | 'skip'` option (default
    `'warn'`) controls the behaviour: run the handler un-audited and warn once, run
    silently, or opt back into fail-fast. This makes the 0.x agent layer safe to
    drop into a production hot path with no surrounding `trace()` and no `try`/`catch`.
  - **OpenTelemetry-portable context.** `autotel-agent` / `autotel-audit` resolve
    trace context from any active OpenTelemetry span, not only inside autotel's own
    `trace()`. The wrappers now compose inside `@effect/opentelemetry`, a vanilla
    NodeSDK, and `autotel-cloudflare`-instrumented `fetch` handlers and Cloudflare
    **Workflows** (`instrumentWorkflow` `step.do` callbacks).
  - **LLM cost & token telemetry (autotel-agent).** Agent actions / tool calls can
    carry `ai` metadata (`{ model, operation?, usage?, finishReasons?, pricing? }`);
    autotel-agent records OpenTelemetry GenAI attributes (`gen_ai.request.model`,
    `gen_ai.usage.{input,output,total}_tokens`, and the estimated
    `gen_ai.usage.cost.usd`) reusing `estimateLLMCost` / `MODEL_PRICING` from the
    main `autotel` package. `options.extractUsage(result)` pulls token counts from
    the handler result.
  - **Cloudflare Workflow context propagation (autotel-edge).**
    `WorkerTracerProvider.register()` now registers its AsyncLocalStorage context
    manager with the global OpenTelemetry API (`setGlobalContextManager`). Without
    this the active span was lost after the first `await`, so `trace.getActiveSpan()`
    returned `undefined` inside handlers / Workflow steps — the root cause of
    agent/audit failing to compose there.
  - **Workers-idiomatic `node:` imports.** `autotel-agent` and `autotel-audit` keep
    the `node:` prefix on built-in imports (e.g. `node:crypto`) in their published
    bundles, so they no longer silently rely on the Workers `nodejs_compat` alias.
  - **New `autotel` helpers:** `getRequestLoggerSafe()` (returns the request logger
    or `null` instead of throwing), `createNoopRequestLogger()`, and
    `hasRequestContext()`.

## 3.6.0

### Minor Changes

- 47a69ac: New `autotel/validate` export — make input-validation mismatches observable at your boundaries. `defineValidator(name, schema, options)` wraps any Zod-style `safeParse` schema and records every mismatch as a `validation.*` span attribute plus an `autotel.validation.mismatches` counter, with a per-validator `reject` (record then throw a 400-shaped structured error) or `observe` (record then return raw input) mode.

  PII-safe by construction: only field paths, issue codes, and the declared type are recorded — never the offending value or the validator's error message. Not a security feature by default; escalation to the security path is an explicit opt-in via `onValidationMismatch()`, never package-presence-driven. Attribute/metric constants are exported dependency-free from `autotel/validation-attributes`. Fail-open: a recorder bug never breaks the validated boundary.

  `defineEvent` is unchanged (still throws on a bad payload); its schema-hash helper is now shared with the validation layer via an internal `stable-hash` module.

## 3.5.0

### Minor Changes

- 1c43d26: New `autotel/security-schema` export — the dependency-free single source of truth for the security telemetry wire schema: `SecuritySeverity` + rank/parse/compare/escalate helpers, `SECURITY_ATTR` span-attribute keys, `SECURITY_METRICS` metric names, default denied statuses, and the HTTP status attribute fallback order. `autotel-audit`, `autotel-subscribers`, and `autotel-devtools` now consume the schema from here instead of re-declaring it.

### Patch Changes

- 3ab5dc3: chore: update dependencies + migrate workspace to vite 8

  Routine dependency refresh via npm-check-updates (3-day publish cooldown).
  - **Dev tooling:** vitest 4.1.8, `@types/node`, tsx, typescript-eslint 8.60.1, eslint 10.4.1, svelte 5.56, storybook 10.4.2, etc.
  - **Runtime/peer (published packages):** aws-sdk 3.1063, `@tanstack/{react,solid}-start` 1.168.25, hono 4.12.23, `@sentry/node` 10.56, `@cloudflare/workers-types`, react 19.2.7, ai-sdk / ai 6.0.197, `@traceloop/node-server-sdk` 0.27, google-auth-library 10.7, protobufjs 8.6, svelte 5.56.

  **Vite 8:** forced `vite ^8` across the workspace via a pnpm override. autotel was already partly on vite 8 (`@sveltejs/vite-plugin-svelte` 7 and `@vitejs/plugin-react` 6 both require it); storybook (svelte-vite), the astro docs, and the tanstack-start example all build cleanly on vite 8.

  eslint is held at `^9` in `apps/example-nextjs` (a private example) — `eslint-config-next` 16 / `eslint-plugin-react` are not yet eslint-10 compatible. Published packages are unaffected.

## 3.4.2

### Patch Changes

- bb9a1b7: Restructure the DevTools widget UX and add a configurable TanStack instrument() preset.
  - **autotel-devtools**: extract reusable abstractions (`useListKeyboardNav`, `useZoomPan`, `matchesNeedle`, `SearchInput`), decompose the `Panel` and restore its resize UX, unify the drag mechanic and tab bar across surfaces so no view is unreachable, and collapse the pause-buffer into a stream table.
  - **autotel-tanstack**: add a configurable `instrument()` preset; `auto.ts` now delegates to it.
  - **autotel**: export `isInitialized` from the package entry point.

## 3.4.1

### Patch Changes

- ea2cb4a: ### autotel-devtools — CLI port shorthand, busy-port fallback, theme fix
  - **Port as a positional:** `npx autotel-devtools 4319` is shorthand for `--port 4319`; an explicit `--port`/`-p` always wins. Invalid ports exit with code 2.
  - **Busy-port fallback:** if the requested port is in use, the receiver walks forward (up to 20 consecutive ports) and binds the first free one, printing a warning with the actual port. Startup URLs and OTLP hints use the bound port.
  - **Bind-phase crash fix:** swallow WebSocketServer `error` re-emissions from `ws` during `EADDRINUSE` recovery so port-fallback probing no longer crashes the process.
  - **Theme in shadow DOM:** apply `data-theme` on the shadow host (via `getRootNode().host`) instead of `document.querySelector('autotel-devtools')`, so light/dark tokens resolve inside the widget stylesheet.

  ### autotel — lazy `node-require` for edge runtimes

  Defer `createRequire()` until the first `safeRequire()` / `requireModule()` / `nodeRequire()` call so merely importing `node-require` (and re-exports such as `track`) no longer throws in runtimes without a module path (e.g. Cloudflare Workers / workerd). Optional lookups still degrade to `undefined` via `safeRequire()`; `nodeRequire.resolve` (and `resolve.paths`) are forwarded lazily.

## 3.4.0

### Minor Changes

- 20a1186: Add opt-in function I/O capture to `trace()` / `instrument()` via `captureInput` / `captureOutput`.

  When enabled per call, the function arguments and return value are serialized (JSON, truncated at 4096 chars) onto the span as `autotel.input` / `autotel.output`. A single argument is captured directly; multiple arguments are captured as an array. Both default to `false`, so nothing changes unless you opt in. This is the standard convention visualizers (incl. the autotel-devtools Flow view) read to show plain functions with the same input/output detail as AI tool calls.

  ```ts
  const loadPortfolio = trace(
    { name: 'loadPortfolio', captureInput: true, captureOutput: true },
    (ctx) => async (req: { userId: string }) => fetchPortfolio(req.userId),
  );
  ```

  Avoid on arguments containing secrets/PII, or pair with a redacting span processor.

## 3.3.1

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

## 3.3.0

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

## 3.2.0

### Minor Changes

- 9fbbc3a: Close the loop from "code declares the event contract" through to "catalog reflects the runtime" — schemas declared at the `track()` call site flow through telemetry into the catalog generator and drift detector with no inference guesswork.

  ### `autotel`
  - **New: `defineEvent(name, schema, options?)`.** Returns a `DefinedEvent` that validates the payload at runtime (via the schema's `safeParse`) and carries the JSON Schema and a stable SHA-256 schema hash through `track()` as part of the `EventTrackingOptions`. Designed for Zod (`{ toJsonSchema: (s) => z.toJSONSchema(s) }`) but accepts any schema with a `safeParse` method. Imported from `autotel`.
  - **New `schema?: EventSchemaMetadata` field** on `EventTrackingOptions`. The `EventQueue` carries it onto the `EventPayload` so any contract-aware subscriber (`ArchitectureSnapshotSubscriber`, custom subscribers) sees the declared schema verbatim. Optional and backwards-compatible — bare `track()` calls continue to work.
  - **PII redaction now only applies to string values.** The default sensitive-key patterns (`/token/i`, `/auth/i`, …) used to overwrite _any_ matching value — including numbers and booleans — with the literal string `"[REDACTED]"`. That broke type stability for fields like `promptTokens` / `completionTokens` (LLM usage counters) and gave nothing in return: secrets in user code are overwhelmingly strings. Numeric and boolean attributes now pass through untouched. Same change applied to `AttributeRedactingProcessor`. Existing tests that asserted booleans got redacted have been updated to reflect the new (correct) behaviour.

  ### `autotel-subscribers`
  - **`ArchitectureSnapshotSubscriber` records `fieldStats` for every observed event.** For each dotted field path it tracks the runtime types it saw (`string`, `number`, `object`, …) and up to 20 primitive sample values, merging across observations. The new `FieldStats` type is added to `EventObservation`. Existing snapshots stay valid — `fieldStats` is optional.
  - **Captures declared schemas from `defineEvent`.** When a `track()` call originated from `defineEvent`, the subscriber stores the declared `{ source: 'zod', jsonSchema, hash }` on the observation as `EventObservation.schema?`. Snapshots that go through bare `track()` are unchanged.
  - **Captures consumer-service attribution.** A new optional `_autotel.consumers: string[]` convention on the event attributes is read into `EventObservation.consumers?`, so the snapshot now describes consumer relationships in addition to producer / channel.

  ### `autotel-eventcatalog`
  - **New `generate` command** — scaffolds services, events, channels, and producer/consumer/channel-routing edges from a snapshot. Skip-if-exists: catalog files that already exist are left completely untouched. When the snapshot's `EventObservation.schema?.jsonSchema` is present (declared at the `track()` call site), it is written verbatim to the event's `schema.json`. Otherwise the schema is inferred from runtime `fieldStats` as a fallback — captured in the operations log as `schemaSource: 'declared' | 'inferred'`. CLI flags: `--snapshot`, `--catalog`, `--dry-run`, `--edges-only`, `--version`, `--summary-output`. Versioned summary envelope (`schemas/generate-summary-v0.1.0.json`) pinned by a contract test.
  - **Type drift and value drift** — `diffCatalogAgainstSnapshot` now consumes `fieldStats` to detect runtime-vs-declared mismatches. Drift detector handles the JSON Schema `integer` vs JS `number` impedance mismatch deliberately: declared `integer` accepts observed `number` at the type level, but sample values are checked against `Number.isInteger` — so a runtime `1.5` against an `integer` declaration still flags. No false positives on integer fields, no swept-under-the-rug genuine signal. New `drift-report-v0.2.0.json` and `drift-summary-v0.2.0.json` schemas pin the richer wire format; v0.1.0 envelopes are still emitted for backwards-compatible consumers.
  - **`SnapshotDiff` interop renderer** — `toSnapshotDiffFromReport(report)` and `toSnapshotDiffFromDelta(delta)` produce EventCatalog's own `SnapshotDiff` shape (with `ResourceChange[]` and `RelationshipChange[]`), so drift findings can flow into upstream catalog tooling that already understands that format. Exposed as the new `eventcatalog-snapshot-diff` renderer.
  - **Catalog state now read via `@eventcatalog/sdk`** instead of a bespoke filesystem walker. `CatalogEvent`, `CatalogService` and `CatalogChannel` extend the SDK's `Event`, `Service` and `Channel` types directly, so any field the SDK adds in future is picked up without changes here. The package gains `@eventcatalog/sdk` as a runtime dependency.
  - **Workaround for an upstream SDK bug** — `addEventToChannel` in `@eventcatalog/sdk@2.21.2` corrupts catalog layout (turns `index.mdx` into a directory) because of a string-vs-regex bug in path splitting. `generate` sets the channel pointer directly on the event's frontmatter when calling `writeEvent`, sidestepping the bad code path. The fix is filed upstream as [event-catalog/eventcatalog#2567](https://github.com/event-catalog/eventcatalog/pull/2567); the workaround can be removed once that ships.

  ### What this means in practice

  The reference app (`apps/example-eventcatalog`) has been migrated to `defineEvent` for all five domain events. Running `pnpm services:snapshot && pnpm catalog:drift` against the resulting catalog now prints `No drift detected. Catalog and runtime agree.` That's the steady-state goal — every additional drift finding from here is genuine signal of code-vs-catalog divergence.

## 3.1.1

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

## 3.1.0

### Minor Changes

- 614d414: Make `trace(name, fn)` dispatch survive minified parameter names.

  `autotel`'s `trace(name, fn)` dispatches between immediate-execution (`(ctx) => result`) and factory-wrap (`(arg) => result`) modes by inspecting the first parameter NAME of `fn` against an allowlist (`ctx`, `traceContext`, etc.). When a consumer's bundler minifies — esbuild's `minify: true`, terser, etc. — `ctx` is renamed to a single letter, the allowlist stops matching, trace falls into factory mode, and the wrapped function is returned instead of awaited.

  For `autotel-aws/lambda`'s `wrapHandler` this caused deployed Lambdas to crash at invocation time with `TypeError: Wrong arguments at _RAPIDClient.postInvocationResponse` — the runtime received a function as the response and couldn't serialize it.

  **New API in `autotel`**: `markAsImmediate(fn)` attaches a symbol to `fn` that pins it to immediate-execution dispatch, bypassing parameter-name introspection. Library authors who wrap user handlers should use it.

  **Fix in `autotel-aws`**: `wrapHandler` and `traceLambda` now wrap their inner trace function with `markAsImmediate(...)`, making them robust to downstream minification.

  No source changes are required for users of `wrapHandler`/`traceLambda` — the fix is internal. Users calling `trace(name, fn)` directly in their own code with a minifier on the call site can apply `markAsImmediate` themselves if needed.

## 3.0.7

### Patch Changes

- ee60622: Bring GenAI parity, editor-integrated DX, and a portable backend layer to `autotel-vscode`, and expose the GenAI normalization layer for any consumer.
  - `autotel-devtools` (minor)
    - New public export `autotel-devtools/genai` exposing the pure-TS GenAI normalization layer: `isGenAiSpan`, `toGenAiSpan`, `buildToolResultIndex`, `hydrateToolResults`, `lookupPrice`, `priceCall`, plus types (`GenAiSpan`, `GenAiMessage`, `GenAiMessagePart`, `GenAiToolCall`, `GenAiUsage`, `GenAiCost`, `GenAiOperation`, `GenAiRole`, `GenAiToolDef`). Dual ESM+CJS build with full `.d.ts`.
    - New widget GenAI tab with master/detail layout (`GenAiView`), per-span `ModelHeader` + `ConversationPanel`, expandable tool-call cards with Input/Output split, and an `AgentTimeline` swim-lane view that groups spans by `gen_ai.conversation.id`. Tab live-count badge sourced from a cached `genAiRowsSignal` so normalization runs once at ingest, not per render.
    - Normalizer covers Vercel AI SDK (`experimental_telemetry`, including the wrapper `ai.generateText` span and `ai.toolCall` sibling spans stitched in), Pydantic AI + Logfire (incl. parent `agent run` hydration via `pydantic_ai.all_messages`), OpenAI Agents v2 handoffs, Anthropic with prompt caching, OpenAI v2, Google GenAI / Logfire, and LangChain via `opentelemetry-instrumentation-langchain`.
  - `autotel-vscode` (minor)
    - GenAI rendering in the span detail webview — provider chip, model, latency, tokens (with cache %), cost, agent/handoff/conversation metadata, role-colored bubbles, expandable tool-call cards with Input (neutral) / Output (green) sections. All styling uses VSCode CSS variables for native light/dark theme.
    - Editor-integrated DX — `AutotelCodeLensProvider` + `AutotelHoverProvider` aggregate the live trace buffer by `code.filepath:code.lineno` (OTel semconv) and surface `📊 N traces · p50 X · p95 Y · Z% errors` above instrumented functions. Toggle via `autotel.codeLens.enabled`.
    - Pluggable backend connectors — `QueryAdapter` interface + global registry under `src/backends/`. Concrete adapters for **Jaeger**, **Grafana Tempo**, **Honeycomb**, **Datadog APM**, **Pydantic Logfire**, and **SigNoz** — each translates its native shape into the same `SpanData` the local OTLP receiver produces.
    - Commands — `autotel.queryBackend` (pull traces from a configured backend into the same buffer), `autotel.setBackendCredential` / `autotel.clearBackendCredential` (store API tokens in `vscode.SecretStorage`, never in settings), `autotel.openMetrics` (service-aggregated count / p50 / p95 / error-rate + top-10 operations per service), `autotel.openServiceMap` (inline SVG of cross-service edges sized by call count, errored edges red).
    - Config — `autotel.backend.type` (`none` | `jaeger` | `tempo` | `honeycomb` | `datadog` | `logfire` | `signoz`), `autotel.backend.url`, `autotel.backend.dataset`, `autotel.codeLens.enabled`.
  - `autotel` (patch)
    - Fix `safeRequire` under ESM consumers. `src/node-require.ts` previously used a `typeof require === 'undefined'` ternary that tsup code-splitting rewrote into a polyglot `__require` stub, causing optional peers (e.g. `@traceloop/node-server-sdk` used by `init({ openllmetry: { enabled: true } })`) to throw `"Dynamic require of X is not supported"` in ESM. Now uses `createRequire(import.meta.url)` unconditionally; esbuild rewrites it correctly for both ESM and CJS output. Also adds a docstring callout on the `sampling` field flagging the default `production()` preset's 10% baseline footgun for one-shot capture scripts.

## 3.0.6

### Patch Changes

- 8d5d84d: Clarify edge vs Node entry points and tighten Cloudflare logger packaging.
  - **`autotel-cloudflare`**: Move `autotel-edge` to a required peer dependency (devDependency for this package’s tests) so Workers apps declare the edge foundation explicitly. Import execution-logger helpers from `autotel-edge/logger` instead of the root export. Document a logs-only quickstart via `autotel-cloudflare/logger`, a `nodejs_compat` compatibility matrix per subpath, and cross-links to related packages.
  - **`autotel-edge`**: Re-export `TraceContext` from `autotel-edge/logger` for execution-logger consumers. Add See also links in the README.
  - **`autotel-drizzle`**: Document Drizzle `>= 0.45.2` peer requirement, Node-only scope, and D1-on-Workers guidance via `autotel-cloudflare/bindings`. Add See also links.
  - **`autotel`**: Add an entry-point map (Node vs Cloudflare vs edge) and See also links in the README.

## 3.0.5

### Patch Changes

- 1a8bedd: Updated dependencies

## 3.0.4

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

## 3.0.3

### Patch Changes

- 5e146a7: Streamline package surface and align skills with the [Agent Skills specification](https://agentskills.io/specification).
  - Drop `@tanstack/intent` from runtime and dev dependencies, plus the auto-generated `bin/intent.js` shims. Skills still ship under each package's `skills/` directory and are discovered by spec-compliant agents (Claude Code, Cursor, Cline, etc.) via filesystem scan — no consumer-side CLI required.
  - Remove the `autotel/workers` and `autotel/cloudflare` entry points from `autotel`. Cloudflare Workers users should import directly from `autotel-cloudflare` (and its `/logger`, `/sampling`, `/events` subpaths). `autotel` no longer peer-depends on `autotel-cloudflare` or `autotel-edge`.
  - Strip non-spec frontmatter (`type`, `library`, `library_version`, `sources`, `requires`) from all `SKILL.md` files; keep only spec-defined fields (`name`, `description`, optional `license`).
  - Move user-facing skills (`migrate-to-autotel`, `tune-sampling`, `debug-missing-spans`, `build-audit-trails`) into `packages/autotel/skills/` so consumers receive them automatically via npm. Contributor-only skills (`create-autotel-adapter`, `create-autotel-instrumentation`, `create-autotel-exporter`) remain under the repo-root `skills/` directory.
  - Realign `autotel`'s peer dependency ranges to match published versions on npm.
  - Release workflow now refreshes `pnpm-lock.yaml` after `changeset version` so the next Version Packages PR ships with a consistent lockfile.

## 3.0.2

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
  - autotel-cloudflare@2.18.9
  - autotel-edge@3.16.7

## 3.0.1

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel-cloudflare@2.18.8
  - autotel-edge@3.16.6

## 3.0.0

### Major Changes

- b1f3704: Align with OpenTelemetry's Span Event API deprecation direction.

  **Breaking (type-level)**
  - `recordException` and `addEvent` are removed from the public `SpanMethods` /
    `TraceContext` type surface. The runtime methods remain bound for the
    deprecation window so existing call sites keep working and span-timeline
    views stay populated, but new code should not depend on them.

  **New**
  - `ctx.recordError(error)` — the ergonomic, ctx-bound replacement for the
    deprecated `ctx.recordException(error)`. Sets ERROR status, structured
    `error.*` attributes (including `why`/`fix`/`link` from
    `createStructuredError`), and during the back-compat window also routes
    through `recordException` so existing span-timeline views stay populated.
    Accepts `unknown` so it can be called directly with the value caught from a
    `catch` block — no `as Error` cast needed.
  - `ctx.track(event, data?)` — the ergonomic, ctx-bound replacement for the
    deprecated `ctx.addEvent(name, attrs)`. Delegates to the standalone `track()`
    function (so events flow through the configured event subscribers and pick
    up trace context automatically). Use this from inside a `trace((ctx) => ...)`
    callback when you have a `ctx` handle in scope; the standalone `track()`
    remains available for code paths without a `ctx`.
  - `recordStructuredError(ctx, error)` no longer requires `recordException` on
    the context — it feature-detects and gracefully degrades to span status only.
  - Internal `emitCorrelatedEvent(ctx, name, attrs)` helper used by autotel's
    workflow, messaging, gen-ai, request logger, and webhook modules. Routes
    through `addEvent` while available; falls back to flat,
    sequence-prefixed attributes (`autotel.event.<n>.<name>.<key>`) so multiple
    events with the same name don't overwrite one another.
  - Hybrid `trace` export: still callable as `trace(fn)` for autotel
    instrumentation, and now also carries the full `@opentelemetry/api`
    `TraceAPI` surface (`trace.getActiveSpan()`, `trace.getTracer()`,
    `trace.setSpan()`, …). Existing OTel code that does
    `import { trace } from 'autotel'` works without modification. The pure
    TraceAPI singleton remains available as `otelTrace`.
  - Broadened native OTel re-exports from `autotel`:
    `Span`, `SpanContext`, `SpanAttributes`, `Tracer`, `TracerProvider`,
    `Context`, `Attributes`, `AttributeValue`, `Link`, `TimeInput`, `HrTime`,
    `Baggage`, `BaggageEntry`, `Exception`, `TraceFlags`, `TraceState`,
    `TextMapSetter`, `TextMapGetter`. Apps and plugins can drop the
    `@opentelemetry/api` direct dependency in most cases.
  - `MIGRATION.md` documents the v3 transition: prefer the request logger and
    `recordStructuredError` for application code; `addEvent` /
    `recordException` are compatibility-only.

  **Migration**

  ```ts
  // Before
  ctx.addEvent('checkout.payment_started', { method, amount });
  ctx.recordException(error);

  // After
  ctx.track('checkout.payment_started', { method, amount });
  ctx.recordError(error); // or recordStructuredError(ctx, error) outside trace()
  ```

  Existing span-event data and backend views remain supported. Internal SDK glue
  that operates on raw OTel `Span` objects (e.g. `span.recordException` inside
  `functional.ts`) is unaffected — the deprecation targets the application-facing
  API surface.

## 2.26.3

### Patch Changes

- docs/skills: align guidance with OTel span-event deprecation direction. New instrumentation should prefer correlated log-based events; span-event APIs are compatibility-first.
- add `MIGRATION.md` for v3 transition guidance from span-event-style emission to log-based correlated events.

- dc4908d: Updated deps

## 2.26.2

### Patch Changes

- abe7674: **autotel-mcp**
  - **LLM cost attribution in USD.** `get_llm_usage`, `get_llm_expensive_traces`, `get_llm_slow_traces`, and `get_llm_model_stats` now compute and return `costUsd` alongside tokens, and `rankExpensiveTraces` sorts by spend rather than token count. Pricing catalog covers current Anthropic (Claude 3/4/4.5/4.6/4.7), OpenAI (GPT-4/4.1/4o, o1/o3), Google Gemini 1.5/2.0/2.5, Mistral, and Llama families; unknown models are tracked as `unpricedRequests` so coverage gaps are visible. Override via `AUTOTEL_LLM_PRICES_JSON=/path/to/prices.json`.
  - **Grafana LLM dashboard as MCP resource.** New `otel://dashboards` index and `otel://dashboards/grafana-llm` payload serve a six-panel Grafana dashboard (request rate, error rate, tokens/sec by type, p50/p95/p99 latency, per-model breakdown) targeting OTel GenAI Prometheus metric names. Agents can hand users the JSON to import directly.
  - **Import convention.** Stripped `.js` extensions from 170 relative imports across `src/` and `test/` to match the no-extension style used by `autotel` core and `autotel-drizzle`. External package subpath imports (e.g. `@modelcontextprotocol/sdk/server/mcp.js`) are unchanged.

  **autotel**
  - **LLM-tuned histogram buckets.** New `GEN_AI_DURATION_BUCKETS_SECONDS` (0.01s–300s, covers reasoning-model tails), `GEN_AI_TOKEN_USAGE_BUCKETS` (1–4M, right-skewed), and `GEN_AI_COST_USD_BUCKETS` (sub-cent–$50) exported from `autotel`. Pass `genAiMetricViews()` to your `MeterProvider` to apply them to the OTel GenAI instrument names (`gen_ai.client.operation.duration`, `gen_ai.client.token.usage`, `gen_ai.client.cost.usd`), or use `llmHistogramAdvice(kind)` for per-instrument advice.
  - **GenAI span event helpers.** New `recordPromptSent`, `recordResponseReceived`, `recordRetry`, `recordToolCall`, and `recordStreamFirstToken` helpers pin event names and attribute keys to the OTel GenAI semantic conventions. Produces timestamped markers (`gen_ai.prompt.sent`, `gen_ai.response.received`, `gen_ai.retry`, `gen_ai.tool.call`, `gen_ai.stream.first_token`) that render as dots on trace timelines in Jaeger / Tempo / Langfuse / Arize.

## 2.26.1

### Patch Changes

- dc471ef: Enhanced request logger with fork support for async background work, execution logger for edge runtimes, structured errors with internal context, init locking for framework plugins, silent/minLevel logging, and attribute redaction for PII compliance.

## 2.26.0

### Minor Changes

- 8003fad: feat: migrate autotel-devtools into monorepo and upgrade to TypeScript 6.0
  - migrate `autotel-devtools` (standalone OTLP receiver + Preact web UI) into the monorepo with tsup server build and Vite IIFE widget build
  - add `devtools` support to `autotel.init()` for local `autotel-devtools` usage, including optional embedded startup and shutdown cleanup
  - improve `autotel-web` browser span export behavior by avoiding exporter recursion, feature-detecting `sendBeacon`, and reading HTTP methods from `Request` objects
  - narrow the `autotel-edge` factory marker fix to source code so downstream bundlers do not misoptimize required initializers
  - upgrade all packages to TypeScript 6.0: add `tsconfig.build.json` with `ignoreDeprecations: "6.0"` for tsup DTS generation, add explicit `"types": ["node"]` where missing, set `rootDir` where needed
  - fix Astro docs content collection config for Starlight loader API change
  - fix Playwright version mismatch between autotel-playwright and example-playwright-e2e
  - add `@tanstack/intent` to autotel runtime dependencies (required by published bin)

## 2.25.5

### Patch Changes

- f4ac1c3: Tanstack span collector

## 2.25.4

### Patch Changes

- 32e088f: Use boxed values in AsyncLocalStorage so `enterOrRun()` can mutate the existing store on runtimes without `enterWith()` (Cloudflare Workers). This keeps baggage and context updates visible within the same traced callback. `startActiveSpan` calls now also explicitly pass the parent context.

## 2.25.3

### Patch Changes

- 3a5b723: Added sampling options

## 2.25.2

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

## 2.25.1

### Patch Changes

- c6010e1: Improve package compatibility and tooling consistency across the monorepo.
  - Add CommonJS build output/exports where missing (including `autotel` entrypoints and backend/MCP package builds) to improve `require()` interoperability.
  - Roll forward shared dependency versions across affected packages/apps to keep examples and libraries aligned on the same toolchain.

## 2.25.0

### Minor Changes

- 04c370a: This release rolls out a monorepo-wide refresh across the Autotel package family with coordinated minor updates.

  Highlights:
  - Align package internals and workspace metadata for the next release wave.
  - Improve reliability of test and quality workflows used across packages.
  - Keep package behavior and public APIs consistent while shipping incremental enhancements across the ecosystem.

## 2.24.1

### Patch Changes

- 3438fe4: Fix snapshot recording mode and keyboard navigation
  - Fix stale closure: add `recording` to useEffect dependency arrays for log and span listeners so snapshot mode actually activates
  - Fix unreachable auto-stop: check record limit before truncating to maxSpans so recording auto-pauses at 200 events
  - Fix keyboard navigation: add arrow-key handling for service-summary and errors views

## 2.24.0

### Minor Changes

- 88b4eab: Add error tracking with PostHog integration
  - **autotel-web**: Rich error capture in full mode - stack trace parsing (Chrome/Firefox/Safari), exception chains via error.cause, per-type rate limiting, configurable suppression rules, manual `captureException()` API, and automatic PostHog detection to avoid double-capture
  - **autotel**: New `posthog: { url }` init option and `POSTHOG_LOGS_URL` env var for zero-config OTLP log export to PostHog
  - **autotel-subscribers**: `captureException()` on PostHogSubscriber for sending errors via PostHog capture API, auto-detection of error spans in the event pipeline, and PostHog `$exception_list` formatting

- 88b4eab: Add PII redaction to all PostHog export paths. Two-layer approach: regex value scanning
  for emails, phones, credit cards, JWTs in error messages and stack traces, plus slow-redact
  path-based redaction for known sensitive fields in structured event attributes.
  - Extract `createStringRedactor()` utility from core `AttributeRedactingProcessor`
  - Add `RedactingLogRecordProcessor` wrapper for PostHog OTLP logs
  - Add redactor support to `posthog-error-formatter` (exception.value, abs_path)
  - Add `redactPaths` and `stringRedactor` options to `PostHogSubscriber`
  - Duplicate string redactor in `autotel-web` for browser error tracking
  - Wire `attributeRedactor` from `init()` through to all PostHog paths automatically

## 2.23.1

### Patch Changes

- 65b2fc9: - Bug fixes and dependency updates across packages.
  - example-vitest: API tests use a random port (when `API_BASE_URL`/`PORT` unset) to avoid EADDRINUSE on port 3000.

## 2.23.0

### Minor Changes

- eb28f60: **autotel**
  - **Request logger**: `getRequestLogger(ctx?, options?)` with `set()`, `info()`, `warn()`, `error()`, `getContext()`, and `emitNow(overrides?)`. Optional `onEmit` callback for manual fan-out. Writes to span attributes/events so canonical log lines still emit one wide event per request.
  - **Structured errors**: `createStructuredError()`, `getStructuredErrorAttributes()`, `recordStructuredError()`. Supports `message`, `why`, `fix`, `link`, `code`, `status`, `cause`, `details`.
  - **parseError**: `parseError(error)` returns `{ message, status, why?, fix?, link?, code?, details?, raw }` for frontend/API consumers. Export from main entry and `autotel/parse-error`.
  - **Drain pipeline**: `createDrainPipeline()` for batching, retry with backoff, flush, and shutdown. Use with `canonicalLogLines.drain`. Export from main entry and `autotel/drain-pipeline`.
  - **Canonical log lines**: `shouldEmit`, `drain`, `onDrainError`, `keep` (declarative tail sampling), and `pretty` (tree-formatted dev output) options. Adds `duration` (formatted) field alongside `duration_ms`. Respects `autotel.log.level` span attribute for explicit level. New types `CanonicalLogLineEvent`, `KeepCondition`.
  - **formatDuration**: `formatDuration(ms)` formats milliseconds as human-readable strings (`45ms`, `1.2s`, `1m 5s`).

- f772504: **trace()** now supports a **zero-argument factory pattern**: when you pass a function that takes no parameters and returns another function, `trace()` correctly detects it as a trace factory and instruments the returned function. Use this for patterns like logging context factories, e.g. `trace(() => (i: number) => i + 1)` or `trace('fetchData', () => async (query: string) => ...)`.

## 2.22.0

### Minor Changes

- 1155c72: - **autotel-backends**: Add Grafana backend; export and type updates.
  - **autotel, autotel-\***: Dependency bumps, docs/comment updates, and version alignment across the monorepo.

## 2.21.0

### Minor Changes

- c710c71: Add option to hide free/busy times (or selected attributes) in console export and related exporters.

## 2.20.0

### Minor Changes

- 6b67787: - **autotel**: Export `getTraceContext`, `isTracing`, `enrichWithTraceContext`, and `resolveTraceUrl` from trace-helpers; export `OtelTraceContext` type; add `resolveTraceUrl(template, traceId)` for trace URL templates (supports `OTEL_TRACE_URL_TEMPLATE` env var); add `autotel/test-span-collector` entry point.
  - **autotel-playwright**: New package. Playwright fixture: one OTel span per test, injects W3C trace context into `page` and `requestWithTrace` for requests to your API; `step()` helper for child spans; optional `autotel-playwright/reporter` for runner-side spans.
  - **autotel-vitest**: New package. Vitest fixture: one OTel span per test so instrumented code under test appears as child spans; optional reporter for suite/test spans; re-exports autotel/testing utilities.

## 2.19.0

### Minor Changes

- d1bd8cd: - **autotel-sentry**: README updates : clarify Sentry SDK + OTel scenario, link to Sentry OTLP docs, note that Sentry ingestion request spans are not sent, fix `SentrySpanProcessor` backtick typo, add spec-volatility note.
  - **autotel-backends**: Preserve caught error in Google Cloud config : attach original error as `cause` when throwing the user-facing error so the `preserve-caught-error` lint rule is satisfied.

## 2.18.1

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

## 2.18.0

### Minor Changes

- 23ed022: - **autotel-plugins**: Add BigQuery and Kafka plugins.
  - **BigQuery**: OpenTelemetry instrumentation for `@google-cloud/bigquery` (query, insert, load, copy, extract, job tracking; optional query sanitization and GCP semantic attributes). No official OTel support; optional peer dependency.
  - **Kafka**: Composition layer for use with `@opentelemetry/instrumentation-kafkajs`: processing span wrapper with context mode (inherit/link/none), batch lineage for fan-in trace correlation, and correlation ID policy. Re-exports messaging constants and helpers from `common/constants`.
    Kafka plugin EDA enhancements : add `withProducerSpan` and `injectTraceHeaders` for PRODUCER semantics, processing-span context mode, batch lineage attributes, and correlation ID header support.
  - **autotel**: Version alignment with autotel-plugins.
  - **autotel-terminal**: Terminal trace viewer updates : README and setup docs, internal refactor (lib/), and CHANGELOG.

## 2.17.0

### Minor Changes

- e62eb75: - **autotel-plugins**: Add BigQuery and Kafka plugins.
  - **BigQuery**: OpenTelemetry instrumentation for `@google-cloud/bigquery` (query, insert, load, copy, extract, job tracking; optional query sanitization and GCP semantic attributes). No official OTel support; optional peer dependency.
  - **Kafka**: Composition layer for use with `@opentelemetry/instrumentation-kafkajs`: processing span wrapper with context mode (inherit/link/none), batch lineage for fan-in trace correlation, and correlation ID policy. Re-exports messaging constants and helpers from `common/constants`.
  - **autotel**: Version alignment with autotel-plugins.

## 2.16.0

### Minor Changes

- 8a6769a: x

## 2.15.0

### Minor Changes

- c68a580: - **autotel**: Add correlation ID support for event-driven observability (stable join key across events, logs, and spans via AsyncLocalStorage; optional baggage propagation). Add events configuration for `init()`: `includeTraceContext`, `traceUrl`, and baggage enrichment with allow/deny and transforms. Event queue and event subscriber now attach correlation ID and trace context to events. New `autotel/correlation-id` and `autotel/events-config` types used internally; init accepts `events` option.
  - **autotel-subscribers**: EventSubscriber base class and adapters (PostHog, Mixpanel, Amplitude) updated to use `autotel/event-subscriber` types and AutotelEventContext; graceful shutdown and payload normalization aligned with new event context and correlation ID.
  - **autotel-edge**, **autotel-cloudflare**, **autotel-aws**, **autotel-backends**, **autotel-tanstack**, **autotel-terminal**, **autotel-plugins**, **autotel-cli**, **autotel-mcp**, **autotel-web**: Version bumps for compatibility with autotel core.

## 2.14.2

### Patch Changes

- 78202aa: Add logger instrumentation validation to `autotel doctor` command and update documentation for Winston/Bunyan setup.

  **autotel-cli:**
  - Add logger instrumentation check to `autotel doctor` that validates Winston, Bunyan, and Pino instrumentation packages are installed when configured
  - Parse source code to detect `autoInstrumentations` configuration and warn if instrumentation packages are missing
  - Add `logger-checker` utility to extract and validate logger instrumentation setup

  **autotel:**
  - Update README to clarify that Winston and Bunyan instrumentation packages must be installed separately, even though they're included in `@opentelemetry/auto-instrumentations-node`
  - Fix misleading "auto-detects" claims - all loggers require explicit `autoInstrumentations` configuration
  - Update Pino, Winston, and Bunyan examples to show correct setup with `autoInstrumentations` array

## 2.14.1

### Patch Changes

- acfd0de: Add comprehensive test coverage for Datadog backend configuration, including validation, direct cloud ingestion, agent mode, and OTLP logs export functionality.

## 2.14.0

### Minor Changes

- 47c70fb: Update dependencies across all packages:
  - **OpenTelemetry**: Update to v2.5.0 (core packages) and v0.211.0 (SDK packages)
  - **AWS SDK**: Update all client packages from v3.972.0 to v3.975.0
  - **TypeScript ESLint**: Update from v8.53.1 to v8.54.0
  - **Turbo**: Update from v2.7.5 to v2.7.6
  - **Vitest**: Update from v4.0.17 to v4.0.18
  - **@types/node**: Update from v25.0.9 to v25.0.10
  - **Cloudflare Workers Types**: Update from v4.20260120.0 to v4.20260124.0

## 2.13.0

### Minor Changes

- 8256dac: Add comprehensive awaitly integration example demonstrating workflow instrumentation with autotel OpenTelemetry. The new `awaitly-example` app showcases successful workflows, error handling, decision tracking, cache behavior, and visualization features. Updated prettier to 3.8.1 across all packages.

## 2.12.1

### Patch Changes

- 3e12422: Update dependencies across all packages:
  - OpenTelemetry packages: 0.208.0 → 0.210.0
  - OpenTelemetry SDK packages: 2.2.0 → 2.4.0
  - import-in-the-middle: 2.0.1 → 2.0.4
  - pino: 10.1.0 → 10.1.1
  - TypeScript ESLint: 8.52.0 → 8.53.0
  - vitest: 4.0.16 → 4.0.17
  - @types/node: 25.0.3 → 25.0.8

## 2.12.0

### Minor Changes

- 8831cf8: Add canonical log lines (wide events) feature to automatically emit spans as comprehensive log records. Implements the "canonical log line" pattern: one log line per request with all context, making logs queryable as structured data instead of requiring string search.

  **autotel:**
  - New `canonicalLogLines` option in `init()` config
  - `CanonicalLogLineProcessor` for automatic span-to-log conversion
  - Supports root spans only, custom message format, min level filtering
  - Works with any logger (Pino, Winston) or OTel Logs API
  - Attribute redaction support for sensitive data

## 2.11.0

### Minor Changes

- 92206af: Add canonical log lines (wide events) feature to automatically emit spans as comprehensive log records. Implements the "canonical log line" pattern: one log line per request with all context, making logs queryable as structured data instead of requiring string search.

  **autotel:**
  - New `canonicalLogLines` option in `init()` config
  - `CanonicalLogLineProcessor` for automatic span-to-log conversion
  - Supports root spans only, custom message format, min level filtering
  - Works with any logger (Pino, Winston) or OTel Logs API

  **@jagreehal/example-canonical-logs:**
  - New demo app showcasing canonical log lines vs traditional logging
  - Demonstrates the difference between scattered log lines and one wide event per request

## [Unreleased]

### Added

- **Canonical Log Lines (Wide Events)** - Automatically emit spans as comprehensive log records with all context. Implements the "canonical log line" pattern: one log line per request with all attributes, making logs queryable as structured data instead of requiring string search.
  - New `canonicalLogLines` option in `init()` config
  - `CanonicalLogLineProcessor` for automatic span-to-log conversion
  - Supports root spans only, custom message format, min level filtering
  - Works with any logger (Pino, Winston) or OTel Logs API
  - See [Canonical Log Lines documentation](./README.md#canonical-log-lines-wide-events) and [demo app](../../apps/example-canonical-logs)

## 2.10.0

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

## 2.10.0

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

## 2.9.0

### Minor Changes

- 05f2d95: Add messaging adapters, webhook tracing, and distributed workflow support:
  - **`autotel/messaging/adapters`** - Pre-built adapter configurations for common messaging systems (NATS JetStream, Temporal, Cloudflare Queues) with system-specific attribute extraction and context propagation support. Includes Datadog trace context extractor for cross-platform compatibility.
  - **`autotel/webhook`** - "Parking Lot" pattern for tracing async callbacks and webhooks that return hours or days later. Park trace context when initiating operations and retrieve it when callbacks arrive, maintaining end-to-end trace correlation across long-lived async operations.
  - **`autotel/workflow-distributed`** - Distributed workflow tracing with cross-service correlation using W3C baggage propagation. Track workflows that span multiple microservices by propagating workflow identity (workflowId, stepName, stepIndex) via message headers.
  - **`autotel/messaging-testing`** - Testing utilities and helpers for messaging system integration tests.

## 2.8.0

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

## 2.7.0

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

## 2.6.0

### Minor Changes

- 2ae2ece: Add ESM misconfiguration detection and improve documentation
  - Add `isESMMode()` detection to provide context-aware error messages when `@opentelemetry/auto-instrumentations-node` fails to load
  - ESM users now get detailed setup instructions including the correct `autotel/register` pattern
  - Add informational warning when using `integrations` in ESM mode, guiding users to the recommended `getNodeAutoInstrumentations()` pattern
  - Update README.md with modern ESM setup instructions using `autotel/register` (Node 18.19+)
  - Document requirement to install `@opentelemetry/auto-instrumentations-node` as a direct dependency for ESM apps

## 2.5.0

### Minor Changes

- 745ab4c: Add zero-config built-in logger option. Users can now use autotel without providing a logger - a built-in structured JSON logger with automatic trace context injection is used by default. The built-in logger supports dynamic log level control per-request and can be used directly via `createBuiltinLogger()` from 'autotel/logger'. Internal autotel logs are now silent by default to avoid spam.

## 2.4.0

### Minor Changes

- 31edf41: Lazy-load logger + auto instrumentation packages so we only require
  optional peers when a matching logger/integration is configured. Expose
  test hooks for the loader so we can simulate different setups without
  installing every instrumentation locally.

## 2.4.0

### Minor Changes

- 38f0462: Fixed TypeScript type inference for `trace()` function when using the two-argument form (`trace(name, fn)`) or options form (`trace(options, fn)`). Factory functions with no arguments now correctly infer their return types instead of defaulting to `unknown`.

## 2.3.0

### Minor Changes

- bb7c547: Add support for array attributes in trace context

  Extended `setAttribute` and `setAttributes` methods to support array values (string[], number[], boolean[]) in addition to primitive values, aligning with OpenTelemetry's attribute specification. This allows setting attributes like tags, scores, or flags as arrays.

## 2.2.0

### Minor Changes

- 79f49aa: Updated example

## Released

Initial release as `autotel` (renamed from `autotel`).
