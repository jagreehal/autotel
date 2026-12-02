# autotel-agents

Browser-safe domain layer for **observing coding agents** (Claude Code, opencode, Codex) from the OpenTelemetry **metrics + log events** they emit. No I/O, no `node:*`. The `autotel-devtools` server decodes OTLP and feeds plain objects in; the widget renders the result.

## Quick Commands

```bash
pnpm build        # tsdown → ESM + CJS
pnpm test         # vitest
pnpm lint         # oxlint (browser-safety guard via no-restricted-imports)
pnpm type-check   # tsc --noEmit
```

## Architecture

```
OtelMetricRecord ─┐  adapter registry (scope + name prefix)   ┌─ rollup (kept forever)
                  ├─────────────────────────────────────────► AgentSession
AgentRawEvent    ─┘  → normalize → reduce                      └─ timeline (ring-buffered)
```

- **`types.ts`**: decoded-OTLP input types + normalized `AgentSession`/`AgentEvent` model.
- **`adapters/`**: `createPrefixAdapter({ kind, prefix, scopeHint })` factory; `claude-code` + `opencode` prefix adapters, `codex` hand-written (its contract differs); `registry.ts` (ordered, first match wins). A new agent = one adapter, registered here.
- **`reduce.ts`**: pure stateful reducers over a caller-owned `Map`: `ingestEventRecord` / `ingestMetricRecord` (+ batch `ingestAgent*`), `summarizeSessions`.
- **`mcp.ts`**: `parseToolName` splits `mcp__<server>__<tool>`.
- **`tool-taxonomy.ts`**: `classifyTool` (file/shell/search/web/todo/subagent/skill/mcp); `Task`→sub-agent, `Skill`→skill.
- **`cost.ts`**: fallback token→USD estimate (reported `cost_usd` always wins).
- **`flags.ts`**: `flagResponse` wording checks over `assistant_response` text; the reducer marks `overselling` `unbacked` when no shell ran for the prompt.
- **`query-source.ts`**: `callKind` splits the turn's requests from Claude Code's side calls.
- **`search.ts`**: `searchSessions` (served by devtools `/api/agents/sessions`, MCP `agent_sessions`).

## Invariants

- **API bodies are facts about a call, not timeline rows.** `api_request_body` / `api_response_body` (`OTEL_LOG_RAW_API_BODIES`) are parsed in `api-bodies.ts` and folded onto the `api_request` with the same `request_id` (request body via `request_body_id`), held in bounded `pending*Bodies` maps when they arrive first. Older Claude Code sends no `request_body_id`: those request bodies are kept (`unkeyedRequestBodies`, timestamp order) and every arrival matches the model's calls again from scratch: each call takes the latest body sent since the call before it ended. Calls that ended before the earliest body kept keep their facts. Request bodies past 60 KB arrive cut short: read their size only, never parse a prefix.
- **Tree-shaking.** `sideEffects: false`, and module-level factory calls carry `/* @__PURE__ */`: the embedded devtools widget imports `summarizeSessions` alone and must not bundle the adapters.
- **Pure / browser-safe.** No `node:*`, no protobuf, no `ws`, no fs (lint-enforced). Runs in the browser widget AND the node server.
- **Events are authoritative** for the timeline and cost/token totals (`api_request`). The `token.usage`/`cost.usage` **metrics overlap and are NOT summed** into rollups: only metric-only signals (lines_of_code, commit, pull_request, active_time, code_edit_tool.decision) fold in by `session.id`. Don't change this without re-checking double-counting.
- **Cumulative vs delta temporality.** `delta` counter points are summed; `cumulative` points are differenced per series via `session.metricState` (re-exporting a cumulative total must not inflate). Absent temporality ⇒ treated as `delta` (Claude Code's default). Claude Code defaults to delta; opencode/standard SDKs default to cumulative.
- **Positive-signal detection only.** An adapter claims a record by name prefix, instrumentation scope, OR resource `service.name`: never by a bare `event.name` like `api_request`, which any app could emit.
- **Unknown is not zero.** A request with no cost/tokens is counted in `unpricedRequests`/`untokenedRequests` (and `UsageBreakdown.unpriced`), so readers can say a total is partial or unknown via `accountingStatus`.
- **Side calls are in the session, not the prompt.** A request whose `query_source` is neither the conversation (`repl_main_thread*`, `sdk`) nor a sub-agent (`agent:*`) counts in every session total and `sideCalls`, never in `byPrompt`.
- **A continuation is not a context change.** `thread: continue` request bodies carry no system prompt or tools; `requestChanges` never compares one. The billing-header system block is metadata and stays out of `systemChars`.
- **No enums** (union types / `as const`); functions over classes.
- Adding an agent must not require touching the reducers or the devtools UI.

## Boundaries

- ✅ **Always**: keep it pure; add agents via adapters; cover new behavior with `agents.test.ts`.
- ⚠️ **Ask first**: new dependencies, changing the source-of-truth (events vs metrics) rule.
- 🚫 **Never**: import server-only modules; sum overlapping metric + event facts; persist/do I/O here (that's the devtools server).
