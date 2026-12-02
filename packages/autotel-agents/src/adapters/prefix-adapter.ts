/**
 * Factory for "Claude-Code-shaped" agents. Claude Code, opencode and (soon)
 * Codex emit the *same* instrument and event names under different prefixes and
 * instrumentation scopes — opencode literally mirrors Claude Code's contract
 * with an `opencode.` prefix. So one parameterized adapter covers them all, and
 * a new agent is `createPrefixAdapter({ kind, prefix, scopeHint })`.
 */

import { readRequestBody, readResponseBody } from '../api-bodies';
import { bool, num, str } from '../attrs';
import { estimateCostUsd } from '../cost';
import { flagResponse } from '../flags';
import { callKind } from '../query-source';
import { mergeAttrs, readIdentity } from '../identity';
import { parseToolName } from '../mcp';
import {
  classifyTool,
  readSkillName,
  readSubAgentType,
} from '../tool-taxonomy';
import type {
  AgentEvent,
  AgentEventType,
  AgentRawEvent,
  Attributes,
  ToolRef,
  OtelMetricRecord,
} from '../types';
import type { AgentAdapter, AgentMetricKind, AgentMetricSignal } from './types';

export interface PrefixAdapterConfig {
  kind: AgentAdapter['kind'];
  /** e.g. `"claude_code."` or `"opencode."`. */
  prefix: string;
  /** Substring expected in the instrumentation scope name, e.g. `"claude_code"`. */
  scopeHint: string;
  /** Expected `service.name` resource value, e.g. `"claude-code"`. */
  serviceHint: string;
}

const EVENT_SUFFIXES = new Map<string, AgentEventType>([
  ['user_prompt', 'user_prompt'],
  ['api_request', 'api_request'],
  ['api_error', 'api_error'],
  ['api_refusal', 'api_refusal'],
  ['tool_result', 'tool_result'],
  ['tool_decision', 'tool_decision'],
  ['mcp_server_connection', 'mcp_connection'],
  ['plugin_loaded', 'plugin_loaded'],
  ['hook_execution_complete', 'hook_execution'],
  ['api_request_body', 'api_request_body'],
  ['api_response_body', 'api_response_body'],
  ['assistant_response', 'assistant_response'],
]);

/** Tool input kept for search: the path or command, not a whole file. */
const TOOL_INPUT_LIMIT = 1000;

/**
 * Event-name suffixes this adapter family models (drives the drift guard: an
 * agent event whose suffix is neither here nor on a per-agent "ignored" list is
 * an unhandled signal to triage). Prefix-shaped agents (Claude Code / opencode)
 * share these names.
 */
export const HANDLED_EVENT_NAMES: readonly string[] = [
  ...EVENT_SUFFIXES.keys(),
];

/** Compose a full ToolRef: MCP split + category + (defensive) sub-agent/skill id. */
export function buildToolRef(name: string, attrs: Attributes): ToolRef {
  const category = classifyTool(name);
  const ref: ToolRef = { ...parseToolName(name), category };
  if (category === 'subagent') {
    const subAgentType = readSubAgentType(attrs);
    if (subAgentType) ref.subAgentType = subAgentType;
  } else if (category === 'skill') {
    const skillName = readSkillName(attrs);
    if (skillName) ref.skillName = skillName;
  }
  return ref;
}

// Only the metric-only signals get a kind; overlapping metrics (token/cost/
// code_edit decision/session) fall through to 'other' and are not folded.
const METRIC_SUFFIXES = new Map<string, AgentMetricKind>([
  ['lines_of_code.count', 'lines_of_code'],
  ['commit.count', 'commit'],
  ['pull_request.count', 'pull_request'],
  ['active_time.total', 'active_time'],
]);

export function createPrefixAdapter(config: PrefixAdapterConfig): AgentAdapter {
  const { kind, prefix, scopeHint, serviceHint } = config;

  // Detection must rest on a POSITIVE agent signal — the metric/event name
  // prefix, the instrumentation scope, or the resource service.name. We never
  // match on a bare `event.name` like "api_request", because any application's
  // logs could carry that and would otherwise be misattributed as agent sessions.
  const scopeMatches = (scopeName?: string): boolean =>
    scopeName !== undefined && scopeName.includes(scopeHint);
  const serviceMatches = (resource: Attributes): boolean => {
    const service = str(resource, 'service.name');
    return service !== undefined && service.includes(serviceHint);
  };

  /** Suffix after the agent prefix, e.g. `"claude_code.api_request"` → `"api_request"`. */
  const suffixOf = (name: string): string =>
    name.startsWith(prefix) ? name.slice(prefix.length) : name;

  return {
    kind,

    matchesMetric(record: OtelMetricRecord): boolean {
      return (
        record.name.startsWith(prefix) ||
        scopeMatches(record.scope?.name) ||
        serviceMatches(record.resource)
      );
    },

    matchesEvent(record: AgentRawEvent): boolean {
      return (
        record.eventName.startsWith(prefix) ||
        scopeMatches(record.scope?.name) ||
        serviceMatches(record.resource)
      );
    },

    normalizeEvent(record: AgentRawEvent): AgentEvent | null {
      const attrs = mergeAttrs(record.resource, record.attributes);
      const rawName =
        suffixOf(record.eventName) ||
        str(attrs, 'event.name') ||
        record.eventName;
      const type = EVENT_SUFFIXES.get(rawName) ?? 'other';
      const sessionId = str(attrs, 'session.id');
      if (!sessionId) return null;

      const event: AgentEvent = {
        id: `${sessionId}:0`, // real id assigned by the reducer (uses session.eventCount)
        sessionId,
        agent: kind,
        type,
        rawEventName: rawName,
        timestamp: record.timestamp,
        model: str(attrs, 'model'),
        promptId: str(attrs, 'prompt.id'),
        attributes: record.attributes,
      };

      // Attribution rides on every request-shaped event: what drove the call,
      // and how it was run. Reading it once here keeps the per-case blocks to
      // the fields that genuinely differ between them.
      if (
        type === 'api_request' ||
        type === 'api_error' ||
        type === 'api_refusal'
      ) {
        event.effort = str(attrs, 'effort');
        event.speed = str(attrs, 'speed');
        event.agentName = str(attrs, 'agent.name');
        event.skillName = str(attrs, 'skill.name');
      }

      switch (type) {
        case 'api_request': {
          event.inputTokens = num(attrs, 'input_tokens');
          event.outputTokens = num(attrs, 'output_tokens');
          event.cacheReadTokens = num(attrs, 'cache_read_tokens');
          // `query_source` separates the main conversation from sub-agent and
          // SDK-issued queries — independent contexts whose prompt sizes are
          // not comparable.
          event.contextLineageId = str(attrs, 'query_source');
          event.callKind = callKind(event.contextLineageId);
          // Only set when an adapter says so. Absent means these counts came
          // off the wire, which is what every agent reports today.
          event.tokenSource =
            str(attrs, 'token_source') === 'estimated'
              ? 'estimated'
              : undefined;
          event.cacheCreationTokens = num(attrs, 'cache_creation_tokens');
          event.durationMs = num(attrs, 'duration_ms');
          event.requestId = str(attrs, 'request_id');
          const reported = num(attrs, 'cost_usd', 'cost');
          if (reported === undefined) {
            const estimated = estimateCostUsd(
              event.model,
              event.inputTokens,
              event.outputTokens,
            );
            if (estimated !== undefined) {
              event.costUsd = estimated;
              event.costSource = 'estimated';
            }
          } else {
            event.costUsd = reported;
            event.costSource = 'reported';
          }
          break;
        }
        case 'api_refusal': {
          event.durationMs = num(attrs, 'duration_ms');
          break;
        }
        case 'api_request_body': {
          event.requestBodyId = str(attrs, 'request_body_id');
          Object.assign(event, readRequestBody(attrs));
          break;
        }
        case 'api_response_body': {
          event.requestBodyId = str(attrs, 'request_body_id');
          event.requestId = str(attrs, 'request_id');
          Object.assign(event, readResponseBody(attrs));
          break;
        }
        case 'api_error': {
          event.errorMessage = str(attrs, 'error', 'error.message', 'message');
          event.statusCode = num(
            attrs,
            'status_code',
            'http.response.status_code',
            'http.status_code',
          );
          event.durationMs = num(attrs, 'duration_ms');
          break;
        }
        case 'tool_result': {
          const toolName = str(attrs, 'tool_name', 'name', 'tool');
          if (toolName) event.tool = buildToolRef(toolName, attrs);
          event.success = bool(attrs, 'success');
          event.durationMs = num(attrs, 'duration_ms');
          event.resultBytes = num(attrs, 'tool_result_size_bytes');
          event.toolInput = str(attrs, 'tool_input')?.slice(
            0,
            TOOL_INPUT_LIMIT,
          );
          event.errorMessage = str(attrs, 'error');
          const decision = str(attrs, 'decision');
          if (decision === 'accept' || decision === 'reject')
            event.decision = decision;
          break;
        }
        case 'tool_decision': {
          const toolName = str(attrs, 'tool_name', 'name', 'tool');
          if (toolName) event.tool = buildToolRef(toolName, attrs);
          const decision = str(attrs, 'decision');
          if (decision === 'accept' || decision === 'reject')
            event.decision = decision;
          break;
        }
        case 'assistant_response': {
          event.responseLength = num(attrs, 'response_length');
          event.requestId = str(attrs, 'request_id');
          event.contextLineageId = str(attrs, 'query_source');
          event.callKind = callKind(event.contextLineageId);
          const text = str(attrs, 'response');
          // Claude Code sends the placeholder when response capture is off.
          if (text && text !== '<REDACTED>') {
            event.responseText = text;
            event.flags = flagResponse(text);
          }
          break;
        }
        case 'user_prompt': {
          event.promptLength = num(attrs, 'prompt_length', 'prompt.length');
          const text = str(attrs, 'prompt');
          if (text) event.promptText = text;
          break;
        }
        case 'mcp_connection': {
          event.mcpServerName = str(attrs, 'server_name', 'name');
          event.mcpTransport = str(attrs, 'transport_type', 'transport');
          event.mcpStatus = str(attrs, 'status');
          event.durationMs = num(attrs, 'duration_ms');
          break;
        }
        case 'plugin_loaded': {
          event.pluginName = str(attrs, 'plugin.name', 'plugin_name', 'name');
          event.pluginVersion = str(attrs, 'plugin.version', 'plugin_version');
          break;
        }
        case 'hook_execution': {
          event.hookName = str(attrs, 'hook_event', 'hook_name', 'name');
          event.hookSuccess = num(attrs, 'num_success');
          event.hookBlocked = num(attrs, 'num_blocking');
          event.hookErrored = num(attrs, 'num_non_blocking_error');
          event.hookCancelled = num(attrs, 'num_cancelled');
          break;
        }
        default: {
          break;
        }
      }

      return event;
    },

    normalizeMetric(record: OtelMetricRecord): AgentMetricSignal[] {
      const kindOfMetric =
        METRIC_SUFFIXES.get(suffixOf(record.name)) ?? 'other';
      return record.dataPoints.map((point) => {
        const attrs = mergeAttrs(record.resource, point.attributes);
        return {
          agent: kind,
          sessionId: str(attrs, 'session.id'),
          identity: readIdentity(attrs),
          kind: kindOfMetric,
          value: point.value,
          temporality: record.temporality,
          timestamp: point.timestamp,
          attributes: point.attributes,
        } satisfies AgentMetricSignal;
      });
    },
  };
}
