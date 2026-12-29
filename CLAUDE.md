# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## For AI Coding Agents

When suggesting or reviewing **instrumentation** (traces, request context, errors, events) in this repo or in codebases that use Autotel:

- **Read `AGENTS.md`**: single source of truth: core API, framework quick ref, invariants, review checklist, suggested review comments.
- **Use `docs/AGENT-GUIDE.md`**: before/after examples, when to use trace/span/request logger/structured error, framework setup snippets, touchpoints for new integrations.

Together these make Autotel easy for AI agents to recommend correctly and consistently.

## Overview

Autotel is a monorepo containing multiple packages that provide ergonomic OpenTelemetry instrumentation for Node.js and edge runtimes. The core philosophy is "Write once, observe everywhere" - instrument code a single time and stream observability data to any OTLP-compatible backend without vendor lock-in.

## Tech Stack

- **Monorepo**: pnpm workspaces + Turborepo
- **Language**: TypeScript 5.0+ (ESM-first, CJS fallback)
- **Build**: tsup (bundling), vitest (testing)
- **Lint / types**: oxlint (each package's `oxlint.json` extends `tools/oxlint/base.json`, plus `unicorn.json`; root `.oxlintrc.json` is the separate anti-slop set) and `tsc --noEmit` for type-check. TypeScript is 7 (the native compiler) everywhere except where a tool still needs the TS 6 JS API: `autotel-devtools` (svelte-check), `apps/example-nextjs` (next build), `apps/example-sveltekit` (@sveltejs/kit). Move those to 7 once their tools support it
- **Package Manager**: pnpm
- **Key Dependencies**: OpenTelemetry SDK 3, Node.js 24+, Edge runtimes (fetch, AsyncLocalStorage)

## Quick Commands

```bash
pnpm build              # Build all packages
pnpm test               # Run all tests
pnpm lint               # Lint all packages
pnpm format             # Format with Prettier
pnpm quality            # Full quality check (build + lint + format + type-check + test)
pnpm check-semconv-drift # Check telemetry name tables against upstream semconv
pnpm changeset          # Create a changeset
```

## Package Structure

- `packages/autotel` - Node.js core package (see `packages/autotel/CLAUDE.md`)
- `packages/autotel-edge` - Edge runtime foundation (see `packages/autotel-edge/CLAUDE.md`)
- `packages/autotel-cloudflare` - Cloudflare Workers (see `packages/autotel-cloudflare/CLAUDE.md`)
- `packages/autotel-mcp-instrumentation` - MCP instrumentation (see `packages/autotel-mcp-instrumentation/CLAUDE.md`)
- `packages/autotel-tanstack` - TanStack Start (see `packages/autotel-tanstack/CLAUDE.md`)
- `packages/autotel-kafka` - KafkaJS observability: processing and producer spans with trace context from headers, `eachBatch` spans, batch lineage, correlation IDs, consumer metrics and consumer group events. `autotel-plugins/kafka` re-exports it, deprecated (see `packages/autotel-kafka/README.md`)
- `packages/autotel-subscribers` - Event subscribers and the `EventSubscriber` base (Mixpanel, Amplitude, Segment, Slack, Loki, file, webhooks). PostHog lives in `autotel-posthog` (see `packages/autotel-subscribers/CLAUDE.md`)
- `packages/autotel-genai` - GenAI/LLM instrumentation: canonical `gen_ai.*` semconv, cost, metrics, events, agents (see `packages/autotel-genai/CLAUDE.md`)
- `packages/autotel-langfuse` - Langfuse compatibility: `langfuseCompatibility()` span enricher, `langfuseScores()`, `langfuseMedia()`. Depends on no Langfuse package: Langfuse ingests plain OTLP, so this only fills the gaps OTel conventions do not cover (see `packages/autotel-langfuse/CLAUDE.md`)
- `packages/autotel-bedrock` - Amazon Bedrock facts for `gen_ai.*` spans: `bedrockCompatibility()` enricher (foundation-model id from inference profiles and ARNs, `cloud.region`), `bedrockProviderAttributes` for `autotelTelemetry({ providerAttributes })` (Bedrock's own stop reason, guardrail id and outcome). `autotel-genai` emits the canonical span; this package adds what no convention covers (see `packages/autotel-bedrock/README.md`)
- `packages/autotel-db` - Database query insight vocabulary: `hashStatement()` for `db.statement.hash`, the `QueryPlan` type and `planAttributes()` for `db.plan.*` (incl. `db.plan.full_scan`, `db.plan.index_suggestion`). Zero deps, browser-safe, so readers (devtools, MCP) share the producers' names. Each database's adapter lives in its own package (see `packages/autotel-db/README.md`)
- `packages/autotel-mongodb` - MongoDB adapter on `autotel-db`: value-free `db.query.text` (`serializeMongoPayload` for Mongoose operations, `traceMongoCommands()` around the official `MongoDBInstrumentation`), `planFromExplain()` with an ESR index suggestion. Used by `autotel-mongoose` (see `packages/autotel-mongodb/README.md`)
- `packages/autotel-map-express-zod-api` - `autotel map` adapter for express-zod-api: walks the `Routing` object (nested paths, method keys, method arrays, imported endpoints, spreads and calls into route functions). Loaded through `"autotel": { "map": { "adapter" } }`; the contract is `MapAdapter` from `autotel-cli/adapter` (see `packages/autotel-map-express-zod-api/README.md`)
- `packages/autotel-datadog` - Datadog RUM join: `joinDatadog(datadogRum)` returns an `autotel-web/join` enricher plus a RUM `beforeSend`. RUM errors carry the trace in `context.*` (RUM's allowlist forbids `_dd.trace_id`); spans carry the RUM session, user and replay link. Browser spans reach Datadog through `otlpRelay` from `autotel-backends/relay` (see `packages/autotel-datadog/CLAUDE.md`)
- `packages/autotel-posthog` - **Every PostHog surface.** Browser join: `joinPostHog()` (one call, both directions), `posthogCompatibility()` span enricher (session id, person, replay link on failed spans, named feature flags), `autotelBeforeSend()` so PostHog events carry `$trace_id`. Server: `PostHogSubscriber` on `autotel-posthog/subscriber` (moved out of `autotel-subscribers`). Depends on no PostHog package for the browser half: the API is read structurally, guarded for the snippet stub and the not-yet-initialized instance (see `packages/autotel-posthog/CLAUDE.md`)
- `packages/autotel-agents` - Coding-agent observability: browser-safe domain layer that turns the OTel metrics + log events from Claude Code / opencode / Codex into a session model (adapter registry, reducers, MCP/sub-agent/skill taxonomy), with spend attributed by model, effort, skill, sub-agent and prompt. Consumed by the autotel-devtools Agents tab, which also enables Claude Code's span hierarchy and renders it in Traces (see `packages/autotel-agents/README.md`)
- `packages/autotel-effect` - Effect v4 bridge: `layer({ serviceName })` provides Effect's `Tracer` from the global provider `autotel.init()` registers, so `Effect.withSpan` spans export through autotel. The same call bridges `Effect.log*`, emitting each log as an OpenTelemetry log record plus a trace-correlated stdout line (`logs: false` for spans only; `loggerLayer()` is exported for logs alone). Wraps `@effect/opentelemetry` only; no tracer of its own (see `packages/autotel-effect/README.md`)
- `packages/autotel-schema` - Telemetry surface as a typed, versioned contract: declare spans/attributes, validate live spans, diff for breaking changes (see `packages/autotel-schema/CLAUDE.md`)
- `packages/autotel-datacontract` - ODCS v3 data contracts held to account: runtime guard with OTel track-record metrics (`/runtime`), driver-agnostic legacy-database audit and contract draft (`/db`), batch checks, consumer-side breaking-change diff + CLI, JSON Schema bridge, redaction from classification. Root entry is browser-safe (see `packages/autotel-datacontract/CLAUDE.md`)
- `packages/autotel-datacontract-mongo` - MongoDB on `autotel-datacontract`: `auditMongo()` samples each collection for value checks, BSON type drift, unknown fields and uncontracted collections; `draftContractFromMongo()` drafts a contract from the documents; `contractFromMongoose()` and `contractFromPrisma()` turn models into contracts. Read-only, no driver dependency (see `packages/autotel-datacontract-mongo/CLAUDE.md`)
- `packages/autotel-message-contract` - Optional, standalone, test-time adjacent: brokerless message contract testing: pin serialized message shape + backward/forward version compatibility as unit tests (see `packages/autotel-message-contract/CLAUDE.md`)
- `packages/autotel-web` - Browser SDK. Lean mode is dependency-free `traceparent` + baggage propagation with a hand-rolled OTLP exporter; full mode adds the Web SDK plus the RUM signals a tracer cannot derive for itself — frustration (dead/rage clicks), breadcrumbs on exceptions, page engagement, console-as-OTLP-logs. `autotel-web/metrics` adds counters and histograms (delta temporality, never session-sampled) as a separate entry. Every name comes from `src/semconv.ts`, which holds only canonical OpenTelemetry names plus extensions that extend one (see `packages/autotel-web/CLAUDE.md`)
- `packages/autotel-claude-code` - Claude Code mod (function hooks): `$.autotel.span` for plugin authors, one span per hook dispatch with the chain beneath it, a trace per interaction, tool-call duration on the row. Runs in Claude Code's hook sandbox, so no OTel SDK: plain OTLP/JSON over `$.http.fetch`. Hooks are typed against the vendored `types/claude-code.d.ts` (see `packages/autotel-claude-code/README.md`)
- `packages/autotel-mcp-use` - mcp-use servers and MCP Apps: `mcpUseTracing()` server extension and `instrumentMcpUse()` on `instrumentMcpServer` from `autotel-mcp-instrumentation` (see `packages/autotel-mcp-use/README.md`)
- `packages/autotel-skybridge` - Skybridge MCP Apps: `skybridgeTracing()` middleware on `traceMcpHandler` from `autotel-mcp-instrumentation` (see `packages/autotel-skybridge/README.md`)
- `packages/autotel-webmcp` - Browser WebMCP instrumentation: traces imperative tool registration and execution through the shared ModelContext; payload capture is opt-in and shared tool attributes use canonical `gen_ai.*` / `mcp.*` names

## Documentation

- **Development**: `docs/DEVELOPMENT.md` - Commands, testing, workflows
- **Architecture**: `docs/ARCHITECTURE.md` - Code patterns, conventions, structure
- **Advanced Features**: `docs/ADVANCED.md` - Advanced features (v1.1.0+)
- **Configuration**: `docs/CONFIGURATION.md` - Environment variables, YAML config
- **Security Observability**: `docs/SECURITY-OBSERVABILITY.md` - Security events, signals, detection rules, OWASP mapping

## Boundaries

- ✅ **Always do**: Follow TypeScript 5.0+ decorators, use `node-require` helpers for dynamic imports, maintain tree-shaking
- ⚠️ **Ask first**: Breaking changes, new dependencies, modifying build configs
- 🚫 **Never do**: Use `await import()` for dynamic loading, modify `node_modules/`, commit secrets, break tree-shaking

## Key Patterns

- **Functional API**: `trace()`, `span()`, `instrument()` wrap business logic
- **Tree-shaking**: All packages use explicit exports in `package.json`
- **Synchronous init**: `init()` must remain synchronous (use `node-require` helpers)
- **Test separation**: Unit tests (`.test.ts`) vs integration tests (`.integration.test.ts`)

For detailed information, see the documentation files listed above or package-specific CLAUDE.md files.
