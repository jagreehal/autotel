/**
 * Sample agent sessions for stories + component tests, built through the real
 * `autotel-agents` reducers so the shapes (rollups, tool categories, MCP split,
 * sub-agents/skills) match production exactly. Imported only by stories/tests,
 * so it never ships in the widget bundle.
 */
import {
  ingestAgentEvents,
  ingestAgentMetrics,
  type AgentRawEvent,
  type AgentSession,
  type AgentSessionStore,
  type OtelMetricRecord,
} from 'autotel-agents';
import type { SpanAttributes } from '../../types.js';

const SCOPE = { name: 'com.anthropic.claude_code' };
const RESOURCE = { 'service.name': 'claude-code' };

function event(
  sessionId: string,
  eventName: string,
  timestamp: number,
  attributes: SpanAttributes,
): AgentRawEvent {
  return {
    eventName,
    timestamp,
    attributes: {
      'session.id': sessionId,
      'terminal.type': 'vscode',
      'app.version': '1.2.3',
      ...attributes,
    },
    resource: RESOURCE,
    scope: SCOPE,
  };
}

function linesMetric(
  sessionId: string,
  added: number,
  removed: number,
): OtelMetricRecord {
  return {
    name: 'claude_code.lines_of_code.count',
    unit: 'count',
    dataPoints: [
      {
        value: added,
        timestamp: 1000,
        attributes: { 'session.id': sessionId, type: 'added' },
      },
      {
        value: removed,
        timestamp: 1000,
        attributes: { 'session.id': sessionId, type: 'removed' },
      },
    ],
    resource: RESOURCE,
    scope: SCOPE,
  };
}

export function sampleAgentSessions(): AgentSession[] {
  const store: AgentSessionStore = new Map();
  let t = 1_700_000_000_000;
  const tick = () => (t += 1500);

  // ── Light session first, so the rich session below is the most recently
  //    active and therefore selected by default in the UI. ──
  const b = 'sess-quick-fix';
  ingestAgentEvents(store, [
    event(b, 'user_prompt', tick(), { prompt_length: 60 }),
    event(b, 'api_request', tick(), {
      model: 'claude-haiku-4',
      cost_usd: 0.0008,
      input_tokens: 1200,
      output_tokens: 300,
      duration_ms: 600,
    }),
    event(b, 'tool_result', tick(), {
      tool_name: 'Grep',
      success: 'true',
      duration_ms: 25,
    }),
  ]);

  // ── Long session that outgrew its context window and was compacted. The
  //    drop is in the token counts: a 120k prompt becomes a 15k summary, and
  //    everything before it left the agent's context. ──
  const c = 'sess-long-refactor';
  const request = (
    input: number,
    cacheRead: number,
    cacheCreation: number,
  ): SpanAttributes => ({
    model: 'claude-sonnet-4-6',
    cost_usd: 0.09,
    input_tokens: input,
    output_tokens: 900,
    cache_read_tokens: cacheRead,
    cache_creation_tokens: cacheCreation,
    duration_ms: 3100,
  });
  ingestAgentEvents(store, [
    event(c, 'user_prompt', tick(), { prompt_length: 180 }),
    event(c, 'api_request', tick(), request(2, 0, 60_000)),
    event(c, 'api_request', tick(), request(2, 60_000, 60_000)),
    event(c, 'tool_result', tick(), {
      tool_name: 'Read',
      success: 'true',
      duration_ms: 40,
    }),
    // The compaction: cached prefix abandoned, a summary written in its place.
    event(c, 'api_request', tick(), request(2, 0, 15_000)),
    event(c, 'api_request', tick(), request(2, 15_000, 3_000)),
  ]);

  // ── Rich session: prompts, model calls, sub-agent, skill, MCP, reject, error ──
  const a = 'sess-feature-build';
  ingestAgentEvents(store, [
    event(a, 'user_prompt', tick(), { prompt_length: 240 }),
    event(a, 'api_request', tick(), {
      model: 'claude-sonnet-4-6',
      cost_usd: 0.0123,
      input_tokens: 12000,
      output_tokens: 3400,
      cache_read_tokens: 800,
      duration_ms: 2200,
    }),
    event(a, 'tool_result', tick(), {
      tool_name: 'Read',
      success: 'true',
      duration_ms: 40,
    }),
    event(a, 'tool_result', tick(), {
      tool_name: 'Edit',
      success: 'true',
      decision: 'accept',
      duration_ms: 60,
    }),
    event(a, 'tool_result', tick(), {
      tool_name: 'Task',
      success: 'true',
      subagent_type: 'Explore',
      duration_ms: 8000,
    }),
    event(a, 'tool_result', tick(), {
      tool_name: 'Skill',
      success: 'true',
      skill: 'tdd',
      duration_ms: 120,
    }),
    event(a, 'tool_result', tick(), {
      tool_name: 'mcp__github__create_issue',
      success: 'true',
      duration_ms: 350,
    }),
    event(a, 'tool_decision', tick(), {
      tool_name: 'Bash',
      decision: 'reject',
    }),
    event(a, 'api_request', tick(), {
      model: 'claude-opus-4',
      cost_usd: 0.21,
      input_tokens: 28000,
      output_tokens: 5200,
      duration_ms: 4100,
      request_id: 'req-opus-1',
    }),
    // With --log-api-bodies: the response body says why the model stopped.
    event(a, 'api_request_body', tick(), {
      body_length: 100_140,
      body_truncated: 'true',
      request_body_id: 'body-opus-1',
    }),
    event(a, 'api_response_body', tick(), {
      request_id: 'req-opus-1',
      request_body_id: 'body-opus-1',
      body: JSON.stringify({
        stop_reason: 'max_tokens',
        content: [{ type: 'text', text: '' }],
        usage: {
          output_tokens_details: { thinking_tokens: 1800 },
          service_tier: 'standard',
          cache_creation: {
            ephemeral_1h_input_tokens: 19_663,
            ephemeral_5m_input_tokens: 0,
          },
        },
      }),
    }),
    event(a, 'api_error', tick(), {
      model: 'claude-opus-4',
      status_code: 529,
      error: 'overloaded',
      duration_ms: 800,
    }),
    // Runtime environment: an MCP server connecting, a plugin loading, hooks firing.
    event(a, 'mcp_server_connection', tick(), {
      server_name: 'plugin:context7:context7',
      transport_type: 'stdio',
      status: 'connected',
      duration_ms: 1373,
    }),
    event(a, 'plugin_loaded', tick(), {
      'plugin.name': 'context7',
      'plugin.version': '1.2.0',
    }),
    event(a, 'hook_execution_complete', tick(), {
      hook_event: 'PreToolUse',
      num_success: 3,
      num_blocking: 1,
    }),
    // A whole request body: what it added after the model's last reply.
    event(a, 'api_request_body', tick(), {
      body_length: 900,
      request_body_id: 'body-sonnet-2',
      body: JSON.stringify({
        system: [{ type: 'text', text: 'You are Claude Code.' }],
        tools: [{ name: 'Read' }, { name: 'Edit' }],
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'toolu_1',
                content: 'FAIL src/retry.test.ts',
                is_error: true,
              },
              {
                type: 'text',
                text: '<system-reminder>\nsrc/retry.ts was modified\n</system-reminder>',
              },
            ],
          },
        ],
      }),
    }),
    event(a, 'api_response_body', tick(), {
      request_id: 'req-sonnet-2',
      request_body_id: 'body-sonnet-2',
      body: JSON.stringify({ stop_reason: 'end_turn', content: [] }),
    }),
    event(a, 'api_request', tick(), {
      model: 'claude-sonnet-4-6',
      cost_usd: 0.004,
      input_tokens: 300,
      output_tokens: 80,
      request_id: 'req-sonnet-2',
      query_source: 'repl_main_thread',
    }),
    // A side call: Claude Code naming the session, not answering a prompt.
    event(a, 'api_request', tick(), {
      model: 'claude-haiku-4',
      cost_usd: 0.0004,
      input_tokens: 400,
      output_tokens: 12,
      query_source: 'generate_session_title',
    }),
    // A reply that claims success with no command run for its prompt.
    event(a, 'assistant_response', tick(), {
      'prompt.id': 'prompt-fixed',
      response_length: 41,
      response: 'Fixed the retry. Everything works now.',
    }),
  ]);
  ingestAgentMetrics(store, [linesMetric(a, 86, 14)]);

  return [...store.values()];
}
