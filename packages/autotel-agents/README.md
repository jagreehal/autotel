# autotel-agents

Browser-safe domain layer for **observing coding agents**, Claude Code, opencode and Codex, from the OpenTelemetry **metrics and log events** they emit.

It turns a stream of decoded OTLP records into a session-centric model you can render: who did what, which tools and MCP servers were used, how many tokens/dollars, accept vs reject.

> This package does **no I/O**. The [`autotel-devtools`](../autotel-devtools) server decodes OTLP (JSON/protobuf), feeds plain objects in, and the devtools widget renders the resulting sessions. Nothing here imports `node:*`, `protobufjs`, or `ws`, enforced by an oxlint browser-safety guard, so the same code runs in the browser and on the server.

## Why this exists

Coding agents report their work as **metrics** (`*.token.usage`, `*.cost.usage`, `*.lines_of_code.count`, …) and **log events** (`api_request`, `tool_result`, `tool_decision`, `user_prompt`, `api_error`, `api_refusal`). This package models those two. Claude Code also emits **spans** behind `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1` — `claude_code.interaction` → `llm_request` / `tool`, with a sub-agent tree hanging off `parent_agent_id`. `autotel-devtools` requests and renders those in its Traces tab; the session model here is not built from them, because the same cost and tokens arrive on the events and counting both would double every bill.

opencode deliberately mirrors Claude Code's contract under an `opencode.` prefix, so one adapter shape covers many agents.

## Model

```
OtelMetricRecord  ─┐
                   ├─ adapter registry (by scope + name prefix) ─→ AgentSession
AgentRawEvent     ─┘                                              ├─ rollup (kept forever)
                                                                  └─ timeline (ring-buffered)
```

- **Events are authoritative** for the timeline and for cost/token totals (per-request, cache-accurate).
- **Metrics fill metric-only gaps** (lines of code, commits, PRs, active time) by `session.id`.
- `token.usage` / `cost.usage` **metrics are recognized but never summed**: they overlap `api_request` events, so summing both would double-count.

## Usage (server side)

```ts
import {
  ingestEventRecord,
  ingestMetricRecord,
  summarizeSessions,
} from 'autotel-agents';
import type { AgentSessionStore } from 'autotel-agents';

const store: AgentSessionStore = new Map();

// after decoding an OTLP log record / metric:
ingestEventRecord(store, decodedLogRecord); // { eventName, timestamp, attributes, resource, scope }
ingestMetricRecord(store, decodedMetric); // { name, dataPoints, resource, scope }

const sessions = [...store.values()]; // broadcast to the widget
const aggregate = summarizeSessions(sessions); // cost, models, MCP servers across sessions
```

## MCP visibility

Claude Code names MCP tools `mcp__<server>__<tool>`, and those names flow through `tool_result` / `tool_decision`. `parseToolName` splits them so you can break usage down by MCP server:

```ts
parseToolName('mcp__github__create_issue');
// → { name, isMcp: true, mcpServer: 'github', mcpTool: 'create_issue' }
```

## Context compaction

When a session outgrows its context window the agent replaces the conversation with a summary and carries on. Nothing announces it — Claude Code emits no compaction event, and the timeline either side of the boundary looks the same. But everything before that point has left the agent's head, so a later answer leaning on it is reconstruction, not recall.

The boundary shows up in token counts the agent already reports. A prompt is `input + cache_read + cache_creation` tokens and grows monotonically while a conversation accumulates; compaction is the discontinuity, where the cached prefix is abandoned and a summary is written in its place.

```ts
session.rollup.compactions;
// → [{ atEventId, timestamp, contextBefore: 120_000, contextAfter: 15_002,
//      droppedTokens: 104_998, confidence: 'likely' }]
session.rollup.contextHighWaterTokens; // largest prompt since the last reset
```

A drop alone is not enough. A `Task` sub-agent runs on its own fresh context, so its requests are small and interleaved among the parent's large ones, and pairwise comparison calls every one of them a compaction. What separates them is whether the context comes back, and how: an excursion returns to the parent's full size in one step from a context still the size of the summary, while regrowth after a real compaction climbs gradually. Only the first withdraws a recorded reset.

This is inference, never observation — hence `confidence`, and hence no claim about what the summary contained. Thresholds are tuned against synthetic timelines and stay provisional until validated against a recorded session that actually compacted.

## Which tool is filling the context

Every tool result lands in the next prompt, and the agent reports that prompt's size. The growth between the request that called a tool and the one that consumed its result is the tool's, so each `ToolUsage` carries it:

```ts
session.rollup.tools['Read']?.contextTokens; // tokens Read's results added
```

Tools that ran in parallel share the step's growth in proportion to `tool_result_size_bytes` when the agent reports it, evenly otherwise. A `Task` is charged by the parent's own growth once the sub-agent returns; the sub-agent's Reads are charged against its own requests. Nothing is charged across a compaction.

## API bodies

With `OTEL_LOG_RAW_API_BODIES=1` (`npx autotel-devtools claude --log-api-bodies`), Claude Code exports each Messages API request and response body as `api_request_body` and `api_response_body`. The adapter reads them onto the `api_request` event of the same call, joined by `request_id` and `request_body_id` in whichever order they arrive (Claude Code versions without `request_body_id` match a request body to the next call on the same model), and keeps them off the timeline:

| From the response body   | Event field                                | Rollup                                                           |
| ------------------------ | ------------------------------------------ | ---------------------------------------------------------------- |
| `stop_reason`            | `stopReason`                               | `stopReasons` (`end_turn`, `tool_use`, `max_tokens`, `refusal`…) |
| thinking tokens          | `thinkingTokens`                           | `thinkingTokens`                                                 |
| cache writes by lifetime | `cacheWrite1hTokens`, `cacheWrite5mTokens` | the same                                                         |
| `tool_use` blocks        | `toolUses`                                 |                                                                  |
| `service_tier`           | `serviceTier`                              |                                                                  |

Claude Code cuts a request body at 60 KB. The first request of a session, which carries the whole system prompt and every tool definition, is usually past that, so it yields its size (`requestBytes`, `rollup.largestRequestBytes`) and nothing more. A complete request body also yields `request`: system prompt characters, tool definitions and messages. The bodies hold the conversation, so they stay off unless you ask for them.

### What a request added

`request.added` lists what a request put in front of the model after its last reply, in order: the prompt, each `<system-reminder>` Claude Code attached (`reminder`), system-role messages such as hook output (`system`), and tool results, with `isError` on failed ones. Each block carries its full length and up to 2,000 characters of text. Recent Claude Code sends follow-up requests as `thread: continue`, with only the new messages; `request.continues` marks those. `requestChanges(previous, current)` names a change in the system prompt or the tools on offer between two whole requests on one conversation, and says nothing about a continuation, which carries neither.

## Side calls

Claude Code tags each model call with `query_source`. The conversation (`repl_main_thread`, `sdk` under `claude -p`) and sub-agents (`agent:*`) are the session's work; anything else is a side call it makes for itself: the session title, the next-prompt suggestion, a web-page summary, memory extraction, compaction. `callKind(querySource)` sorts them. Side calls count in every session total and in `rollup.sideCalls`, are broken down by source in `rollup.byQuerySource`, and are left out of `byPrompt`: a prompt's cost is what answering it cost. A request without `query_source` (opencode, Codex) is the turn's.

## Flagged replies

With reply text exported (`OTEL_LOG_USER_PROMPTS` or `OTEL_LOG_ASSISTANT_RESPONSES`; `npx autotel-devtools claude --log-prompts`), each `assistant_response` runs through `flagResponse`: wording checks in five categories, `overselling` ("all tests pass", "production-ready"), `justifying_shortcuts` ("for now", "quick fix"), `deflecting_blame` ("pre-existing issue", "unrelated to my change"), `avoiding_work` ("you could add", "out of scope") and `faking_understanding` ("the cause is clearly"). Code blocks and inline code are skipped. An `overselling` finding is marked `unbacked` when no shell command ran for the same prompt before the reply. Findings land on the event (`flags`) and in `rollup.flags` / `rollup.flaggedResponses`. A finding points at wording; it is not proof the work is wrong, and the checks both miss things and flag phrases that were fine.

## Codex

Codex does not mirror Claude Code's contract, so it has its own adapter (`codexAdapter`). The request is the `codex.sse_event` whose `event.kind` is `response.completed`: that is where the usage lands. `codex.api_request` is one HTTP attempt and only counts when it failed. OpenAI counts cached input inside `input_token_count`, so cached is split out into `cacheReadTokens`. Codex reports no cost and no OpenAI model is priced, so its spend is unknown (see below), never `$0`. Its token metrics carry no conversation id and are not attributed.

## Unknown is not zero

Every `api_request` with no cost, reported or estimated, counts in `rollup.unpricedRequests` and the slice's `unpriced`; one with no token counts in `untokenedRequests`. `accountingStatus(requests, missing)` turns those into `complete`, `partial` (the total is a lower bound) or `unknown` (nothing measured, including no requests at all). The devtools Agents tab shows `$1.20+?` and `$?` accordingly.

## Usage reports

`usageReport(sessions, { sessionId, promptId, repository, agent, latest })` answers "what did that spend?" with each session's usage (or one prompt's), the total, and `cost` / `tokens` completeness. A repository filter never guesses: sessions that reported no repository are left out and counted in `uncorrelatedSessions`. Devtools serves it at `GET /api/agents/usage`, and `autotel-mcp` exposes it as `agent_usage`.

## Searching history

`searchSessions(sessions, { query, sessionId, repository, agent, limit })` answers "which session touched retry.ts?" over prompts, replies, tool names and inputs (`OTEL_LOG_TOOL_DETAILS`), errors and what requests added. Each session returns its newest hits with a snippet, its failed tool calls and its flagged replies. `textCaptured` says whether any session held text at all, so an empty answer is not read as "never happened". It searches what the timeline still holds, which is ring-buffered. Devtools serves it at `GET /api/agents/sessions?q=`, and `autotel-mcp` exposes it as `agent_sessions`.

## Repository

No agent reports its working directory. A SessionStart hook sends an `autotel.agent.repository` log record (`REPOSITORY_EVENT`) with `session.id`, `agent.kind`, `repository.name` and, unless redacted, `repository.path`; the reducer stamps `session.repository`. `autotel-devtools agents enable` installs that hook for Claude Code.

## Adding an agent

```ts
import { createPrefixAdapter } from 'autotel-agents';

export const myAgentAdapter = createPrefixAdapter({
  kind: 'opencode',
  prefix: 'opencode.',
  scopeHint: 'opencode',
  serviceHint: 'opencode',
});
```

An agent that mirrors Claude Code's names under its own prefix is one `createPrefixAdapter` call; one that does not implements `AgentAdapter` directly, as `adapters/codex.ts` does. Register it in `src/adapters/registry.ts`. No reducer or UI changes.

## License

Apache-2.0
