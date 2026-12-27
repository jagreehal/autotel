# Autotel: Guide for AI Coding Agents

This file is the **single source of truth** for AI coding assistants (Cursor, Claude Code, etc.) working in the Autotel repo or in codebases that use Autotel. Use it to suggest correct instrumentation, avoid anti-patterns, and keep changes consistent with project rules.

## Keeping This File Updated

Update this file when:

- **Recurring mistake**: The same error appears twice (wrong import path, wrong API, incorrect assumption) → add a note under the relevant section or a callout.
- **Maintainer guidance**: You're told to always/never do something or to follow a structural rule → capture it here so future sessions follow it.
- **New pattern**: A new convention is agreed on (naming, architecture, where to put new code) → document it under the right section.
- **Full refresh**: After a broad update (e.g. "align all examples with X"), add a short note on what was done and what invariant to maintain.

When updating, be specific and actionable. Prefer short, targeted notes.

## Philosophy

- **Write once, observe everywhere**: One instrumentation surface; many backends via OTLP.
- **Functional API**: Wrap handlers and functions with `trace()`, `span()`, `instrument()`; avoid manual span lifecycle where possible.
- **Structured errors**: Errors should carry `message`, `why`, `fix`, `link`, `status`, `code`, `cause`, `internal` (backend-only) so agents and users can diagnose and act.
- **Request context**: Use `getRequestLogger()` when you need one coherent snapshot per request (attributes + correlated log-based events).
- **Rich attribute values**: `ctx.setAttribute()` / `setAttributes()` take objects, `Map`s, `Set`s and `Date`s and flatten them to dot-notation keys, as the request logger and structured errors do. Never hand-flatten before the call.
- **`ctx` off-span**: The ambient `ctx` no-ops when no span is active (uninstrumented test run, `node server.js` with nothing preloaded), so instrumentation can never be what throws. `ctx.traceId` still reads `undefined` — guard on that, not on the methods.
- **Request-wide attributes**: `requestCtx` is `ctx` aimed at the request span, for context that describes the whole request (user, tenant, plan) set from a shared middleware; spans the request starts afterwards inherit them (in-process, never baggage; a span's own key wins). `ctx` stays pointed at the span the code is in. Outside a request (a batch job, a queue consumer) `requestCtx` aims at the local root `trace()` started, then the active span. It never writes across traces: after `withNewContext()` it tags the new trace's root.
- **Express middleware**: `@opentelemetry/instrumentation-express` runs each layer under a span of its own, so an attribute set from a middleware would land on a `middleware - …` span that ends at `next()`. autotel defaults express to `ignoreLayersType: ['middleware']`, a hand-built `ExpressInstrumentation` included, which puts them on the request span; `request_handler` spans stay, because a route handler's exception is recorded only there (use `requestCtx` for request-wide attributes set inside a handler); `express: { ignoreLayersType: [] }` restores layer spans (options beyond `enabled` reach the instrumentation constructor). Never suggest `applyCustomAttributesOnSpan` for this.
- **Event model**: For new instrumentation, emit events through the Logs API model (correlated logs). Do not add new direct dependencies on `Span.addEvent` / `Span.recordException` in app-facing guidance.
- **GenAI/LLM**: All GenAI instrumentation lives in `autotel-genai` (not core `autotel`). Trace calls with `traceGenAI()` from `autotel-genai/trace` (names the span `"{operation} {model}"`, e.g. `chat gpt-4o`), record token usage with `recordGenAiUsage()`, costs via `autotel-genai/cost`, and emit events via `autotel-genai/events`. Always use the canonical `gen_ai.*` attribute namespace (e.g. `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.provider.name`, `gen_ai.usage.cost.usd`).
- **Agent audits**: For agentic workflows, prefer `autotel-genai/agent` for identity-bound audit metadata, delegated scope checks, session lifecycle, tool-call hashing, and bounded `decision.summary` evidence. Do not log raw reasoning traces or raw tool payloads.

### Browser Direction

- **Canonical names only.** Every browser signal has a specification name: clicks are `app.widget.click` (+ `app.widget.*` / `app.screen.*`), web vitals are `browser.web_vital` (one event per metric), long tasks are `app.jank`, sessions carry `session.id` / `session.previous_id` and emit `session.start` / `session.end`, browser context is `browser.language` / `.platform` / `.mobile` / `.brands`. `packages/autotel-web/src/semconv.ts` is the source of truth and is pinned by a test. Never suggest a homegrown name — a dashboard built on the conventions finds an empty panel and reads it as "this never happened".
- **Feature flags** use the canonical `feature_flag.*` convention plus one `feature_flag.evaluation` event per flag (`init()` registers the OpenFeature hook when `@openfeature/server-sdk` is installed; `recordFeatureFlag` from `autotel/feature-flags` for other SDKs). Never `feature_flag.<key>`: keyed by flag name it cannot be grouped across flags. Record where the code _branches_, not where the flag is fetched.
- **Frustration signals** (`captureFrustration`) are the one browser signal a tracer cannot produce for itself — a click that does nothing runs no code. Do not loosen the dead-click thresholds; one that fires on working buttons teaches people to ignore the signal.
- **Sampling is session-consistent**, hashed on `session.id`. Never replace it with per-span `Math.random()`: that keeps a tenth of every session and leaves none reconstructable.
- **Delivery is already reliable** — retries with jittered backoff, offline queue, 1000-span cap, `sendBeacon` on unload only, and a blocked-request breaker for responseless failures (ad blocker / CORS). Do not add a second delivery path.
- **Engagement** reports scroll depth _and_ content depth. Suggest both: on a page shorter than the viewport nothing scrolls, so scroll depth alone reads a fully-read page as a bounce.

### Cloudflare Direction

- For `autotel-cloudflare`, prefer one DX across Workers, Queues, Scheduled, Email, Durable Objects, alarms, and Workflows.
- Keep Cloudflare's trace call shapes aligned with core: every `trace(...)` form returns a wrapper (`trace(fn)`, `trace(name, fn)`, `trace(name)(fn)`), and `trace.run(name, ctx => result)` runs one named operation immediately. For reusable named Cloudflare business logic, use `withTracing({ name })((ctx) => fn)`; the package's `instrument(handler, config)` name is reserved for Worker handler instrumentation.
- Prefer span attributes plus one execution-scoped snapshot over scattered `logger.info(...)` calls in Cloudflare examples.
- If Cloudflare needs request-logger-style DX, implement it in `autotel-edge` first using edge-safe context primitives. Do not copy the Node `AsyncLocalStorage` implementation from core `autotel`.
- **Native tracing**: `trace()`/`span()`/`enterSpan()` auto-nest in Cloudflare's native trace waterfall when `observability.traces` is enabled (autotel detects `ctx.tracing`); it defers binding instrumentation + export to the platform and falls back to autotel's OTLP pipeline otherwise. The runtime-agnostic seam is in `autotel-edge` (`src/core/native-bridge.ts`); the CF adapter is in `autotel-cloudflare` (`src/native/native-tracing.ts`). Config: `nativeTracing: 'auto'|'on'|'off'`. Code outside wrappers uses the default tracer from `cloudflare:workers`; the handler body writes to the invocation's root span. `@opentelemetry/api` spans from libraries route through `WorkerTracer` to `tracing.startSpan()`/`startActiveSpan()`. Native `ctx.traceId`/`spanId` come from `span.spanContext()`; never build a `traceparent` from its `traceFlags`. `log.error()` reaches Workers Issues through the native span's exception, or `console.error` when the span cannot record one natively. autotel-mcp's `cloudflare` backend reads what Cloudflare stored. `autotel-cloudflare/tail` observes Workers with no SDK. Don't add CF imports to autotel-edge. See `docs/CLOUDFLARE-NATIVE-TRACING.md`.
- **Issues**: failures (thrown and handled exceptions, 5xx, error logs, `autotel.LogFlood`, `autotel.RunawayAlarm`) group by one fingerprint defined in `autotel-devtools/issues`. The devtools Errors tab, its issue store and autotel-mcp's `list_issues` all use it; never add a second fingerprint. `console.error` inside a span records a handled exception.

---

## Quick Reference

| Command                    | Description                                          |
| -------------------------- | ---------------------------------------------------- |
| `pnpm build`               | Build all packages                                   |
| `pnpm test`                | Run all tests                                        |
| `pnpm lint`                | Lint all packages                                    |
| `pnpm format`              | Format with Prettier                                 |
| `pnpm quality`             | Build + lint + format + typecheck + test             |
| `pnpm check-semconv-drift` | Check telemetry name tables against upstream semconv |

**Workspace peers:** Follow [Workspace peer versions](docs/DEVELOPMENT.md#workspace-peer-versions) when changing package peer ranges or Changesets release settings.

**Agent Skills:** Skills live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `extending/` (build-your-own on the public extension points). They follow the open [Agent Skills specification](https://agentskills.io/specification). The [skills CLI](https://github.com/vercel-labs/skills) discovers `skills/<category>/<name>/SKILL.md` at the repo root, so consumers add them by name (`npx skills add jagreehal/autotel --skill autotel-tanstack`). Skills no longer ship inside the npm package tarballs; the repo-root layout is the single source of truth.

---

## Package Structure

```
autotel/
├── packages/
│   ├── autotel/              # Core: trace, span, init, events, request logger, structured error
│   ├── autotel-edge/         # Edge runtimes (fetch, AsyncLocalStorage, execution logger)
│   ├── autotel-cloudflare/   # Cloudflare Workers
│   ├── autotel-tanstack/      # TanStack Start
│   ├── autotel-hono/         # Hono middleware
│   ├── autotel-mcp-instrumentation/          # MCP instrumentation
│   ├── autotel-genai/         # GenAI/LLM: traceGenAI, cost, metrics, events, ai-sdk, mastra, agent governance (autotel-genai/agent)
│   ├── autotel-langfuse/      # Langfuse: langfuseCompatibility() enricher, langfuseScores(), langfuseMedia()
│   ├── autotel-bedrock/       # Amazon Bedrock: bedrockCompatibility() enricher, bedrockProviderAttributes (stop reason, guardrails)
│   ├── autotel-posthog/       # PostHog join: joinPostHog() browser session/replay, PostHogSubscriber for server track()
│   ├── autotel-datadog/       # Datadog RUM join: joinDatadog() trace on RUM errors, RUM session/replay on spans
│   ├── autotel-subscribers/   # Event subscribers (Mixpanel, Amplitude, Segment, Slack, Loki, file, webhooks)
│   ├── autotel-web/           # Browser SDK: traceparent + baggage, canonical browser signals, frustration/breadcrumbs/engagement, autotel-web/join building blocks
│   ├── autotel-webmcp/        # Browser WebMCP tool registration/execution tracing
│   ├── autotel-builtin-ai/   # Chrome built-in AI (Prompt/Summarizer/Writer/...) session tracing
│   ├── autotel-effect/        # Effect v4 bridge: layer() provides Effect's Tracer; Effect spans join the surrounding trace
│   ├── autotel-vitest/        # Vitest fixture: one span per test, and matchers for flows across services
│   └── ...
├── docs/
│   ├── DEVELOPMENT.md
│   ├── ARCHITECTURE.md
│   ├── CONFIGURATION.md
│   └── AGENT-GUIDE.md        # Detailed review checklist, before/after examples
└── apps/                     # Example apps
```

Package-specific details: see each package’s `CLAUDE.md` (e.g. `packages/autotel/CLAUDE.md`).

---

## Core API (for suggesting user code)

When the user wants observability, suggest these entry points. All from `autotel` unless noted.

| Need                                       | API / entry point                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trace work                                 | `trace(fn)` / `trace(name, fn)` / `trace(name)(fn)` all wrap a reusable function; `trace.run(name, ctx => result)` runs one named operation immediately; read the span inside any traced body from the ambient `ctx` import; `instrument({ key, fn })` is the options form of the wrapper; `span(name, fn)` is the lower-level callback form                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Request-scoped attributes                  | `getRequestLogger(ctx?)` → `.set()`, `.setLevel()`, `.info()` / `.warn()` / `.error()`, `.emitNow()`, `.fork()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Structured throw                           | `createStructuredError({ message, why?, fix?, link?, status?, code?, cause? })`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Parse API errors (client)                  | `parseError(err)` → `{ message, status, why?, fix?, link?, raw }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Lock init (framework)                      | `lockLogger()`, `isLoggerLocked()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| OpenTelemetry event during a span          | `ctx.event(name, attributes)`: a log record named by `eventName`, correlated to the span, exported by default once there is an endpoint (`logs: false` turns events off too). The same call as autotel-web's `s.event`. Prefer it over `Span.addEvent`, and over `track`, which sends to product-analytics subscribers                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Product/analytics events                   | `track(name, attributes)` or `Event` from `autotel/event`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Persisted state change                     | `transition({ entity, field, from, to, via?, id?, history? })` after the write succeeded and only when a document changed: counts `autotel.state.transitions` whatever the sampling decision; the id never reaches the metric                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Observable input validation                | `defineValidator(name, schema, { boundary, onMismatch })` from `autotel/validate`: records Zod/`safeParse` mismatches as `validation.*` spans + `autotel.validation.mismatches` counter. `reject` (default) records then throws a 400; `observe` records then returns raw input. PII-safe (paths/codes only). Security escalation is explicit opt-in via `onValidationMismatch()`. Not the same as `autotel-schema` (telemetry-surface contract)                                                                                                                                                                                                                                                                                                                  |
| Init (once at startup)                     | `init({ service, ... })` from `autotel` or `autotel/instrumentation`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| PII redaction                              | `init({ attributeRedactor: 'default' \| 'strict' \| 'pci-dss' \| { keyPatterns, valuePatterns } })`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Testing                                    | `createTraceCollector()` or `createMemoryExporter()` from `autotel/testing`; `InMemorySpanExporter` from `autotel/exporters`. `createMemoryExporter()` collects finished spans as plain objects (`name`, `traceId`, `parentSpanId`, `durationMs`, `attributes`, `status`, `links`) with `findSpan(name)` / `findSpans(name)` / `reset()`: reach for it instead of hand-writing a `SpanExporter` against the OpenTelemetry SDK types.                                                                                                                                                                                                                                                                                                                              |
| Service level objectives                   | `createSloTracker()` and `evaluateBurnRateAlert()` from `autotel/slo`: rolling good/bad SLI calculation, error-budget consumption, baseline/lookahead forecasts, and dual-window burn-rate decisions. Keep SLO names and metric attributes low-cardinality.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Cohort analysis (debug loop)               | `compareCohorts({ outlier, baseline })` from `autotel/analysis`: ranks the field/value pairs separating a group you are investigating from a normal population. Accepts wide events, `TestSpan.attributes`, or backend rows. Skips fields whose values never repeat, so bucket numeric fields at instrumentation time. Output is a hypothesis; confirm it against individual traces.                                                                                                                                                                                                                                                                                                                                                                              |
| Name an experiment                         | `experiment({ name, variant, expect? })` from `autotel`: stamps `experiment.name` / `experiment.variant` / `experiment.expectation` on the active span and writes the first two to baggage, so child spans started afterwards and the services the request goes on to reach carry the same answer (needs `init({ baggage: { keys: ['experiment.name', 'experiment.variant'] } })` for the bare keys; `baggage: true` prefixes them). The two cohorts you want to compare are then selectable from telemetry rather than reconstructed by hand. Ambient: call it at any depth inside a traced body. No-ops when nothing is being traced.                                                                                                                           |
| Bucket a numeric attribute                 | `bucket(value, boundaries)` from `autotel/analysis`: turns a raw duration or byte count into a low-cardinality label (`100-500`). `compareCohorts` skips fields whose values never repeat, so bucket at instrumentation time or the field can never describe a cohort. Non-finite values and an empty boundary list both give `'unknown'` rather than a bucket that never happened.                                                                                                                                                                                                                                                                                                                                                                               |
| Keep a trace whatever the sampler says     | `forceKeep()` from `autotel`: sets the tail-keep attributes **and** marks the span, because the tracing wrapper writes the sampler's verdict after the body runs and would otherwise overwrite the override. `forceKeepAuditEvent()` in `autotel-audit` delegates to it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Full fidelity for one request, no deploy   | Baggage key `autotel.debug` (`AUTOTEL_DEBUG_BAGGAGE_KEY` from `autotel`). A request carrying it keeps its trace whatever the sampler decides, and because baggage propagates, it follows that request across every service. Set it at a gateway, a proxy, a feature flag or a `curl`. This is the alternative to shipping a log line to recover detail you already threw away.                                                                                                                                                                                                                                                                                                                                                                                    |
| Security observability hooks (OWASP A09)   | Observability at security decision points: `securityEvent()` / `withSecurity()` / `hashIdentifier()` from `autotel-audit`; zero-code signals via `createSecuritySignalProcessor()` in `init({ spanEnrichers })`; loaded package versions via `startRuntimeInventory()` for `autotel security exposure`. See `docs/SECURITY-OBSERVABILITY.md` and `integrations/security` in apps/docs.                                                                                                                                                                                                                                                                                                                                                                            |
| GenAI/LLM calls                            | `traceGenAI()` (alias `traceLLM`) from `autotel-genai/trace`; pair with `recordGenAiResponse()`, `recordGenAiUsage()`, `setGenAiContent()`. Cost via `recordLLMCost`/`estimateLLMCost` with the caller's prices from `registerModelPricing` (`autotel-genai/cost`); events via `recordInferenceDetails()`/`recordEvaluationResult()` from `autotel-genai/events`; metrics via `genAiMetricViews` from `autotel-genai/metrics`. Conversation signals (frustration, follow-up, resolved, …) via `runConversationSignals()` / `CONVERSATION_SIGNAL_QUESTIONS` on a decision model such as TypeSafe Jev (`wrapDecisionModel`). AI SDK `experimental_decide` calls are traced by `autotelTelemetry()` / `subscribeAiTelemetry()`. Canonical `gen_ai.*` attributes only |
| Agent identity + auditability              | `withAgentAction()`, `withAgentSession()`, `withScopedTool()`, `recordPolicyDecision()`, `recordDecisionBasis()`, `createAgentIdentityRegistry()`, `createSignedEventEnvelope()` from `autotel-genai/agent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Agent security observability (Google SAIF) | `recordControllerId()`, `recordHumanApproval()`, `recordInputProvenance()`, `recordPlanStep()`, `recordPlanRiskAssessment()`, `runAgentPlanClassifier()`, `heuristicPlanRiskClassifier()` from `autotel-genai/agent`; MCP bridge via `createMcpSecurityEventBridge()` from `autotel-audit`; passive chain detection via `createSecuritySignalProcessor()`. See [`docs/AGENT-SECURITY-OBSERVABILITY.md`](docs/AGENT-SECURITY-OBSERVABILITY.md).                                                                                                                                                                                                                                                                                                                    |
| Model judgments on requests (experimental) | `defineSignal()` + `createSignals({ model, signals })` from `autotel-genai/signals` in `init({ spanEnrichers })`. Answers land as `signals.<name>.*`; `keep` can retain a request through tail sampling. You supply the AI SDK decision model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| PostHog session / replay join              | `joinPostHog(posthog)` from `autotel-posthog` in `initFull({ spanEnrichers })`. Stamps `session.id` / `user.id` on spans, `$trace_id` on PostHog events, and copies session id onto same-origin fetches as baggage. Server `track()`: `PostHogSubscriber` from `autotel-posthog/subscriber`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Join any frontend SDK                      | `enrichSpans({ name, session, onStart, onFailure })` and `currentSpanContext({ error })` from `autotel-web/join`. The first join created owns `session.id` (spans, baggage, logs, events); others record `<name>.session.id`. Pick one tool to own errors.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sentry browser SDK beside autotel-web      | `joinSentry(Sentry)` from `autotel-sentry/browser` in `spanEnrichers`; `endpoint: sentryOtlpConfig(dsn).browserEndpoint`. No `browserTracingIntegration`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Datadog RUM beside autotel-web             | `joinDatadog(datadogRum)` from `autotel-datadog`: pass it to `spanEnrichers` and its `.beforeSend` to `datadogRum.init`. Browser spans reach Datadog through `otlpRelay` from `autotel-backends/relay`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

- **Request logger** requires an active span (or explicit `TraceContext`). So wrap HTTP handlers with `trace()` (or framework middleware that creates a span), then call `getRequestLogger()` inside.
- **Structured errors**: Prefer `createStructuredError` over `new Error()` in API routes and services. On the client, use `parseError(caught)` to show message/why/fix in UI.
- **Span Event deprecation direction**: Existing span-event data remains supported, but new code should prefer log-based correlated events and keep span-timeline compatibility as an implementation detail.
- **Canonical log destinations**: `canonicalLogLines.logger` accepts one logger or an array. Add `otel: true` to fan the same line out through the OpenTelemetry Logs API as well (for example, stdout/Pino plus Grafana Loki over OTLP). Selecting the OTel destination auto-configures endpoint log export unless `logs: false` or `AUTOTEL_LOGS=off` explicitly disables it. Destination failures are isolated so one logger cannot prevent the remaining loggers or OTLP from receiving the line.
- **Reaching the span**: Prefer the ambient `ctx` import (`import { trace, ctx } from 'autotel'`) over threading a context parameter. It resolves to the active span at any depth, so a helper several frames inside a traced body sees the same span without being handed anything. `trace.run`'s `ctx` parameter is there for when an explicit binding reads better.
- **`trace` wraps, `trace.run` runs**: Every `trace(...)` form returns a wrapper and executes nothing, so a `trace()` call can never run user code at module load. `trace.run(nameOrOptions, operation)` is the only immediate form. Because the two are separate names, no call shape is ambiguous and nothing needs to inspect a callback's parameter name, so #166 cannot recur. Never reintroduce an overload where the same call shape can either wrap or run. `instrument({ key, fn })` is the options form of the wrapper and `withTracing({ name })((ctx) => fn)` the reusable context factory. Keep edge behavior identical.
- **Stable names in examples**: Runnable examples must not emit `unknown` span names. Use `trace('operation.name', fn)` for a reusable function, or `trace.run('operation.name', ctx => result)` for immediate work, when inference is not guaranteed. Examples reach the span through the ambient `ctx` import rather than a threaded parameter, so the code a reader copies is the shape this file recommends. `apps/book-chapters` and the `.claude/skills/autotel` snippets follow both rules; keep new examples on the same two forms.
- **Ambient span identity**: Inside a traced body, `getActiveTraceContext()`, `getActiveSpan()`, and anything else reading `context.active()` must resolve to **that function's own span**, including after baggage mutations and when the function is nested inside another traced function. Stored context owns retained baggage only; `getActiveContextWithBaggage()` overlays that baggage onto the current OTel context so a stored ancestor or ended child span can never replace the active span. `wrapWithTracingSync` also explicitly attaches its new span before invoking the body. Covered by `packages/autotel/src/ambient-span-identity.test.ts`.
- **Testing context binding**: `createTraceCollector()` substitutes mock spans backed by its own AsyncLocalStorage, so it records what the mock saw and cannot prove which span the OTel context was bound to. To test context propagation, use `init({ spanProcessor: new SimpleSpanProcessor({ exporter: new InMemorySpanExporter() }) })` and assert on exported spans. `configure({ tracer })` on its own is not enough: without `init()` nothing registers a context manager and `context.active()` never leaves ROOT. `init()` wires its pipeline once per process, so create the exporter once and `reset()` it between tests rather than re-initialising.

---

## Framework Quick Reference (for suggesting setup)

| Framework              | Where to look / what to suggest                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hono**               | `autotel-hono` + `autotel-adapters/hono` (`autotelMiddleware`, `useLogger`).                                                                                                                                                                                                                                                                                                                            |
| **Fastify**            | `autotel-adapters/fastify` (`withAutotel`, `useLogger`).                                                                                                                                                                                                                                                                                                                                                |
| **Express**            | `autotel-adapters/express` (`withAutotel`, `useLogger`).                                                                                                                                                                                                                                                                                                                                                |
| **NestJS**             | `autotel-adapters/nestjs` (`AutotelInterceptor`, `useLogger`).                                                                                                                                                                                                                                                                                                                                          |
| **SvelteKit**          | `autotel-adapters/sveltekit` (`autotelHandle`, `useLogger`).                                                                                                                                                                                                                                                                                                                                            |
| **Elysia**             | `autotel-adapters/elysia` (`withAutotelHandler`, `useLogger`).                                                                                                                                                                                                                                                                                                                                          |
| **Nuxt**               | `autotel-nuxt` module + `autotel-adapters/nitro`.                                                                                                                                                                                                                                                                                                                                                       |
| **TanStack Start**     | `autotel-tanstack`: middleware, env; see package CLAUDE and `apps/example-tanstack-start`.                                                                                                                                                                                                                                                                                                              |
| **Cloudflare Workers** | `autotel-cloudflare` + `autotel-adapters/cloudflare` (`withAutotelFetch`, `waitUntil`).                                                                                                                                                                                                                                                                                                                 |
| **Next.js**            | `autotel-adapters/next` (`withAutotel` for route handlers, streaming-aware emit; `withAutotelAction(name, fn)` for server actions).                                                                                                                                                                                                                                                                     |
| **Custom HTTP**        | `autotel-adapters/toolkit` (`defineFrameworkIntegration`); see `examples/community-framework-skeleton/`.                                                                                                                                                                                                                                                                                                |
| **Browser / SPA**      | `autotel-web`: `init()` injects `traceparent` on same-origin requests; name cross-origin APIs in `propagateTo` and have them allow the header. For per-tenant tracing, call `setBaggage({ 'tenant.id': id })` after login: it propagates as a W3C `baggage` header (same-origin/fail-closed) and the backend's `BaggageSpanProcessor` tags server spans. Do **not** hand-roll a fetch wrapper for this. |
| **Effect v4**          | `autotel-effect`: `layer({ serviceName })` once in the layer graph, and an `Effect.runPromise` inside an autotel span joins that trace (effect 4.0.5+). Instrument effects with `Effect.fn` / `Effect.withSpan`, never `trace()`.                                                                                                                                                                       |
| **Tests**              | `autotel-vitest` / `autotel-playwright`: one span per test, `traceparent` injected into requests to the API, and each test annotated with its trace so the report links back to it.                                                                                                                                                                                                                     |

Always suggest `init()` (or instrumentation) once at app entry; then spans + request logger or `trace()` in handlers.

---

## Invariants (do not break)

- **Request attribute inheritance**: Retain attribute scopes, never ancestor span objects. Flatten each `requestCtx` setter input once and reuse the result for the span and its descendants; getters and custom serializers must not run twice.
- **Synchronous init**: `init()` must stay synchronous. Use `node-require` helpers for optional/dynamic imports, never `await import()` for init-time loading.
- **Process lifecycle**: Importing `autotel` must not register process listeners. Opt in during `init()` with `processHandlers`; keep signal and fatal-error handling independently configurable and bounded. Applications with broader resource cleanup should own their process handlers and call `shutdown()` explicitly.
- **Tree-shaking**: Packages use explicit `exports` in `package.json`. Do not add barrel re-exports that pull in unused modules.
- **Functional API seam**: Keep `packages/autotel/src/functional.ts` as the public façade. Functional wrapper lifecycle logic and the shared option types belong in `functional-wrapper.ts`, behind `wrapPlainWithTracing()` and `wrapFactoryWithTracing()`. `functional.ts` imports from `functional-wrapper.ts` and never the reverse; re-export public types from the façade rather than importing back. Any new file on the path between a user's `trace()` call and `inferVariableNameFromCallStack()` must be added to `INTERNAL_FRAME_MODULES` in `variable-name-inference.ts`.
- **Test split**: Unit tests `*.test.ts`; integration tests `*.integration.test.ts` (separate config in core package).
- **Executable examples**: Changes to public APIs must keep `apps/book-chapters` type-checking and all chapter scripts runnable via its `run-all` command.
- **No secrets**: Never commit API keys, tokens, or secrets. Do not log sensitive data in examples or docs.
- **Vendor read APIs**: Implement read backends against the vendor's current documented endpoint and response envelope, and make fixtures mirror that contract. When a search API returns matching spans rather than complete traces, use it to discover trace IDs and hydrate each full trace before running trace-level analysis.
- **Canonical browser + flag names**: `autotel-web` and `autotel-posthog` emit only names the OpenTelemetry specification owns (`app.widget.click`, `browser.web_vital`, `app.jank`, `session.start`/`.end`, `feature_flag.*`). autotel extensions must extend a canonical name (`browser.web_vital.value`, `app.widget.click.outcome`) rather than open a new namespace, so spec and extension are distinguishable at a glance.
- **GenAI content never grows**: `setGenAiContent` redacts inline binary to a placeholder rather than base64-encoding it, and caps each attribute at 200KB while keeping the value **valid JSON** — long string leaves first, then trailing entries. Never slice serialised JSON at a byte offset; the cut lands mid-token and consumers drop the attribute entirely.
- **No hardcoded prices**: autotel ships no price tables; every price comes from the caller via `registerModelPricing` or a `pricing` option, dated with `asOf`. A model's `serverToolPer1K` holds only tools providers bill per call. A tool billed per session or by duration stays out and surfaces through `gen_ai.usage.cost.unpriced_tools`; a confident wrong number is harder to catch than a missing one.
- **Devtools transports and embedding**: `autotel-devtools` accepts OTLP/gRPC on `:4317` and OTLP/HTTP on `:4318`; both must feed the same ingestion method. `createDevtools()` stays embeddable without claiming the gRPC port; start the exported gRPC receiver when an embedder wants it.

---

## Start With the Map (before suggesting instrumentation)

Do not guess which handlers are dark. `autotel map` reads the source, finds every
entry point for the detected framework, and reports per-check verdicts with
evidence and a fix:

```bash
npx autotel-cli map --json --no-write            # whole project
npx autotel-cli map --json --no-write <route|file>  # one entry point
npx autotel-cli map --min-score 70               # CI gate (exit 1 below threshold)
npx autotel-cli map --baseline git:origin/main   # CI gate (exit 1 on regression)
npx autotel-cli map --check --baseline git:origin/main --require-trace-on-new  # full CI ratchet
```

Each entry in `map.routes[].checks` carries `status`, `message`, `evidence`
(`file`, `line`, `snippet`) and `fix`. Work from those. The checks map directly
onto the checklist below: `trace` → span exists, `context` → request logger with
attributes, `structured-errors` → `createStructuredError`, `error-handling` →
catch blocks that record, `audit` → a security event on money and auth paths,
and `page-error-handling` → data-loading pages have an error path.

`autotel.map.json` is committed, so the score is trackable over time. Waive a check that should not apply with an
`// autotel-map-disable <check> -- reason` comment in code rather than lowering
the threshold.

---

## Instrumentation Review Checklist (when reviewing or writing code)

Use this when adding or reviewing instrumentation in a codebase that uses Autotel.

### Traces and spans

- [ ] Handlers / entry points wrapped with `trace()` or equivalent span creation (e.g. framework middleware).
- [ ] Nested operations use `trace()` or `span()` where they represent a meaningful unit of work.
- [ ] Span names are meaningful (inferred from function/variable name, or explicit via `trace(name, fn)` / `instrument({ key })`).
- [ ] Important context is set via `ctx.setAttribute()` or request logger `.set()`.

### Request-scoped context

- [ ] When “one snapshot per request” is needed, use `getRequestLogger(ctx?)` and call `.set()`, `.info()`/`.warn()`/`.error()` as the request runs; call `.emitNow()` (or rely on middleware) at the end.
- [ ] Request logger is only used inside an active span (or with explicit `TraceContext`).

### Errors

- [ ] API and service errors use `createStructuredError({ message, why?, fix?, link?, status?, cause? })` instead of `new Error()` where useful for debugging and UX.
- [ ] Client-side: API errors are parsed with `parseError(err)` and message/why/fix/link shown in UI (toast, banner, etc.).
- [ ] When recording errors on a span, use `recordStructuredError()` or the request logger’s `.error()`.
- [ ] A handled error that still matters is logged with `console.error(err)` inside the span, so it lands on the issue list without failing the request.

### Events (product/analytics)

- [ ] Events in a span use `ctx.event(name, attributes)`; product-analytics events use `track(name, attributes)` or the Event API. Neither goes through raw console or ad-hoc HTTP.

### Anti-patterns

- [ ] No raw `console.log` for request/response or business context when request logger or span attributes are available.
- [ ] No `throw new Error('...')` when structured context (why, fix, link) would help.
- [ ] No `await import()` for init-time optional dependencies; use `node-require` helpers.
- [ ] No logging of secrets, tokens, or full PII; use redaction or omit.
- [ ] No `trace(name, fn)` around a function that returns an `Effect` — the span would end when the effect is built. Use `Effect.fn` / `Effect.withSpan`.
- [ ] `trace(name, fn)` returns a wrapper; it has to be called. `trace.run(name, fn)` is the form that runs now.

---

## Suggested Review Comments (for PRs or suggestions)

Use these when suggesting changes to user code:

**Missing instrumentation**

> Add a span for this handler with `trace()` (or the framework’s Autotel middleware), then use `getRequestLogger()` to attach request-scoped context and call `.emitNow()` at the end.

**Generic error**

> Use `createStructuredError({ message, status, why, fix, link, cause })` from `autotel` so the error is machine-parseable and the client can show message/why/fix via `parseError()`.

**Client not using structured error**

> On the client, use `parseError(err)` from `autotel` and show `error.message`, `error.why`, and `error.fix` in your toast/error UI.

**Scattered logging**

> Replace multiple logs with a single request-scoped snapshot: use `getRequestLogger()` and `.set()` throughout the request, then `.emitNow()` (or rely on middleware) so one coherent snapshot is emitted per request.

**Security-relevant path without telemetry**

> This is a security decision point (auth, access control, key/secret handling, payment, tenant boundary). Emit `securityEvent({ name, category, outcome, severity })` from `autotel-audit` so the signal survives tail sampling and feeds the `autotel.security.events` counter. Autotel records the event; this handler still enforces the decision. Use `hashIdentifier()` for emails/IPs. Never raw PII or secrets (the credential-key guard drops them, but don't rely on it).

**Wrong import or init**

> Use `init()` from `autotel` (or `autotel/instrumentation`) once at startup. Use `trace` / `span` / `instrument` and `getRequestLogger` from `autotel`. See `packages/autotel/package.json` exports for the exact subpaths.

---

## Where to Go Deeper

- **Before/after examples, when to use what, framework snippets**: `docs/AGENT-GUIDE.md`
- **Cloudflare package direction and DX target**: `docs/CLOUDFLARE-DX.md`
- **Code patterns and architecture**: `docs/ARCHITECTURE.md`
- **Config and env**: `docs/CONFIGURATION.md`
- **Development and testing**: `docs/DEVELOPMENT.md`
- **Per-package entry points and patterns**: `packages/<name>/CLAUDE.md`

---

## Summary: Making Autotel the Right Fit for AI Coding Agents

1. **Single source of truth**: This file (AGENTS.md): keep it updated when patterns or rules change.
2. **Clear API surface**: Suggest `trace` / `span` / `instrument`, `getRequestLogger`, `createStructuredError` / `parseError`, `ctx.event` for OpenTelemetry events, `track` / Event API for product analytics, and `init()`; point to package exports for subpaths.
3. **Structured errors**: Always prefer structured errors and `parseError()` on the client so agents and users get explainable, actionable errors.
4. **Review checklist**: Use the instrumentation checklist and anti-patterns above when reviewing or generating code.
5. **Consistent suggestions**: Use the suggested review comments so recommendations are consistent and copy-paste friendly.
6. **Discoverability**: Point to AGENT-GUIDE.md and package CLAUDE.md files so the agent knows where to find examples and touchpoints for new integrations.
