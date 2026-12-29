# autotel-skybridge

## 0.2.0

### Minor Changes

- 0021bb0: Trace MCP Apps built with mcp-use, and see more of each MCP request.

  - **mcp-use** (`autotel-mcp-use`, new): `mcpUseTracing()` traces tool calls, resource reads and prompts. `instrumentMcpUse()` flushes on close.
  - **MCP** (`autotel-mcp-instrumentation`): `traceWholeRequest` includes validation in each span. Cancelled requests carry `mcp.request.cancelled`, call events carry `geo.country.iso_code`, spans report output schema failures, and view URIs drop their cache key.
  - **Skybridge** (`autotel-skybridge`): `viewErrorTool()` traces errors from your views and links them to the call that rendered the view.
  - **Core** (`autotel`, `autotel-edge`): an error you record and rethrow appears once on its span. In `autotel`, spans you set to `UNSET` leave out `operation.success`.

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel-mcp-instrumentation@63.2.0

## 0.1.16

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel-mcp-instrumentation@63.1.0

## 0.1.15

### Patch Changes

- Updated dependencies [e9024e8]
  - autotel-mcp-instrumentation@63.0.0

## 0.1.14

### Patch Changes

- cc108c9: Product analytics for MCP servers. `instrumentMcpServer(server, { trackCalls: true })` sends one event per request to your `init()` subscribers and to any OTLP backend, whatever the trace sampling rate. `trackCalls: { content: true }` adds redacted arguments, results and failure text. `PostHogSubscriber` sends these as PostHog's `$mcp_*` events for its MCP Analytics views, and with `serverless: true` the answer waits for PostHog to have them.

  - `autotel`: `flushRootTelemetry()` delivers events tracked after a root span ends. `forceFlushOnShutdown` also flushes log records. `shutdown()` waits up to 1.5 seconds for deliveries in progress. Sampled-out calls get the full trace context, including `ctx.track`.
  - `autotel-mcp-instrumentation`: `captureModel` also covers `reportMissingTools`, and `redact` applies to the missing-tool description. Needs `autotel` 9.11 or later, as does `autotel-skybridge`.
  - `autotel-posthog`: events keep their own timestamp.
  - `autotel-edge`: `autotel-edge/events` loads from CommonJS.

- Updated dependencies [cc108c9]
  - autotel-mcp-instrumentation@62.1.0

## 0.1.13

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.
- Updated dependencies [7fce0e6]
  - autotel-mcp-instrumentation@62.0.3

## 0.1.12

### Patch Changes

- Updated dependencies [24906ee]
  - autotel-mcp-instrumentation@62.0.2

## 0.1.11

### Patch Changes

- 4cdaa1e: Set minimum supported autotel peer versions for MCP instrumentation, Skybridge, Effect, EventCatalog, and the express-zod-api adapter. Preserve these ranges during Changesets releases and check the release configuration.
- Updated dependencies [4cdaa1e]
  - autotel-mcp-instrumentation@62.0.1

## 0.1.10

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
  - autotel-mcp-instrumentation@62.0.0
  - autotel@9.10.0

## 0.1.9

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0
  - autotel-mcp-instrumentation@61.2.0

## 0.1.8

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0
  - autotel-mcp-instrumentation@61.1.0

## 0.1.7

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

- Updated dependencies [6574e6b]
  - autotel-mcp-instrumentation@61.0.0
  - autotel@9.5.2

## 0.1.6

### Patch Changes

- Updated dependencies [2f6178b]
  - autotel-mcp-instrumentation@60.1.0

## 0.1.5

### Patch Changes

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

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0
  - autotel-mcp-instrumentation@60.0.0

## 0.1.4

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
  - autotel-mcp-instrumentation@59.3.1

## 0.1.3

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2
  - autotel-mcp-instrumentation@59.3.1

## 0.1.2

### Patch Changes

- Updated dependencies [e01b63f]
  - autotel-mcp-instrumentation@59.3.0

## 0.1.1

### Patch Changes

- Updated dependencies [62394b8]
  - autotel-mcp-instrumentation@59.2.0

## 0.1.0

### Minor Changes

- 0472a97: Add `autotel-skybridge`. `skybridgeTracing()` traces tool calls, resource reads and prompts in Skybridge MCP Apps, parents each span to the caller's `_meta` trace context, and puts the original exception and structured error fields on the span.

  `autotel-mcp-instrumentation` exports `traceMcpHandler()` for frameworks with a request hook. An `isError` tool span carries the failure text as its status message. The duration metric keeps client-supplied names out: a request the SDK rejects takes the bare method name, and resource URIs stay on the span.

  `autotel` treats a span with a remote parent as a root for `flushOnRootSpanEnd` and `forceFlushOnShutdown`, so a serverless server exports the spans of each request. When an operation sets an `ERROR` status and returns, `trace()` records `operation.success: false` and `error: true`, and metrics and tail sampling count it as failed.

### Patch Changes

- Updated dependencies [0472a97]
  - autotel-mcp-instrumentation@59.1.0
  - autotel@7.10.1
