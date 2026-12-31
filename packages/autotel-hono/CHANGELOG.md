# autotel-hono

## 0.7.7

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0
  - autotel-adapters@3.2.7

## 0.7.6

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0
  - autotel-adapters@3.2.6

## 0.7.5

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0
  - autotel-adapters@3.2.5

## 0.7.4

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0
  - autotel-adapters@3.2.4

## 0.7.3

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0
  - autotel-adapters@3.2.3

## 0.7.2

### Patch Changes

- Updated dependencies [681412f]
  - autotel@9.11.1
  - autotel-adapters@3.2.2

## 0.7.1

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0
  - autotel-adapters@3.2.1

## 0.7.0

### Minor Changes

- bad7bcd: Hono 5 support, with Hono 4.13.13 and later still supported. Both Hono integrations name each request by the endpoint that answered it. When an auth check or other middleware answers first, the route names the endpoint behind it, so you can group refused requests by endpoint. Nested `.route()` mounts and `@hono/zod-openapi` routes report their full template. `autotel-adapters/hono` exports the shared rule as `trackHonoRoute` and `honoEndpointRoute`.

  `autotel-hono` adds a `getUrlFull` option that keeps query tokens out of `url.full`, omits `http.response.status_code` when an error escapes the middleware, and ships a README.

  `autotel-subscribers`: the README explains when a message needs a transactional outbox.

### Patch Changes

- Updated dependencies [bad7bcd]
  - autotel-adapters@3.2.0

## 0.6.28

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1
  - autotel-adapters@3.1.23

## 0.6.27

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.
- Updated dependencies [7fce0e6]
  - autotel-adapters@3.1.22

## 0.6.26

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0
  - autotel-adapters@3.1.21

## 0.6.25

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0
  - autotel-adapters@3.1.20

## 0.6.24

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2
  - autotel-adapters@3.1.19

## 0.6.23

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1
  - autotel-adapters@3.1.18

## 0.6.22

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0
  - autotel-adapters@3.1.17

## 0.6.21

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1
  - autotel-adapters@3.1.16

## 0.6.20

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0
  - autotel-adapters@3.1.15

## 0.6.19

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0
  - autotel-adapters@3.1.14

## 0.6.18

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2
  - autotel-adapters@3.1.13

## 0.6.17

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1
  - autotel-adapters@3.1.12

## 0.6.16

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0
  - autotel-adapters@3.1.11

## 0.6.15

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0
  - autotel-adapters@3.1.10

## 0.6.14

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0
  - autotel-adapters@3.1.9

## 0.6.13

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0
  - autotel-adapters@3.1.8

## 0.6.12

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0
  - autotel-adapters@3.1.7

## 0.6.11

### Patch Changes

- autotel-adapters@3.1.6

## 0.6.10

### Patch Changes

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0
  - autotel-adapters@3.1.5

## 0.6.9

### Patch Changes

- Updated dependencies [c4cfb30]
  - autotel-adapters@3.1.4

## 0.6.8

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1
  - autotel-adapters@3.1.3

## 0.6.7

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0
  - autotel-adapters@3.1.2

## 0.6.6

### Patch Changes

- Updated dependencies [d753d18]
  - autotel@8.7.0
  - autotel-adapters@3.1.1

## 0.6.5

### Patch Changes

- Updated dependencies [a42d45f]
  - autotel@8.6.2
  - autotel-adapters@3.1.0

## 0.6.4

### Patch Changes

- Updated dependencies [e27fe95]
  - autotel@8.6.1
  - autotel-adapters@3.0.2

## 0.6.3

### Patch Changes

- Updated dependencies [d62deb1]
  - autotel@8.6.0
  - autotel-adapters@3.0.1

## 0.6.2

### Patch Changes

- Updated dependencies [3e5fb70]
  - autotel@8.5.0
  - autotel-adapters@3.0.0

## 0.6.1

### Patch Changes

- Updated dependencies [615995a]
  - autotel@8.4.1
  - autotel-adapters@2.1.1

## 0.6.0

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

- Updated dependencies [4157f58]
  - autotel@8.4.0
  - autotel-adapters@2.1.0

## 0.5.5

### Patch Changes

- Updated dependencies [dfea242]
  - autotel@8.3.0
  - autotel-adapters@2.0.30

## 0.5.4

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2
  - autotel-adapters@2.0.29

## 0.5.3

### Patch Changes

- Updated dependencies [c45d662]
  - autotel@8.2.1
  - autotel-adapters@2.0.28

## 0.5.2

### Patch Changes

- Updated dependencies [77093ad]
  - autotel@8.2.0
  - autotel-adapters@2.0.27

## 0.5.1

### Patch Changes

- Updated dependencies [86124a8]
- Updated dependencies [47f8bd7]
  - autotel@8.1.0
  - autotel-adapters@2.0.26

## 0.5.0

### Minor Changes

- e01b63f: Streamed responses record their full length, and MCP clients that keep their SDK client private can join the caller's trace.

  **`autotel-hono`** ends the request span, `http.server.request.duration` and the active-request count when the body has been sent, matching `@opentelemetry/instrumentation-http`. A 60-second `streamSSE` agent run now records as 60 seconds. An error part-way through the stream lands on the span; a client disconnect ends it without one. Responses with no body and HEAD requests end at once. In tests that call `app.request()`, read the body (`await res.text()`) before asserting on the span.

  **`autotel-web`** ends a `text/event-stream` or `application/x-ndjson` fetch span when the body finishes, errors (as `error.type`) or gets cancelled. Other responses end at the headers. The returned `Response` and its clones keep the network response's `url`, `redirected` and `type`.

  **`autotel-mcp-instrumentation`** adds `instrumentMcpTransport(transport)`. It puts the active `traceparent` into `params._meta` on every request, for clients such as `@ai-sdk/mcp` and `@tanstack/ai-mcp`. `_meta` keys you set take precedence.

## 0.4.67

### Patch Changes

- Updated dependencies [db02467]
  - autotel@8.0.0
  - autotel-adapters@2.0.25

## 0.4.66

### Patch Changes

- Updated dependencies [0472a97]
  - autotel@7.10.1
  - autotel-adapters@2.0.24

## 0.4.65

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
  - autotel-adapters@2.0.23

## 0.4.64

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0
  - autotel-adapters@2.0.22

## 0.4.63

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0
  - autotel-adapters@2.0.21

## 0.4.62

### Patch Changes

- Updated dependencies [a72aaef]
  - autotel@7.7.1
  - autotel-adapters@2.0.20

## 0.4.61

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0
  - autotel-adapters@2.0.19

## 0.4.60

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2
  - autotel-adapters@2.0.18

## 0.4.59

### Patch Changes

- Updated dependencies [cb05004]
  - autotel@7.6.1
  - autotel-adapters@2.0.17

## 0.4.58

### Patch Changes

- Updated dependencies [10c3f93]
  - autotel@7.6.0
  - autotel-adapters@2.0.16

## 0.4.57

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0
  - autotel-adapters@2.0.15

## 0.4.56

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0
  - autotel-adapters@2.0.14

## 0.4.55

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0
  - autotel-adapters@2.0.13

## 0.4.54

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0
  - autotel-adapters@2.0.12

## 0.4.53

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0
  - autotel-adapters@2.0.11

## 0.4.52

### Patch Changes

- Updated dependencies [4c859aa]
  - autotel@7.0.1
  - autotel-adapters@2.0.10

## 0.4.51

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0
  - autotel-adapters@2.0.9

## 0.4.50

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0
  - autotel-adapters@2.0.8

## 0.4.49

### Patch Changes

- Updated dependencies [b37813b]
  - autotel@6.4.1
  - autotel-adapters@2.0.7

## 0.4.48

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0
  - autotel-adapters@2.0.6

## 0.4.47

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0
  - autotel-adapters@2.0.5

## 0.4.46

### Patch Changes

- Updated dependencies [7bad202]
  - autotel@6.2.1
  - autotel-adapters@2.0.4

## 0.4.45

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
  - autotel-adapters@2.0.3

## 0.4.44

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0
  - autotel-adapters@2.0.2

## 0.4.43

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0
  - autotel-adapters@2.0.1

## 0.4.42

### Patch Changes

- Updated dependencies [9030f83]
  - autotel@5.0.0
  - autotel-adapters@2.0.0

## 0.4.41

### Patch Changes

- Updated dependencies [100cfad]
  - autotel-adapters@1.0.0

## 0.4.40

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0
  - autotel-adapters@0.3.19

## 0.4.39

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5
  - autotel-adapters@0.3.18

## 0.4.38

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

- Updated dependencies [4b7ad78]
  - autotel@4.2.4
  - autotel-adapters@0.3.17

## 0.4.37

### Patch Changes

- Updated dependencies [830b6a4]
  - autotel@4.2.3
  - autotel-adapters@0.3.16

## 0.4.36

### Patch Changes

- Updated dependencies [0b1e332]
  - autotel@4.2.2
  - autotel-adapters@0.3.15

## 0.4.35

### Patch Changes

- Updated dependencies [38ae023]
  - autotel@4.2.1
  - autotel-adapters@0.3.14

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
  - autotel-adapters@0.3.13

## 0.4.33

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0
  - autotel-adapters@0.3.12

## 0.4.32

### Patch Changes

- Updated dependencies [b77f040]
  - autotel-adapters@0.3.11

## 0.4.31

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0
  - autotel-adapters@0.3.10

## 0.4.30

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0
  - autotel-adapters@0.3.9

## 0.4.29

### Patch Changes

- 0e944ed: Add missing license metadata to package manifests.
- Updated dependencies [0e944ed]
- Updated dependencies [47a69ac]
  - autotel-adapters@0.3.8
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
  - autotel-adapters@0.3.7

## 0.4.25

### Patch Changes

- Updated dependencies [bb9a1b7]
  - autotel@3.4.2
  - autotel-adapters@0.3.4

## 0.4.24

### Patch Changes

- Updated dependencies [ea2cb4a]
  - autotel@3.4.1
  - autotel-adapters@0.3.3

## 0.4.23

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0
  - autotel-adapters@0.3.2

## 0.4.22

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel-adapters@0.3.1
  - autotel@3.3.1

## 0.4.21

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0
  - autotel-adapters@0.3.0

## 0.4.20

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0
  - autotel-adapters@0.2.20

## 0.4.19

### Patch Changes

- Updated dependencies [3966db0]
  - autotel@3.1.1
  - autotel-adapters@0.2.19

## 0.4.18

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0
  - autotel-adapters@0.2.18

## 0.4.17

### Patch Changes

- Updated dependencies [ee60622]
  - autotel@3.0.7
  - autotel-adapters@0.2.17

## 0.4.16

### Patch Changes

- Updated dependencies [8d5d84d]
  - autotel@3.0.6
  - autotel-adapters@0.2.16

## 0.4.15

### Patch Changes

- 1a8bedd: Updated dependencies
- Updated dependencies [1a8bedd]
  - autotel-adapters@0.2.15
  - autotel@3.0.5

## 0.4.14

### Patch Changes

- Updated dependencies [3a21282]
  - autotel@3.0.4
  - autotel-adapters@0.2.14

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
  - autotel-adapters@0.2.13
  - autotel@3.0.3

## 0.4.12

### Patch Changes

- Updated dependencies [5999cb9]
  - autotel-adapters@0.2.12
  - autotel@3.0.2

## 0.4.11

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel-adapters@0.2.11
  - autotel@3.0.1

## 0.4.10

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0
  - autotel-adapters@0.2.10

## 0.4.9

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel-adapters@0.2.9
  - autotel@2.26.3

## 0.4.8

### Patch Changes

- Updated dependencies [abe7674]
  - autotel@2.26.2
  - autotel-adapters@0.2.8

## 0.4.7

### Patch Changes

- Updated dependencies [dc471ef]
  - autotel@2.26.1
  - autotel-adapters@0.2.7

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
  - autotel-adapters@0.2.6

## 0.4.5

### Patch Changes

- Updated dependencies [f4ac1c3]
  - autotel@2.25.5
  - autotel-adapters@0.2.5

## 0.4.4

### Patch Changes

- Updated dependencies [32e088f]
  - autotel@2.25.4
  - autotel-adapters@0.2.4

## 0.4.3

### Patch Changes

- Updated dependencies [3a5b723]
  - autotel@2.25.3
  - autotel-adapters@0.2.3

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
  - autotel-adapters@0.2.2
  - autotel@2.25.2

## 0.4.1

### Patch Changes

- c6010e1: Improve package compatibility and tooling consistency across the monorepo.
  - Add CommonJS build output/exports where missing (including `autotel` entrypoints and backend/MCP package builds) to improve `require()` interoperability.
  - Roll forward shared dependency versions across affected packages/apps to keep examples and libraries aligned on the same toolchain.

- Updated dependencies [c6010e1]
  - autotel-adapters@0.2.1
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
  - autotel-adapters@0.2.0
  - autotel@2.25.0

## 0.3.4

### Patch Changes

- Updated dependencies [3438fe4]
  - autotel@2.24.1
  - autotel-adapters@0.1.4

## 0.3.3

### Patch Changes

- Updated dependencies [88b4eab]
- Updated dependencies [88b4eab]
  - autotel@2.24.0
  - autotel-adapters@0.1.3

## 0.3.2

### Patch Changes

- 65b2fc9: - Bug fixes and dependency updates across packages.
  - example-vitest: API tests use a random port (when `API_BASE_URL`/`PORT` unset) to avoid EADDRINUSE on port 3000.
- Updated dependencies [65b2fc9]
  - autotel-adapters@0.1.2
  - autotel@2.23.1

## 0.3.1

### Patch Changes

- Updated dependencies [eb28f60]
- Updated dependencies [f772504]
  - autotel@2.23.0
  - autotel-adapters@0.1.1

## 0.3.0

### Minor Changes

- 1155c72: - **autotel-backends**: Add Grafana backend; export and type updates.
  - **autotel, autotel-\***: Dependency bumps, docs/comment updates, and version alignment across the monorepo.

### Patch Changes

- Updated dependencies [1155c72]
  - autotel@2.22.0

## 0.2.0

### Minor Changes

- c710c71: Add option to hide free/busy times (or selected attributes) in console export and related exporters.

### Patch Changes

- Updated dependencies [c710c71]
  - autotel@2.21.0

## 0.1.2

### Patch Changes

- Updated dependencies [6b67787]
  - autotel@2.20.0

## 0.1.1

### Patch Changes

- Updated dependencies [d1bd8cd]
  - autotel@2.19.0
