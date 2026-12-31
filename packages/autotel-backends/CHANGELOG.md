# autotel-backends

## 3.0.24

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0

## 3.0.23

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0

## 3.0.22

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0

## 3.0.21

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0

## 3.0.20

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0

## 3.0.19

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

## 3.0.18

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0

## 3.0.17

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1

## 3.0.16

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 3.0.15

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0

## 3.0.14

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0

## 3.0.13

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2

## 3.0.12

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1

## 3.0.11

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0

## 3.0.10

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1

## 3.0.9

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0

## 3.0.8

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0

## 3.0.7

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2

## 3.0.6

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1

## 3.0.5

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0

## 3.0.4

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0

## 3.0.3

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0

## 3.0.2

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0

## 3.0.1

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0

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

### Patch Changes

- 3c872f2: Span and route names that group in every backend.

  - **autotel**: `setHttpServerRoute(route, { keepExisting: true })` keeps a route already recorded, and `captureHttpServerRoute()` in `autotel/testing` tests the handoff. `httpClientUrlTemplate` names outbound `http` and `fetch` spans `{method} {url.template}`. `spanEnrichers` receive `onEnding`. A hand-built `ExpressInstrumentation` gets the default `ignoreLayersType`. The `default` and `strict` redactor presets cover bank details and date of birth.
  - **autotel-adapters**: a fuller route already on the server span, such as Express instrumentation's template across nested routers, stays.
  - **autotel-backends**: `otlpRelay` forwards the browser's `user-agent`.
  - **autotel-datadog**: `datadogNames()` from `autotel-datadog/names` sets Datadog's `resource.name` on outbound HTTP and MCP spans and `operation.name` on internal spans.
  - **autotel-devtools**: the logo and favicon are 🔭.
  - **autotel-mongoose**: `instrumentHooks: true` traces every hook except `init`, which fires once per hydrated document. Pass `{ exclude: [] }` to trace it.
  - **autotel-tanstack**: server functions are named `METHOD /_serverFn` with the function id as an attribute. With `router: getRouter()`, requests take their matched route, `basepath` and `rewrite` included, and request spans run under the HTTP server span.
  - **autotel-web**: full-mode fetch and XHR spans with an id in the path are named `METHOD /clients/:id` with `url.template`, lean-mode spans `browser /clients/:id`, and `urlIdPatterns` adds id formats. `captureException()` records an `exception` span, failed chunk loads group as `chunk_load_error`, lean-mode spans carry the response status, and web-vital targets stay under 100 characters.

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0

## 2.15.2

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1

## 2.15.1

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0

## 2.15.0

### Minor Changes

- 3acd402: Join autotel-web traces to the frontend SDKs a page already runs, in layers you choose.

  - **`autotel-web/join`** (new): `enrichSpans()` and `currentSpanContext()` are the building blocks for joining any SDK. A vendor's session becomes `session.id` on spans, baggage, logs and events, with one decision for sampling. An error from a failed request links to that request's trace. Joins compose: the first one owns `session.id` and the others record `<name>.session.id`.
  - **`autotel-web`**: `version` and `environment` options; `ignoreUrls`; other telemetry SDKs' uploads stay untraced; endpoints accept a query string.
  - **`autotel-sentry/browser`** (new): `joinSentry(Sentry)` puts the trace on every Sentry error and the user and replay on spans. `sentryOtlpConfig().browserEndpoint` exports from the browser straight to Sentry.
  - **`autotel-datadog`** (new): `joinDatadog(datadogRum)` puts the trace on RUM errors and the RUM session, user and replay link on spans.
  - **`autotel-backends/relay`** (new): `otlpRelay()` forwards a page's OTLP to any backend preset, with the API key added on the server.
  - **`autotel-posthog`**: rebuilt on `autotel-web/join`. `traceProperties(error)` links a failed request's exception to its trace. Diagnostics read `[autotel-web:posthog]`.
  - **Sentry 11**: docs, examples and `autotel-cli` use `@sentry/node` 11's defaults.
  - **`apps/example-datadog-react-express`** (new): React 19, react-router 7, TanStack Query and Express, with Datadog tracing as the base and RUM and PostHog as optional layers.

## 2.14.20

### Patch Changes

- Updated dependencies [d753d18]
  - autotel@8.7.0

## 2.14.19

### Patch Changes

- Updated dependencies [a42d45f]
  - autotel@8.6.2

## 2.14.18

### Patch Changes

- 19faa95: `createDatadogConfig()` now exports metrics with delta temporality for direct ingestion, so counters, histograms and instrumentation metrics such as `http.client.request.duration` show up in Datadog. Agent mode is unchanged, and an explicit `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` still takes precedence.

## 2.14.17

### Patch Changes

- Updated dependencies [e27fe95]
  - autotel@8.6.1

## 2.14.16

### Patch Changes

- Updated dependencies [d62deb1]
  - autotel@8.6.0

## 2.14.15

### Patch Changes

- Updated dependencies [3e5fb70]
  - autotel@8.5.0

## 2.14.14

### Patch Changes

- Updated dependencies [615995a]
  - autotel@8.4.1

## 2.14.13

### Patch Changes

- Updated dependencies [4157f58]
  - autotel@8.4.0

## 2.14.12

### Patch Changes

- Updated dependencies [dfea242]
  - autotel@8.3.0

## 2.14.11

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2

## 2.14.10

### Patch Changes

- Updated dependencies [c45d662]
  - autotel@8.2.1

## 2.14.9

### Patch Changes

- Updated dependencies [77093ad]
  - autotel@8.2.0

## 2.14.8

### Patch Changes

- Updated dependencies [86124a8]
- Updated dependencies [47f8bd7]
  - autotel@8.1.0

## 2.14.7

### Patch Changes

- Updated dependencies [db02467]
  - autotel@8.0.0

## 2.14.6

### Patch Changes

- Updated dependencies [0472a97]
  - autotel@7.10.1

## 2.14.5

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

## 2.14.4

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0

## 2.14.3

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0

## 2.14.2

### Patch Changes

- Updated dependencies [a72aaef]
  - autotel@7.7.1

## 2.14.1

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0

## 2.14.0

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

## 2.13.15

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2

## 2.13.14

### Patch Changes

- Updated dependencies [cb05004]
  - autotel@7.6.1

## 2.13.13

### Patch Changes

- Updated dependencies [10c3f93]
  - autotel@7.6.0

## 2.13.12

### Patch Changes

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

- Updated dependencies [a271e71]
  - autotel@7.5.0

## 2.13.11

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0

## 2.13.10

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0

## 2.13.9

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0

## 2.13.8

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0

## 2.13.7

### Patch Changes

- Updated dependencies [4c859aa]
  - autotel@7.0.1

## 2.13.6

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0

## 2.13.5

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0

## 2.13.4

### Patch Changes

- Updated dependencies [b37813b]
  - autotel@6.4.1

## 2.13.3

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0

## 2.13.2

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0

## 2.13.1

### Patch Changes

- Updated dependencies [7bad202]
  - autotel@6.2.1

## 2.13.0

### Minor Changes

- 0f518c6: Measure ingest-to-queryable lag, and send to Logfire and Langfuse.

  **`autotel health --otlp-endpoint <url>`** writes one probe span and polls the
  read backend until it comes back, reporting `freshness.timeToQueryableSeconds`.

  This is the number that decides whether a write-then-read loop works at all.
  Hosted backends differ by two orders of magnitude in ingest lag, and on a slow
  one an agent that writes and immediately reads sees nothing and concludes the
  operation produced no telemetry. Reachability alone doesn't distinguish those.

  - The probe span is serialized by `@opentelemetry/otlp-transformer`, so the
    payload is whatever the spec says rather than hand-built JSON.
  - It sends OTLP **protobuf** by default — the encoding every OTLP/HTTP receiver
    must accept, and the only one some vendors take. The built-in collector parses
    JSON and is switched automatically; `--otlp-encoding json|protobuf` overrides.
    A rejected payload reports which encoding was sent and which to try.
  - Auth for hosted endpoints comes from the standard
    `OTEL_EXPORTER_OTLP_HEADERS` (`Authorization=<token>`), so no token reaches
    argv. Note this is the **write** credential, which for most vendors is a
    different token from the read one the query backend uses.
  - `--freshness-timeout-ms` bounds the wait (default 120000).

  **New backend presets** in `autotel-backends`:

  ```typescript
  import { createLogfireConfig } from 'autotel-backends/logfire';
  import { createLangfuseConfig } from 'autotel-backends/langfuse';
  ```

  Both force OTLP/HTTP, since neither vendor accepts gRPC and most OTel SDKs
  default to it. `createLogfireConfig` defaults to Logfire's token-routed ingest
  host so a token from one data region can't fail against another region's
  endpoint, and sends the write token bare — its query API wants
  `Bearer <read-token>` instead, a different credential in a different format.
  `createLangfuseConfig` builds basic auth from the public/secret key pair and
  opts into v4 ingestion, which keeps traces queryable promptly.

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

## 2.12.43

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0

## 2.12.42

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0

## 2.12.41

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

## 2.12.40

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0

## 2.12.39

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5

## 2.12.38

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

- Updated dependencies [4b7ad78]
  - autotel@4.2.4

## 2.12.37

### Patch Changes

- Updated dependencies [830b6a4]
  - autotel@4.2.3

## 2.12.36

### Patch Changes

- Updated dependencies [0b1e332]
  - autotel@4.2.2

## 2.12.35

### Patch Changes

- Updated dependencies [38ae023]
  - autotel@4.2.1

## 2.12.34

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

## 2.12.33

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0

## 2.12.32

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

## 2.12.31

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0

## 2.12.30

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0

## 2.12.29

### Patch Changes

- Updated dependencies [47a69ac]
  - autotel@3.6.0

## 2.12.28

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

## 2.12.25

### Patch Changes

- Updated dependencies [bb9a1b7]
  - autotel@3.4.2

## 2.12.24

### Patch Changes

- Updated dependencies [ea2cb4a]
  - autotel@3.4.1

## 2.12.23

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0

## 2.12.22

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel@3.3.1

## 2.12.21

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0

## 2.12.20

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0

## 2.12.19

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

- Updated dependencies [3966db0]
  - autotel@3.1.1

## 2.12.18

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0

## 2.12.17

### Patch Changes

- Updated dependencies [ee60622]
  - autotel@3.0.7

## 2.12.16

### Patch Changes

- Updated dependencies [8d5d84d]
  - autotel@3.0.6

## 2.12.15

### Patch Changes

- Updated dependencies [1a8bedd]
  - autotel@3.0.5

## 2.12.14

### Patch Changes

- Updated dependencies [3a21282]
  - autotel@3.0.4

## 2.12.13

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

## 2.12.12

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

## 2.12.11

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel@3.0.1

## 2.12.10

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0

## 2.12.9

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel@2.26.3

## 2.12.8

### Patch Changes

- Updated dependencies [abe7674]
  - autotel@2.26.2

## 2.12.7

### Patch Changes

- Updated dependencies [dc471ef]
  - autotel@2.26.1

## 2.12.6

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

## 2.12.5

### Patch Changes

- Updated dependencies [f4ac1c3]
  - autotel@2.25.5

## 2.12.4

### Patch Changes

- Updated dependencies [32e088f]
  - autotel@2.25.4

## 2.12.3

### Patch Changes

- Updated dependencies [3a5b723]
  - autotel@2.25.3

## 2.12.2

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

## 2.12.1

### Patch Changes

- c6010e1: Improve package compatibility and tooling consistency across the monorepo.
  - Add CommonJS build output/exports where missing (including `autotel` entrypoints and backend/MCP package builds) to improve `require()` interoperability.
  - Roll forward shared dependency versions across affected packages/apps to keep examples and libraries aligned on the same toolchain.

- Updated dependencies [c6010e1]
  - autotel@2.25.1

## 2.12.0

### Minor Changes

- 04c370a: This release rolls out a monorepo-wide refresh across the Autotel package family with coordinated minor updates.

  Highlights:
  - Align package internals and workspace metadata for the next release wave.
  - Improve reliability of test and quality workflows used across packages.
  - Keep package behavior and public APIs consistent while shipping incremental enhancements across the ecosystem.

### Patch Changes

- Updated dependencies [04c370a]
  - autotel@2.25.0

## 2.11.4

### Patch Changes

- Updated dependencies [3438fe4]
  - autotel@2.24.1

## 2.11.3

### Patch Changes

- Updated dependencies [88b4eab]
- Updated dependencies [88b4eab]
  - autotel@2.24.0

## 2.11.2

### Patch Changes

- 65b2fc9: - Bug fixes and dependency updates across packages.
  - example-vitest: API tests use a random port (when `API_BASE_URL`/`PORT` unset) to avoid EADDRINUSE on port 3000.
- Updated dependencies [65b2fc9]
  - autotel@2.23.1

## 2.11.1

### Patch Changes

- Updated dependencies [eb28f60]
- Updated dependencies [f772504]
  - autotel@2.23.0

## 2.11.0

### Minor Changes

- 1155c72: - **autotel-backends**: Add Grafana backend; export and type updates.
  - **autotel, autotel-\***: Dependency bumps, docs/comment updates, and version alignment across the monorepo.

### Patch Changes

- Updated dependencies [1155c72]
  - autotel@2.22.0

## 2.10.0

### Minor Changes

- c710c71: Add option to hide free/busy times (or selected attributes) in console export and related exporters.

### Patch Changes

- Updated dependencies [c710c71]
  - autotel@2.21.0

## 2.9.1

### Patch Changes

- Updated dependencies [6b67787]
  - autotel@2.20.0

## 2.9.0

### Minor Changes

- d1bd8cd: - **autotel-sentry**: README updates : clarify Sentry SDK + OTel scenario, link to Sentry OTLP docs, note that Sentry ingestion request spans are not sent, fix `SentrySpanProcessor` backtick typo, add spec-volatility note.
  - **autotel-backends**: Preserve caught error in Google Cloud config : attach original error as `cause` when throwing the user-facing error so the `preserve-caught-error` lint rule is satisfied.

### Patch Changes

- Updated dependencies [d1bd8cd]
  - autotel@2.19.0

## 2.8.4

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

## 2.8.3

### Patch Changes

- Updated dependencies [23ed022]
  - autotel@2.18.0

## 2.8.2

### Patch Changes

- Updated dependencies [e62eb75]
  - autotel@2.17.0

## 2.8.1

### Patch Changes

- Updated dependencies [8a6769a]
  - autotel@2.16.0

## 2.8.0

### Minor Changes

- c68a580: - **autotel**: Add correlation ID support for event-driven observability (stable join key across events, logs, and spans via AsyncLocalStorage; optional baggage propagation). Add events configuration for `init()`: `includeTraceContext`, `traceUrl`, and baggage enrichment with allow/deny and transforms. Event queue and event subscriber now attach correlation ID and trace context to events. New `autotel/correlation-id` and `autotel/events-config` types used internally; init accepts `events` option.
  - **autotel-subscribers**: EventSubscriber base class and adapters (PostHog, Mixpanel, Amplitude) updated to use `autotel/event-subscriber` types and AutotelEventContext; graceful shutdown and payload normalization aligned with new event context and correlation ID.
  - **autotel-edge**, **autotel-cloudflare**, **autotel-aws**, **autotel-backends**, **autotel-tanstack**, **autotel-terminal**, **autotel-plugins**, **autotel-cli**, **autotel-mcp**, **autotel-web**: Version bumps for compatibility with autotel core.

### Patch Changes

- Updated dependencies [c68a580]
  - autotel@2.15.0

## 2.7.2

### Patch Changes

- Updated dependencies [78202aa]
  - autotel@2.14.2

## 2.7.1

### Patch Changes

- acfd0de: Add comprehensive test coverage for Datadog backend configuration, including validation, direct cloud ingestion, agent mode, and OTLP logs export functionality.
- Updated dependencies [acfd0de]
  - autotel@2.14.1

## 2.7.0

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

## 2.6.0

### Minor Changes

- 8256dac: Add comprehensive awaitly integration example demonstrating workflow instrumentation with autotel OpenTelemetry. The new `awaitly-example` app showcases successful workflows, error handling, decision tracking, cache behavior, and visualization features. Updated prettier to 3.8.1 across all packages.

### Patch Changes

- Updated dependencies [8256dac]
  - autotel@2.13.0

## 2.5.1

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

## 2.5.0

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

## 2.4.1

### Patch Changes

- Updated dependencies [92206af]
  - autotel@2.11.0

## 2.4.0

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

## 2.4.0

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

## 2.3.1

### Patch Changes

- Updated dependencies [05f2d95]
  - autotel@2.9.0

## 2.3.0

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

## 2.2.6

### Patch Changes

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

- Updated dependencies [bc0e668]
  - autotel@2.7.0

## 2.2.5

### Patch Changes

- Updated dependencies [2ae2ece]
  - autotel@2.6.0

## 2.2.4

### Patch Changes

- Updated dependencies [745ab4c]
  - autotel@2.5.0

## 2.2.3

### Patch Changes

- Updated dependencies [31edf41]
  - autotel@2.4.0

## 2.2.2

### Patch Changes

- Updated dependencies [38f0462]
  - autotel@2.4.0

## 2.2.1

### Patch Changes

- Updated dependencies [bb7c547]
  - autotel@2.3.0

## 2.2.0

### Minor Changes

- 79f49aa: Updated example

### Patch Changes

- Updated dependencies [79f49aa]
  - autotel@2.2.0

## 2.1.0

### Minor Changes

- ec3b0c7: Add YAML configuration support and zero-config auto-instrumentation
  - **YAML Configuration**: Configure autotel via `autotel.yaml` files with environment variable substitution
  - **Zero-config setup**: New `autotel/auto` entry point for automatic initialization from YAML or environment variables
  - **ESM loader registration**: New `autotel/register` entry point for easier ESM instrumentation setup without NODE_OPTIONS
  - **Improved CommonJS compatibility**: Better support for CommonJS plugins and instrumentations

## Released

Initial release as `autotel-backends` (renamed from `autotel-backends`).
