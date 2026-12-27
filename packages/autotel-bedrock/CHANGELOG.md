# autotel-bedrock

## 4.0.4

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel-genai@3.0.0

## 4.0.3

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel-genai@2.0.0

## 4.0.2

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 4.0.1

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel-genai@1.0.0

## 4.0.0

### Major Changes

- 1d91adc: You supply every price, dated.

  - autotel-genai: register prices with `registerModelPricing({...})`, or pass `pricing` to `autotelTelemetry`, `createGenAiObserver` or a single call. `registeredModelPricing()` lists what is in effect. A model you have not priced records `gen_ai.usage.cost.unpriced_model`.
  - Add `asOf` and `source` to a price. Every span that carries a cost records the date as `gen_ai.usage.cost.price_as_of`, and `priceAsOf(model)` returns it.
  - A model's `serverToolPer1K` prices its server-side tools.
  - autotel-genai drops `MODEL_PRICING` and `SERVER_TOOL_PRICING_PER_1K`; autotel-bedrock drops `BEDROCK_PRICING` and `BedrockModelPricing`. Register the prices you use at startup to keep your costs.

### Patch Changes

- Updated dependencies [1d91adc]
  - autotel-genai@0.17.0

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

- Updated dependencies [039f92c]
  - autotel-genai@0.16.14

## 2.0.2

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel-genai@0.16.3

## 2.0.1

### Patch Changes

- Updated dependencies [47f8bd7]
  - autotel-genai@0.16.0

## 2.0.0

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel-genai@0.15.0

## 1.0.0

### Minor Changes

- c9323a9: New package `autotel-bedrock`: `bedrockCompatibility()` normalises inference-profile ids and ARNs to the foundation model and adds `cloud.*` attributes; `bedrockProviderAttributes` records Bedrock's own stop reason, whether a guardrail intervened and which one; `BEDROCK_PRICING` prices the models that exist only behind Bedrock.

  `autotel-genai`: `autotelTelemetry({ providerAttributes })` hands the provider's raw finish reason and `providerMetadata` (from the model call's result or its stream's `finish` part) to a hook that adds attributes to the `chat` span. `subscribeAiTelemetry` reads the unified finish reason from AI SDK 7 model responses. `wrapEvaluationModel` and `evaluationScore` for evaluation calls.

  `autotel-aws`: `wrapHandler` and `traceLambda` flush telemetry before the handler returns, so spans export before Lambda freezes the sandbox (`{ flush: false }` opts out); a flush that fails leaves the handler's own result or error in place.

  `autotel`: `init()` registers providers through its own `AutotelSdk`, so bundles that contain `init()` no longer carry the gRPC, Prometheus and file-config exporters `@opentelemetry/sdk-node` imports. `sdkFactory` still accepts a `NodeSDK` built from the same options. `shutdown()` flushes every provider before shutting it down.

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel-genai@0.14.0
