/**
 * autotel-agents — browser-safe domain layer for observing coding agents.
 *
 * The devtools server decodes OTLP (JSON/protobuf) into `OtelMetricRecord` /
 * `AgentRawEvent`, calls `ingestMetricRecord` / `ingestEventRecord` against a
 * `Map` it owns, and broadcasts the resulting `AgentSession`s to the widget.
 *
 * This package has no I/O and no `node:*` imports (enforced by
 * eslint-plugin-no-server-imports), so the widget can import it directly.
 */

export type {
  AttrValue,
  Attributes,
  OtelScope,
  OtelDataPoint,
  OtelMetricRecord,
  MetricTemporality,
  AgentRawEvent,
  AgentKind,
  AgentEventType,
  ToolDecision,
  ToolRef,
  CostSource,
  AgentEvent,
  ToolUsage,
  UsageBreakdown,
  AccountingStatus,
  McpConnectionInfo,
  PluginInfo,
  HookStats,
  AgentSessionRollup,
  AgentSession,
  AgentSessionStore,
  ContextBlock,
  RequestContents,
} from './types';

export type {
  AgentAdapter,
  AgentMetricSignal,
  AgentMetricKind,
  SessionIdentity,
} from './adapters/types';

export {
  adapters,
  detectAdapterForMetric,
  detectAdapterForEvent,
  isAgentMetric,
  isAgentEvent,
} from './adapters/registry';
export {
  createPrefixAdapter,
  HANDLED_EVENT_NAMES,
} from './adapters/prefix-adapter';
export {
  claudeCodeAdapter,
  CLAUDE_CODE_EVENT_CONTRACT,
  CLAUDE_CODE_KNOWN_EVENT_NAMES,
} from './adapters/claude-code';
export { opencodeAdapter } from './adapters/opencode';
export { codexAdapter } from './adapters/codex';

export {
  DEFAULT_TIMELINE_LIMIT,
  foldEvent,
  foldMetricSignal,
  ingestEventRecord,
  ingestMetricRecord,
  ingestAgentEvents,
  ingestAgentMetrics,
  summarizeSessions,
  accountingStatus,
  REPOSITORY_EVENT,
  AGENT_KINDS,
} from './reduce';
export type { IngestOptions, AgentAggregate } from './reduce';

export { usageReport, filterSessions } from './usage';
export { searchSessions } from './search';
export type {
  SessionSearchFilter,
  SessionSearchReport,
  SessionSearchResult,
  SearchHit,
  FailedToolCall,
  FlaggedReply,
} from './search';
export { flagResponse, FLAG_CATEGORIES, FLAG_ADVICE } from './flags';
export type { FlagCategory, ResponseFlag } from './flags';
export { callKind } from './query-source';
export type { CallKind } from './query-source';
export { addedContext, requestChanges, CONTEXT_TEXT_LIMIT } from './api-bodies';
export type {
  UsageFilter,
  UsageReport,
  SessionUsage,
  UsageCompleteness,
} from './usage';
export { parseToolName, isMcpTool } from './mcp';
export type { ParsedToolName } from './mcp';
export {
  classifyTool,
  readSubAgentType,
  readSkillName,
  TOOL_CATEGORIES,
} from './tool-taxonomy';
export type { ToolCategory } from './tool-taxonomy';
export { estimateCostUsd } from './cost';
export {
  contextTokens,
  foldContextReset,
  postCompactionRegression,
} from './compaction';
export type { ContextReset, PostCompactionRegression } from './compaction';
export { readIdentity, mergeAttrs } from './identity';
