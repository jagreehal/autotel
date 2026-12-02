---
'autotel': patch
'autotel-agents': minor
'autotel-cli': minor
'autotel-devtools': minor
'autotel-map-express-zod-api': minor
'autotel-mcp': minor
'autotel-posthog': major
---

Feature flag decisions, coding-agent history and `autotel map` adapters.

- **Feature flags.** `posthogCompatibility()` stores named flags as passive `posthog.feature_flags` JSON and emits no evaluations; you record decisions with `recordFeatureFlag`. `autotel-posthog/feature-flags` records the answers a server snapshot already holds, keeping `false`, unavailable results and SDK errors, with no extra PostHog call. Devtools (`GET /api/analysis/flags`, Compare tab) and autotel-mcp (`compare_feature_flags`) group evaluation logs by flag and answer, join each to the span that made it, and report a missing outcome as unknown. Span detail shows each decision. `autotel` omits an undefined evaluation value. PostHog baselines move to posthog-js 1.456.6 and posthog-node 6.3.0.
- **Flagged replies.** With `--log-prompts`, `flagResponse` checks each `assistant_response` for overselling, justifying shortcuts, deflecting blame, avoiding work and faking understanding. A success claim with no shell command run for its prompt is `unbacked`. The Agents tab lists flagged replies per session.
- **Side calls.** `query_source` separates the requests Claude Code makes for itself (title, suggestions, summaries, compaction). They count in session totals, `rollup.sideCalls` and `byQuerySource`, and stay out of `byPrompt`.
- **What a request added.** A whole request body yields `request.added`: the prompt, `<system-reminder>` blocks, hook output and tool results since the last reply. `requestChanges` names a system-prompt or tool change between two requests. The billing-header block no longer counts toward `systemChars`.
- **History search.** `searchSessions` finds sessions by prompt, reply, tool input and error text. Devtools serves it at `GET /api/agents/sessions`; autotel-mcp exposes it as `agent_sessions`. `autotel-devtools claude --log-prompts` also sets `OTEL_LOG_TOOL_DETAILS`.
- **Map adapters.** Name an adapter in package.json (`"autotel": { "map": { "adapter", "options" } }`) or pass `--adapter`. Adapters implement `MapAdapter` from `autotel-cli/adapter`. The `context` check counts `requestCtx.setAttribute(s)` imported from autotel.
- **New package `autotel-map-express-zod-api`** maps express-zod-api's `Routing` object: nested paths, method keys, method arrays, inline and imported endpoints, and spreads or calls into route functions. Options: `routing { file, export }`, `ambient`, `ignore`.
