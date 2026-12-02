/**
 * Domain types for coding-agent observability.
 *
 * Two layers:
 *  1. **Decoded OTLP input** (`OtelMetricRecord`, `AgentRawEvent`) — plain JSON
 *     the devtools *server* produces after decoding OTLP/JSON or OTLP/protobuf.
 *     This package never sees protobuf or `node:*`; it only normalizes objects.
 *  2. **Normalized model** (`AgentEvent`, `AgentSession`) — agent-agnostic shapes
 *     the widget renders. Claude Code, opencode and Codex all collapse to these.
 */

import type { ContextReset } from './compaction';
import type { FlagCategory, ResponseFlag } from './flags';
import type { CallKind } from './query-source';
import type { ToolCategory } from './tool-taxonomy';

export type { ToolCategory } from './tool-taxonomy';

export type AttrValue =
  string | number | boolean | null | AttrValue[] | { [key: string]: AttrValue };

export type Attributes = Record<string, AttrValue>;

export interface OtelScope {
  name?: string;
  version?: string;
}

// ── Decoded OTLP input ─────────────────────────────────────────────────────

/** One numeric data point of an OTLP metric (sum / gauge / histogram count). */
export interface OtelDataPoint {
  value: number;
  attributes: Attributes;
  /** Epoch milliseconds (server converts from OTLP's `timeUnixNano`). */
  timestamp: number;
}

/**
 * Aggregation temporality of a counter. `delta` points carry the change since
 * the last export (safe to sum); `cumulative` points carry a running total
 * (must be differenced per series, or you over-count on every export). Claude
 * Code defaults to `delta`; most other SDKs default to `cumulative`.
 */
export type MetricTemporality = 'delta' | 'cumulative';

/** A decoded OTLP metric — the server fills `dataPoints` from any instrument type. */
export interface OtelMetricRecord {
  name: string;
  unit?: string;
  description?: string;
  /** Counter temporality. Absent ⇒ treated as `delta` (Claude Code's default). */
  temporality?: MetricTemporality;
  dataPoints: OtelDataPoint[];
  resource: Attributes;
  scope?: OtelScope;
}

/** A decoded OTLP log record (Claude Code / opencode emit their events as logs). */
export interface AgentRawEvent {
  /** Best-effort event name: OTLP `EventName`, else the `event.name` attribute. */
  eventName: string;
  /** Epoch milliseconds. */
  timestamp: number;
  body?: unknown;
  attributes: Attributes;
  resource: Attributes;
  scope?: OtelScope;
}

// ── Normalized model ───────────────────────────────────────────────────────

export type AgentKind = 'claude-code' | 'opencode' | 'codex' | 'unknown';

export type AgentEventType =
  | 'user_prompt'
  | 'api_request'
  | 'api_error'
  | 'api_refusal'
  | 'tool_result'
  | 'tool_decision'
  | 'mcp_connection'
  | 'plugin_loaded'
  | 'hook_execution'
  | 'api_request_body'
  | 'api_response_body'
  | 'assistant_response'
  | 'other';

export type ToolDecision = 'accept' | 'reject';

/**
 * A tool the agent invoked. MCP tools follow Claude Code's `mcp__<server>__<tool>`
 * naming, so we can split server/tool out of the name — that's what powers the
 * "which MCP servers is the agent using" breakdown.
 */
export interface ToolRef {
  /** Raw tool name, e.g. `"Edit"`, `"Task"`, `"Skill"` or `"mcp__github__create_issue"`. */
  name: string;
  /** What kind of work this tool represents (file/shell/subagent/skill/mcp/…). */
  category: ToolCategory;
  isMcp: boolean;
  /** MCP server id, e.g. `"github"` (only when `isMcp`). */
  mcpServer?: string;
  /** MCP tool name, e.g. `"create_issue"` (only when `isMcp`). */
  mcpTool?: string;
  /** Sub-agent type for `Task` calls, when the agent emits it. */
  subAgentType?: string;
  /** Skill name for `Skill` calls, when the agent emits it. */
  skillName?: string;
}

export type CostSource = 'reported' | 'estimated';

/** A single normalized agent interaction (a row on the session timeline). */
export interface AgentEvent {
  id: string;
  sessionId: string;
  agent: AgentKind;
  type: AgentEventType;
  /** The agent's own event name, e.g. `"api_request"`. */
  rawEventName: string;
  timestamp: number;
  model?: string;
  /**
   * The prompt this event belongs to (`prompt.id`). Every event a single user
   * prompt produces carries the same one, which is what makes a long session
   * splittable by the thing that caused the work rather than by session alone.
   */
  promptId?: string;

  // api_request
  costUsd?: number;
  costSource?: CostSource;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  /**
   * Whether the token counts came from the provider or were worked out. Absent
   * means the adapter read them off the wire. Compaction detection skips
   * `estimated` events entirely — see {@link ./compaction}.
   */
  tokenSource?: CostSource;
  /**
   * Independent conversation this request belongs to, when the agent
   * distinguishes them (Claude Code's `query_source`). A sub-agent runs its own
   * context, so prompt sizes are only comparable within one lineage.
   */
  contextLineageId?: string;
  /**
   * Whether the request was the session's work or one of the agent's side
   * calls (title, suggestion, summary…), from `query_source`. See
   * {@link ./query-source}.
   */
  callKind?: CallKind;
  durationMs?: number;
  /** Reasoning effort the request ran at (`low` / `medium` / `high`). */
  effort?: string;
  /** Serving speed tier the request ran at. */
  speed?: string;
  /**
   * Sub-agent that issued the request (`agent.name`). Distinct from the `Task`
   * tool call that spawned it: this is on the sub-agent's own requests, so cost
   * and tokens attribute to the delegate that spent them.
   */
  agentName?: string;
  /** Skill that drove the request (`skill.name`). */
  skillName?: string;

  /** The provider's id for the call (`request_id`), shared by its body events. */
  requestId?: string;

  // api_request_body / api_response_body, opt-in (`OTEL_LOG_RAW_API_BODIES`).
  // Read into the matching `api_request` event; the bodies stay off the timeline.
  /** Links a request body to its response body (`request_body_id`). */
  requestBodyId?: string;
  /** Size of the request as sent, in bytes, even when the body was cut short. */
  requestBytes?: number;
  /**
   * Read from a complete request body only: Claude Code cuts bodies at 60 KB,
   * and the first request of a session, which carries the whole system prompt
   * and every tool definition, is usually past that.
   */
  request?: RequestContents;
  /** Why the model stopped: `end_turn`, `tool_use`, `max_tokens`, `refusal`… */
  stopReason?: string;
  /** Output tokens spent thinking, part of `outputTokens`. */
  thinkingTokens?: number;
  /**
   * Cache writes by lifetime. A one-hour write is priced higher than a
   * five-minute one, so the split says what the cache cost.
   */
  cacheWrite1hTokens?: number;
  cacheWrite5mTokens?: number;
  /** Tools the response asked to run, in order. */
  toolUses?: string[];
  /** `standard`, `priority` or `batch`. */
  serviceTier?: string;

  // tool_result / tool_decision
  /** Size of the tool's result, in bytes, when the agent reports it. */
  resultBytes?: number;
  tool?: ToolRef;
  decision?: ToolDecision;
  success?: boolean;

  // user_prompt
  promptLength?: number;
  /** Only present when prompt capture is explicitly enabled. */
  promptText?: string;

  /**
   * The tool's input, when the agent logs tool details: the file path, the
   * command. Cut at 1000 characters; enough to search by.
   */
  toolInput?: string;

  // assistant_response
  /** What the agent said back. Only present when response capture is on. */
  responseText?: string;
  responseLength?: number;
  /** Wording checks the reply tripped. See {@link ./flags}. */
  flags?: ResponseFlag[];

  // api_error, and tool_result when the agent reports why the tool failed
  errorMessage?: string;
  statusCode?: number;

  // mcp_connection (mcp_server_connection)
  mcpServerName?: string;
  mcpTransport?: string;
  /** `"connected"` | `"disconnected"` — the connection state this event reports. */
  mcpStatus?: string;

  // plugin_loaded
  pluginName?: string;
  pluginVersion?: string;

  // hook_execution (hook_execution_complete)
  hookName?: string;
  hookSuccess?: number;
  hookBlocked?: number;
  hookErrored?: number;
  hookCancelled?: number;

  attributes: Attributes;
}

/** What the body events add to the `api_request` they belong to. */
export type BodyFacts = Pick<
  AgentEvent,
  | 'requestBodyId'
  | 'requestBytes'
  | 'request'
  | 'stopReason'
  | 'thinkingTokens'
  | 'cacheWrite1hTokens'
  | 'cacheWrite5mTokens'
  | 'toolUses'
  | 'serviceTier'
>;

/** A request body with no `request_body_id`, matched by model and time. */
export interface UnkeyedRequestBody {
  model?: string;
  timestamp: number;
  facts: BodyFacts;
}

/** What a complete request body held. */
export interface RequestContents {
  /** Characters of system prompt, across every system block. */
  systemChars: number;
  /** Tool definitions sent with the request. */
  toolDefinitions: number;
  messages: number;
  /** What this request added after the model's last reply, in order. */
  added?: ContextBlock[];
  /**
   * A `thread: continue` request: it carries only the new messages, and the
   * server holds the system prompt and tools from the request it continues.
   */
  continues?: true;
}

/**
 * One block of new context a request carried. `reminder` is a
 * `<system-reminder>` the agent attached to the user turn; `system` is a
 * system-role message (hook output, budget notes); `text` is cut at
 * {@link ./api-bodies!CONTEXT_TEXT_LIMIT}, `chars` is the whole length.
 */
export interface ContextBlock {
  kind: 'prompt' | 'reminder' | 'system' | 'tool_result' | 'other';
  chars: number;
  text?: string;
  toolUseId?: string;
  isError?: boolean;
}

/** MCP server the agent connected to (from `mcp_server_connection` events). */
export interface McpConnectionInfo {
  name: string;
  /** Transport, e.g. `"stdio"` or `"sse"`. */
  transport?: string;
  /** Whether the last event left it connected. */
  connected: boolean;
  connects: number;
  disconnects: number;
}

/** A plugin the agent loaded (from `plugin_loaded` events). */
export interface PluginInfo {
  name: string;
  version?: string;
}

/** Hook-execution tallies (from `hook_execution_complete` events). */
export interface HookStats {
  runs: number;
  blocked: number;
  errored: number;
  cancelled: number;
}

/** A tool result awaiting context attribution by the next request. */
export interface PendingToolContext {
  name: string;
  resultBytes?: number;
}

/** Per-tool usage tally within a session. */
export interface ToolUsage {
  name: string;
  category: ToolCategory;
  isMcp: boolean;
  mcpServer?: string;
  count: number;
  accepted: number;
  rejected: number;
  failures: number;
  totalDurationMs: number;
  /**
   * Context this tool's results added, in tokens: the growth of the prompt
   * between the request that called the tool and the one that consumed its
   * result. Answers "which tool is bloating my context" — see
   * {@link ./compaction!foldToolContext}.
   */
  contextTokens: number;
}

/**
 * Cost and tokens for one slice of a session — one model, one effort level, one
 * skill, one sub-agent. The same shape for every dimension, so a breakdown is
 * read the same way whatever it is keyed by.
 */
export interface UsageBreakdown {
  requests: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  /**
   * Requests in this slice with no cost, reported or estimated. `costUsd` is a
   * lower bound whenever this is above zero — see {@link accountingStatus}.
   */
  unpriced: number;
  /** Requests in this slice that carried no token counts at all. */
  untokened: number;
}

/**
 * How much of a total was actually measured. `complete`: every request carried
 * the value. `partial`: some did, so the total is a lower bound. `unknown`:
 * none did (or there were no requests), so the total is not a measurement and
 * must not read as zero.
 */
export type AccountingStatus = 'complete' | 'partial' | 'unknown';

/**
 * Running totals for a session. Kept indefinitely even as the raw `timeline`
 * is ring-buffered, so headline numbers never drift. Per the source-of-truth
 * rule, cost/token totals come from `api_request` *events* only — the
 * `token.usage`/`cost.usage` *metrics* are intentionally NOT summed in here.
 */
export interface AgentSessionRollup {
  costUsd: number;
  costReportedUsd: number;
  costEstimatedUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  apiRequests: number;
  /** Requests with no cost, reported or estimated (e.g. an unpriced model). */
  unpricedRequests: number;
  /** Requests that carried no token counts at all. */
  untokenedRequests: number;
  apiErrors: number;
  /** Requests the model declined. Billed like any other call, but no output. */
  apiRefusals: number;
  /**
   * Requests that were side calls, not the session's own work. Included in
   * every session total; excluded from `byPrompt`.
   */
  sideCalls: UsageBreakdown;
  /** `query_source` → what requests from it cost and consumed. */
  byQuerySource: Record<string, UsageBreakdown>;
  /** Replies the agent sent back (needs response capture to read them). */
  responses: number;
  /** Replies that tripped at least one wording check. */
  flaggedResponses: number;
  /**
   * Prompt id → earliest shell result's timestamp. Kept in the rollup rather
   * than read off the ring-buffered timeline, so evicted evidence still backs
   * a later success claim.
   */
  firstShellAt: Record<string, number>;
  /** Category → findings across the session's replies. */
  flags: Record<FlagCategory, number>;
  /** `stop_reason` → responses that stopped for it (needs response bodies). */
  stopReasons: Record<string, number>;
  thinkingTokens: number;
  cacheWrite1hTokens: number;
  cacheWrite5mTokens: number;
  /** Largest request sent, in bytes (needs request bodies). */
  largestRequestBytes: number;
  /**
   * Internal reducer state (not for UI): request bodies waiting for their
   * response body, by `request_body_id`. Bounded; the oldest goes first.
   */
  pendingRequestBodies: Record<string, BodyFacts>;
  /**
   * Internal reducer state (not for UI): body facts whose `api_request` has not
   * arrived yet, by `request_id`. Exporters batch, so either can come first.
   */
  pendingResponseBodies: Record<string, BodyFacts>;
  /**
   * Internal reducer state (not for UI): request bodies from Claude Code
   * versions that send no `request_body_id`, in timestamp order, matched to
   * calls on the same model again whenever a body or call arrives. Bounded.
   */
  unkeyedRequestBodies: UnkeyedRequestBody[];
  prompts: number;
  toolCalls: number;
  accepted: number;
  rejected: number;
  // metric-only signals folded in by session.id
  linesAdded: number;
  linesRemoved: number;
  commits: number;
  pullRequests: number;
  activeTimeSeconds: number;
  /** model id → what that model cost and consumed. */
  byModel: Record<string, UsageBreakdown>;
  /** effort level → what running at it cost and consumed. */
  byEffort: Record<string, UsageBreakdown>;
  /** skill name → what the work it drove cost and consumed. */
  bySkill: Record<string, UsageBreakdown>;
  /** sub-agent name → what the delegate it names cost and consumed. */
  byAgent: Record<string, UsageBreakdown>;
  /**
   * `prompt.id` → what answering that one prompt cost and consumed. Kept in the
   * rollup rather than derived from `timeline`, which is ring-buffered: the
   * spend of a prompt has to outlive the events that made it up.
   */
  byPrompt: Record<string, UsageBreakdown>;
  /** tool name → usage. */
  tools: Record<string, ToolUsage>;
  /** tool category → call count (file/shell/subagent/skill/mcp/…). */
  toolCategories: Record<ToolCategory, number>;
  /** sub-agent type (or `"subagent"` when type unknown) → invocation count. */
  subAgents: Record<string, number>;
  /** skill name (or `"skill"` when name unknown) → invocation count. */
  skills: Record<string, number>;
  // ── Runtime environment (from mcp_server_connection / plugin_loaded / hook events) ──
  /** MCP server name → connection info (distinct from tool-call-derived `tools`). */
  mcpConnections: Record<string, McpConnectionInfo>;
  /** plugin name → info. */
  plugins: Record<string, PluginInfo>;
  /** Hook-execution tallies. */
  hooks: HookStats;
  // ── Context (from api_request token counts) ──
  /**
   * Largest prompt seen since the last context reset, in tokens — the biggest
   * across lineages, so it reads as "how large did this session get".
   */
  contextHighWaterTokens: number;
  /**
   * Internal reducer state (not for UI): per-lineage context high-water, so a
   * sub-agent's small prompts are never compared against the parent's large
   * ones. Same role as {@link AgentSession.metricState}.
   */
  contextState: Record<string, number>;
  /**
   * Internal reducer state (not for UI): per-tool context attribution — the
   * prompt size of the last request and the tools whose results it has not
   * yet consumed, per lineage, plus which lineage is currently running. See
   * {@link ./compaction!foldToolContext}.
   */
  toolContextState: {
    lineage?: string;
    byLineage: Record<
      string,
      { lastContext: number; pending: PendingToolContext[] }
    >;
  };
  /**
   * Points where the agent's context was replaced — see
   * {@link ./compaction}. Inferred from token-count discontinuities, so each
   * one carries a confidence. Everything on the timeline before a reset had
   * left the agent's context by the time it continued.
   */
  compactions: ContextReset[];
}

export interface AgentSession {
  id: string;
  agent: AgentKind;
  user?: string;
  organization?: string;
  terminal?: string;
  appVersion?: string;
  /**
   * Repository the session ran in, from an {@link REPOSITORY_EVENT} a
   * SessionStart hook emits. `path` is absent when the hook ran in `name` mode.
   */
  repository?: { name: string; path?: string };
  /**
   * The prompt the session worked on most recently. Kept here, not read off
   * `timeline`, which is ring-buffered and loses it in a long session.
   */
  latestPromptId?: string;
  /** When `latestPromptId` was last seen, so a late older event cannot replace it. */
  latestPromptAt?: number;
  firstSeen: number;
  lastSeen: number;
  /** Total events ever seen (drives stable event ids; survives timeline eviction). */
  eventCount: number;
  /**
   * Internal reducer state (not for UI): last-seen value per cumulative metric
   * series, so re-exported cumulative counters are differenced instead of summed.
   * Keyed by metric kind + datapoint attributes.
   */
  metricState: Record<string, number>;
  rollup: AgentSessionRollup;
  /** Ring-buffered raw interactions (newest last), bounded by the reducer caller. */
  timeline: AgentEvent[];
}

export type AgentSessionStore = Map<string, AgentSession>;
