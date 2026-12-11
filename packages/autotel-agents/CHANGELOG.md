# autotel-agents

## 0.10.1

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 0.10.0

### Minor Changes

- 3639ef1: Feature flag decisions, coding-agent history and `autotel map` adapters.

  - **Feature flags.** `posthogCompatibility()` stores named flags as passive `posthog.feature_flags` JSON and emits no evaluations; you record decisions with `recordFeatureFlag`. `autotel-posthog/feature-flags` records the answers a server snapshot already holds, keeping `false`, unavailable results and SDK errors, with no extra PostHog call. Devtools (`GET /api/analysis/flags`, Compare tab) and autotel-mcp (`compare_feature_flags`) group evaluation logs by flag and answer, join each to the span that made it, and report a missing outcome as unknown. Span detail shows each decision. `autotel` omits an undefined evaluation value. PostHog baselines move to posthog-js 1.456.6 and posthog-node 6.3.0.
  - **Flagged replies.** With `--log-prompts`, `flagResponse` checks each `assistant_response` for overselling, justifying shortcuts, deflecting blame, avoiding work and faking understanding. A success claim with no shell command run for its prompt is `unbacked`. The Agents tab lists flagged replies per session.
  - **Side calls.** `query_source` separates the requests Claude Code makes for itself (title, suggestions, summaries, compaction). They count in session totals, `rollup.sideCalls` and `byQuerySource`, and stay out of `byPrompt`.
  - **What a request added.** A whole request body yields `request.added`: the prompt, `<system-reminder>` blocks, hook output and tool results since the last reply. `requestChanges` names a system-prompt or tool change between two requests. The billing-header block no longer counts toward `systemChars`.
  - **History search.** `searchSessions` finds sessions by prompt, reply, tool input and error text. Devtools serves it at `GET /api/agents/sessions`; autotel-mcp exposes it as `agent_sessions`. `autotel-devtools claude --log-prompts` also sets `OTEL_LOG_TOOL_DETAILS`.
  - **Map adapters.** Name an adapter in package.json (`"autotel": { "map": { "adapter", "options" } }`) or pass `--adapter`. Adapters implement `MapAdapter` from `autotel-cli/adapter`. The `context` check counts `requestCtx.setAttribute(s)` imported from autotel.
  - **New package `autotel-map-express-zod-api`** maps express-zod-api's `Routing` object: nested paths, method keys, method arrays, inline and imported endpoints, and spreads or calls into route functions. Options: `routing { file, export }`, `ambient`, `ignore`.

## 0.9.0

### Minor Changes

- a91be48: Claude Code's raw API bodies, read into each call.

  - **autotel-agents**: `api_request_body` and `api_response_body` (`OTEL_LOG_RAW_API_BODIES=1`) fold onto the `api_request` of the same call, in any arrival order, joined by `request_body_id` or, on Claude Code versions without it, by model and time: `stopReason`, `thinkingTokens`, cache writes by lifetime (`cacheWrite1hTokens`, `cacheWrite5mTokens`), `toolUses`, `serviceTier`, `requestBytes`, and `request` (system prompt characters, tool definitions, messages) for bodies under Claude Code's 60 KB limit. The rollup totals `stopReasons`, `thinkingTokens`, both cache lifetimes and `largestRequestBytes`. The package is marked side-effect free, so a bundle importing `summarizeSessions` alone leaves the adapters out.
  - **autotel-devtools**: `claude --log-api-bodies` and `agents enable --log-api-bodies` export the bodies, and the Agents tab shows stop reasons, thinking tokens, cache lifetimes and the largest request. The embedded widget is 5 KB smaller.

## 0.8.1

### Patch Changes

- eab108d: Update dependencies to their latest releases.

## 0.8.0

### Minor Changes

- 62394b8: Coding-agent spend you can trust, Codex support, live semantic-convention checks, and session correlation for stateless MCP servers.

  - **`autotel-agents`**: a Codex adapter (SSE and WebSocket transports). Every total says whether its cost and tokens are `complete`, `partial` or `unknown`, through `unpricedRequests`, `untokenedRequests` and `accountingStatus()`. `usageReport()` answers what a session, prompt, repository or agent spent, and an `autotel.agent.repository` event ties each session to its repository.
  - **`autotel-devtools`**: `agents enable | disable | status` routes Claude Code and Codex here for every new session and installs a SessionStart hook that tags sessions with their repository. The Agents tab filters by repository and shows `$?` or `$1.20+?` where spend is unknown or partial. New routes: `GET /api/agents/usage`, `GET /api/validation` and `POST /api/validation/run` (semantic-convention checks through `weaver`, when installed). `GET /api/coverage` reports when `autotel.map.json` is older than the source.
  - **`autotel-mcp`**: `agent_usage` and `semconv_validate` tools.
  - **`autotel-mcp-instrumentation`**: opt-in task handles for MCP 2026-07-28 servers. `sessionHandles` issues a `session_id` the agent echoes back (`gen_ai.conversation.id`, plus `gen_ai.agent.id` with `agentId: true`), `captureIntent` records why each tool was called, `reportMissingTools` adds a `get_more_tools` tool, and `identify` sets `user.id`. Handlers receive only their own arguments.

## 0.7.0

### Minor Changes

- 76080ec: `autotel-agents`: `ToolUsage.contextTokens` attributes context growth to the tool that caused it — the prompt growth between the request that called the tool and the one that consumed its result, split across parallel results by `tool_result_size_bytes` when reported and evenly otherwise. Sub-agent results are charged against the sub-agent's own requests. The devtools Agents tab shows it next to each tool.

  `autotel-claude-code`: `claude_code.decided_by` follows the final denial down through forwarding links to the plugin that decided it; skipped hooks are ignored.

  Devtools: a trace's `partial` flag clears in the live tail once its root span arrives in a later batch.

## 0.6.1

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.

## 0.6.0

### Minor Changes

- f0c4266: Split Claude Code spend by what drove it, and record the span hierarchy.

  A session reported one bill. It now splits five ways, from attributes Claude
  Code sends on `api_request` and its cost/token metrics:

  ```ts
  rollup.byModel['claude-opus-5']; // { requests, costUsd, inputTokens, … }
  rollup.byEffort['high'];
  rollup.bySkill['tdd'];
  rollup.byAgent['Explore'];
  rollup.byPrompt['0b4e…']; // one user prompt, start to finish
  ```

  Every breakdown is the same `UsageBreakdown` shape, so one reader covers all
  five, and the Agents tab shows the split by effort, skill, sub-agent and model.
  `effort`, `speed`, and the skill and sub-agent behind a call show on its
  timeline row. A request naming no skill is filed under none.

  `agent.name` and `skill.name` are read where the spend is — on the requests a
  sub-agent or skill makes — so the delegate that spent the tokens is the one
  they land on. `byPrompt` keys on `prompt.id`, shared by every event from one
  user prompt. Each total lives in the rollup, so it outlives the ring-buffered
  timeline and stays exact across a long session.

  Keys like these arrive over the wire, so every telemetry-keyed record has a
  null prototype: `__proto__` and `constructor` are ordinary keys, held in their
  own slice like any other.

  `api_refusal` is modelled with its own `rollup.apiRefusals` — a completed call
  that returned no answer, kept apart from `apiErrors`. `permission_mode_changed`
  and `auth` are recorded as known-and-unmodelled, so the drift guard keeps
  flagging genuinely new events.

  `autotel-devtools claude` now sets `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1` and
  `OTEL_TRACES_EXPORTER=otlp`, so Claude Code emits `claude_code.interaction` →
  `llm_request` / `tool` with the sub-agent tree on `parent_agent_id`, and the
  Traces tab renders it. The Agents session model reads metrics and events alone,
  which carry the same cost, so each call counts once.

  `autotel-mcp` gains `--allowed-hosts` and `--allowed-origins` (also
  `AUTOTEL_ALLOWED_HOSTS` / `AUTOTEL_ALLOWED_ORIGINS`), for naming the hostnames a
  hosted server answers for. The localhost default stands until one is set, and
  naming hosts replaces it rather than adding to it — name `localhost` too if a
  local client still needs in, which the startup banner now spells out alongside
  the hostnames that do answer.

  Both take hostnames — `app.example.com`, not `https://app.example.com` — because
  each guard compares the hostname it parses from the header. Entries are
  lowercased to match, since that header hostname already is. An entry carrying a
  scheme, port or path is named at startup with what to remove. A bracketed IPv6
  literal such as `[::1]` is a hostname and is accepted. Neither flag adds
  authentication.

  A settings mistake now reads as a sentence naming the setting:

  ```
  invalid configuration:
    allowedOrigins: "https://app.example.com" is not a hostname — remove the scheme.
  ```

  Every `autotel-mcp` config error prints this way, message only. The stack that
  used to come with it pointed at the parser rather than at the line to change.

## 0.5.0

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

## 0.4.0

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

## 0.3.1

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

## 0.3.0

### Minor Changes

- 3d9e31c: **Devtools UX upgrades:**

  - **Faceted service filter** on the Traces view — a "Filter" popover with per-service live counts and multi-select, plus click-to-filter service pills on each row.
  - **Context-window gauge** in the GenAI model header — a radial gauge showing prompt tokens vs the model's context window (green → amber → red as it fills), backed by a new per-model context-window lookup table.
  - **Live activity indicator** — the connection dot pulses when telemetry arrives and shows a rolling ingest rate (items/sec).
  - **Human-readable names** — camelCase/snake_case tool names get a readable Title Case tooltip.

  **Coding-agent observability** — model Claude Code's runtime environment:

  - `autotel-agents` now models `mcp_server_connection`, `plugin_loaded` and `hook_execution_complete` events (previously dropped to `other`): MCP server connect/disconnect lifecycle, loaded plugins, and hook-execution tallies, exposed on the session rollup and aggregate.
  - The Agents tab gains a **Runtime environment** section (MCP servers with connection status, plugins, hooks).
  - **Golden contract test + drift guard**: a sanitized, recorded Claude Code OTLP export is run through the real decode → reduce pipeline, and a test fails if Claude Code emits an event the adapter neither handles nor knowingly ignores. Re-record with `scripts/record-claude-otel.mjs`.

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.

## 0.2.0

### Minor Changes

- 7c12332: Add first-class coding-agent observability, starting with Claude Code.
  - **New package `autotel-agents`** — a browser-safe domain layer that turns the OpenTelemetry metrics + log events coding agents emit into a session-centric model. Includes an adapter registry (Claude Code + opencode, by instrumentation scope / name prefix), pure session reducers (rollups kept indefinitely, raw timeline ring-buffered), MCP-aware tool parsing (`mcp__server__tool`), and a tool taxonomy that surfaces sub-agents (`Task`), skills (`Skill`), and tool categories. Cost is taken from the agent's reported `cost_usd` and estimated from tokens only as a fallback.
  - **`autotel-devtools`**:
    - New **Agents** tab — sessions list → per-session timeline + rollup, an aggregate strip across sessions, and breakdowns by tool category, MCP server, sub-agent, and skill. Prompts are private by default with a reveal/redact toggle.
    - The OTLP receiver now **parses metric data points** (Sum/Gauge/Histogram, JSON + protobuf) and **agent log events**, reconstructs sessions server-side, and streams them to the widget.
    - New **`npx autotel-devtools claude`** launcher subcommand that starts the receiver and launches Claude Code already wired to it (HTTP/protobuf, 1s export intervals, session id on metrics). `--print-env` emits the env block for MDM / VS Code; `--log-prompts` opts into prompt-text capture.
