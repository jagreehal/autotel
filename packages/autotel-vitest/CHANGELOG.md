# autotel-vitest

## 0.6.4

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0
  - autotel-schema@21.0.4

## 0.6.3

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0
  - autotel-schema@21.0.3

## 0.6.2

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0
  - autotel-schema@21.0.2

## 0.6.1

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0
  - autotel-schema@21.0.1

## 0.6.0

### Minor Changes

- 512c29e: Test event-driven flows across services from the traces they send.

  - `autotel-vitest/matchers`: `toHavePublished`, `toHaveConsumed`, `toHaveReceivedRequest` and `toConformTo`.
  - `autotel-vitest`: each test has its own trace, linked to Vitest's span, with `experimental.openTelemetry`. Import `otelTestCollector` from `autotel-vitest/collector` in the `sdkPath` file.
  - `autotel-devtools/testing`: `waitForDistributedTrace` returns a finished flow, including consumers that link to the producer. The receiver keeps the most recently updated traces.
  - `autotel-schema`: scenarios and proposals follow span links. An event declared `status: 'error'` has to end with that status at least once: after closure, an event whose spans all succeed gets a `missing_error` violation, and `status: 'any'` accepts either status on every span. A consumer that links into a flow continues it under `root-span-closed`.
  - `autotel-aws`: EventBridge and Kinesis spans carry the standard `messaging.*` attributes. Kinesis record handlers record `messaging.operation.type: process`. `SNSPublisher.publish` with a `targetArn` records it as `aws.sns.target_arn`.
  - `autotel`: batch consumers record `messaging.operation.type: process`, and `SerializedSpan` includes links.

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0
  - autotel-schema@21.0.0

## 0.5.24

### Patch Changes

- Updated dependencies [681412f]
  - autotel@9.11.1

## 0.5.23

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0

## 0.5.22

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1

## 0.5.21

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 0.5.20

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0

## 0.5.19

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0

## 0.5.18

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2

## 0.5.17

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1

## 0.5.16

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0

## 0.5.15

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1

## 0.5.14

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0

## 0.5.13

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0

## 0.5.12

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2

## 0.5.11

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1

## 0.5.10

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0

## 0.5.9

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0

## 0.5.8

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0

## 0.5.7

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0

## 0.5.6

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0

## 0.5.5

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

## 0.5.4

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1

## 0.5.3

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0

## 0.5.2

### Patch Changes

- Updated dependencies [d753d18]
  - autotel@8.7.0

## 0.5.1

### Patch Changes

- Updated dependencies [a42d45f]
  - autotel@8.6.2

## 0.5.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [e27fe95]
  - autotel@8.6.1

## 0.4.76

### Patch Changes

- Updated dependencies [d62deb1]
  - autotel@8.6.0

## 0.4.75

### Patch Changes

- Updated dependencies [3e5fb70]
  - autotel@8.5.0

## 0.4.74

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

## 0.4.73

### Patch Changes

- Updated dependencies [4157f58]
  - autotel@8.4.0

## 0.4.72

### Patch Changes

- Updated dependencies [dfea242]
  - autotel@8.3.0

## 0.4.71

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2

## 0.4.70

### Patch Changes

- Updated dependencies [c45d662]
  - autotel@8.2.1

## 0.4.69

### Patch Changes

- Updated dependencies [77093ad]
  - autotel@8.2.0

## 0.4.68

### Patch Changes

- Updated dependencies [86124a8]
- Updated dependencies [47f8bd7]
  - autotel@8.1.0

## 0.4.67

### Patch Changes

- Updated dependencies [db02467]
  - autotel@8.0.0

## 0.4.66

### Patch Changes

- Updated dependencies [0472a97]
  - autotel@7.10.1

## 0.4.65

### Patch Changes

- Updated dependencies [32cf958]
- Updated dependencies [4b9125f]
  - autotel@7.10.0

## 0.4.64

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0

## 0.4.63

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0

## 0.4.62

### Patch Changes

- Updated dependencies [a72aaef]
  - autotel@7.7.1

## 0.4.61

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0

## 0.4.60

### Patch Changes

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

## 0.4.59

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2

## 0.4.58

### Patch Changes

- Updated dependencies [cb05004]
  - autotel@7.6.1

## 0.4.57

### Patch Changes

- Updated dependencies [10c3f93]
  - autotel@7.6.0

## 0.4.56

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0

## 0.4.55

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0

## 0.4.54

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0

## 0.4.53

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0

## 0.4.52

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0

## 0.4.51

### Patch Changes

- Updated dependencies [4c859aa]
  - autotel@7.0.1

## 0.4.50

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0

## 0.4.49

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0

## 0.4.48

### Patch Changes

- Updated dependencies [b37813b]
  - autotel@6.4.1

## 0.4.47

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0

## 0.4.46

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0

## 0.4.45

### Patch Changes

- Updated dependencies [7bad202]
  - autotel@6.2.1

## 0.4.44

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

## 0.4.43

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0

## 0.4.42

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0

## 0.4.41

### Patch Changes

- Updated dependencies [9030f83]
  - autotel@5.0.0

## 0.4.40

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0

## 0.4.39

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5

## 0.4.38

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

- Updated dependencies [4b7ad78]
  - autotel@4.2.4

## 0.4.37

### Patch Changes

- Updated dependencies [830b6a4]
  - autotel@4.2.3

## 0.4.36

### Patch Changes

- Updated dependencies [0b1e332]
  - autotel@4.2.2

## 0.4.35

### Patch Changes

- Updated dependencies [38ae023]
  - autotel@4.2.1

## 0.4.34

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

## 0.4.33

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0

## 0.4.32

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

## 0.4.31

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0

## 0.4.30

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0

## 0.4.29

### Patch Changes

- 0e944ed: Add missing license metadata to package manifests.
- Updated dependencies [47a69ac]
  - autotel@3.6.0

## 0.4.28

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

## 0.4.25

### Patch Changes

- Updated dependencies [bb9a1b7]
  - autotel@3.4.2

## 0.4.24

### Patch Changes

- Updated dependencies [ea2cb4a]
  - autotel@3.4.1

## 0.4.23

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0

## 0.4.22

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel@3.3.1

## 0.4.21

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0

## 0.4.20

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0

## 0.4.19

### Patch Changes

- Updated dependencies [3966db0]
  - autotel@3.1.1

## 0.4.18

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0

## 0.4.17

### Patch Changes

- Updated dependencies [ee60622]
  - autotel@3.0.7

## 0.4.16

### Patch Changes

- Updated dependencies [8d5d84d]
  - autotel@3.0.6

## 0.4.15

### Patch Changes

- 1a8bedd: Updated dependencies
- Updated dependencies [1a8bedd]
  - autotel@3.0.5

## 0.4.14

### Patch Changes

- Updated dependencies [3a21282]
  - autotel@3.0.4

## 0.4.13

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

## 0.4.12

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

## 0.4.11

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel@3.0.1

## 0.4.10

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0

## 0.4.9

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel@2.26.3

## 0.4.8

### Patch Changes

- Updated dependencies [abe7674]
  - autotel@2.26.2

## 0.4.7

### Patch Changes

- Updated dependencies [dc471ef]
  - autotel@2.26.1

## 0.4.6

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

## 0.4.5

### Patch Changes

- Updated dependencies [f4ac1c3]
  - autotel@2.25.5

## 0.4.4

### Patch Changes

- Updated dependencies [32e088f]
  - autotel@2.25.4

## 0.4.3

### Patch Changes

- Updated dependencies [3a5b723]
  - autotel@2.25.3

## 0.4.2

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

## 0.4.1

### Patch Changes

- Updated dependencies [c6010e1]
  - autotel@2.25.1

## 0.4.0

### Minor Changes

- 04c370a: This release rolls out a monorepo-wide refresh across the Autotel package family with coordinated minor updates.

  Highlights:
  - Align package internals and workspace metadata for the next release wave.
  - Improve reliability of test and quality workflows used across packages.
  - Keep package behavior and public APIs consistent while shipping incremental enhancements across the ecosystem.

### Patch Changes

- Updated dependencies [04c370a]
  - autotel@2.25.0

## 0.3.5

### Patch Changes

- Updated dependencies [3438fe4]
  - autotel@2.24.1

## 0.3.4

### Patch Changes

- Updated dependencies [88b4eab]
- Updated dependencies [88b4eab]
  - autotel@2.24.0

## 0.3.3

### Patch Changes

- Updated dependencies [65b2fc9]
  - autotel@2.23.1

## 0.3.2

### Patch Changes

- Updated dependencies [eb28f60]
- Updated dependencies [f772504]
  - autotel@2.23.0

## 0.3.1

### Patch Changes

- Updated dependencies [1155c72]
  - autotel@2.22.0

## 0.3.0

### Minor Changes

- c710c71: Add option to hide free/busy times (or selected attributes) in console export and related exporters.

### Patch Changes

- Updated dependencies [c710c71]
  - autotel@2.21.0

## 0.2.0

### Minor Changes

- 6b67787: - **autotel**: Export `getTraceContext`, `isTracing`, `enrichWithTraceContext`, and `resolveTraceUrl` from trace-helpers; export `OtelTraceContext` type; add `resolveTraceUrl(template, traceId)` for trace URL templates (supports `OTEL_TRACE_URL_TEMPLATE` env var); add `autotel/test-span-collector` entry point.
  - **autotel-playwright**: New package. Playwright fixture: one OTel span per test, injects W3C trace context into `page` and `requestWithTrace` for requests to your API; `step()` helper for child spans; optional `autotel-playwright/reporter` for runner-side spans.
  - **autotel-vitest**: New package. Vitest fixture: one OTel span per test so instrumented code under test appears as child spans; optional reporter for suite/test spans; re-exports autotel/testing utilities.

### Patch Changes

- Updated dependencies [6b67787]
  - autotel@2.20.0
