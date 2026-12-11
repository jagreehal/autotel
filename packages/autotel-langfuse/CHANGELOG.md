# autotel-langfuse

## 1.0.1

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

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

## 0.3.2

### Patch Changes

- eab108d: Update dependencies to their latest releases.

## 0.3.1

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.

## 0.3.0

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

## 0.2.0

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

Nothing has been released yet. This file is where `changesets` writes the
release notes on the first publish; the pending entry lives in
`.changeset/langfuse-compatibility.md` until then.
