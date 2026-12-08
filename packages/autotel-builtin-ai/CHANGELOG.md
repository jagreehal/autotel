# autotel-builtin-ai

## 6.0.0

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

## 5.0.0

### Major Changes

- 7e9a03f: Trace tool exchanges, sessions, context and metrics on Chrome's built-in AI, measured on Canary 159.

  `autotel-builtin-ai`:

  - A question on a `LanguageModel` session with `tools` becomes one trace: an `invoke_agent` root, each turn, and an `execute_tool` span per tool run, matched by `callId`.
  - Spans carry the GenAI attributes that apply on device (`gen_ai.provider.name`, `gen_ai.conversation.id`, `gen_ai.request.stream`, `gen_ai.output.type`, `gen_ai.response.finish_reasons`, `gen_ai.response.time_to_first_chunk`), plus messages, system instructions, tool definitions and tool arguments and results with `capturePayloads`.
  - Session ids and parent ids, turn index, and spans for `clone`, `destroy`, `append` and `measureContextUsage`.
  - Context usage, remaining tokens, utilisation and compaction; `SemanticEmbedder` spans carry the embedding space as `gen_ai.request.model`.
  - Refusal kinds `user_activation_required`, `feature_disabled` and `download_failed`, plus `builtin_ai.create.user_activation` and `builtin_ai.request.output_languages`.
  - Metrics: `gen_ai.client.operation.duration`, `gen_ai.client.operation.time_to_first_chunk` and `builtin_ai.create.duration`.
  - Every span carries the device's memory, CPU tier and logical cores. `readTurn()` is exported.

  Breaking: the package takes an OpenTelemetry `tracer` (default: the global provider's) in place of `span`, `@opentelemetry/api` replaces `autotel-web` as the peer dependency, and the `autotel-builtin-ai/core` entry is gone. Captured content moves to `gen_ai.input.messages` / `gen_ai.output.messages`, time to first token to `gen_ai.response.time_to_first_chunk` (seconds), and `gen_ai.operation.name` names the GenAI operation; the method stays on `builtin_ai.method`.

  `autotel-devtools`: the GenAI view shows a runtime-reported context window and compaction, names built-in AI spans by the API that answered, and gives an agent exchange its own timeline row.

## 4.0.2

### Patch Changes

- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel-web@3.0.0

## 4.0.1

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
- Updated dependencies [168bb99]
  - autotel-web@2.4.0

## 4.0.0

### Patch Changes

- Updated dependencies [f039b65]
  - autotel-web@2.2.0

## 3.0.0

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel-web@2.1.0

## 2.0.0

### Patch Changes

- Updated dependencies [dfacb4d]
  - autotel-web@2.0.0

## 1.0.1

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [cd007ec]
  - autotel-web@1.15.2

## 1.0.0

### Patch Changes

- Updated dependencies [dbd968d]
- Updated dependencies [10c3f93]
  - autotel-web@1.15.0

## 0.2.0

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

### Patch Changes

- Updated dependencies [a271e71]
  - autotel-web@1.14.1
