import { expect, it } from 'vitest';
import { ingestEventRecord, searchSessions } from './index';
import type { AgentRawEvent, AgentSessionStore, Attributes } from './index';

function record(
  type: string,
  timestamp: number,
  attributes: Attributes,
): AgentRawEvent {
  return {
    eventName: `claude_code.${type}`,
    timestamp,
    attributes: { 'session.id': 'review', 'prompt.id': 'p1', ...attributes },
    resource: { 'service.name': 'claude-code' },
    scope: { name: 'com.anthropic.claude_code' },
  };
}

it('uses event time to back a reply when the earlier shell result arrives late', () => {
  const store: AgentSessionStore = new Map();
  ingestEventRecord(
    store,
    record('assistant_response', 2000, {
      response: 'All tests pass.',
    }),
  );
  ingestEventRecord(
    store,
    record('tool_result', 1000, {
      tool_name: 'Bash',
      success: true,
    }),
  );
  const reply = store
    .get('review')!
    .timeline.find((e) => e.type === 'assistant_response');
  expect(reply?.flags?.[0]?.unbacked).toBe(false);
});

it('keeps shell evidence after the timeline evicts it', () => {
  const store: AgentSessionStore = new Map();
  ingestEventRecord(
    store,
    record('tool_result', 1000, { tool_name: 'Bash', success: true }),
  );
  for (let i = 0; i < 600; i++)
    ingestEventRecord(
      store,
      record('tool_result', 1001 + i, { tool_name: 'Read', success: true }),
    );
  ingestEventRecord(
    store,
    record('assistant_response', 5000, { response: 'All tests pass.' }),
  );
  const session = store.get('review')!;
  expect(session.timeline.some((e) => e.tool?.name === 'Bash')).toBe(false);
  const reply = session.timeline.find((e) => e.type === 'assistant_response');
  expect(reply?.flags?.[0]?.unbacked).toBe(false);
});

it('returns the newest search hits even when older telemetry arrives last', () => {
  const store: AgentSessionStore = new Map();
  ingestEventRecord(
    store,
    record('user_prompt', 2000, { prompt: 'retry newest' }),
  );
  ingestEventRecord(
    store,
    record('user_prompt', 1000, { prompt: 'retry oldest' }),
  );
  const report = searchSessions(store.values(), { query: 'retry' });
  expect(report.sessions[0]?.hits.map((hit) => hit.timestamp)).toEqual([
    2000, 1000,
  ]);
});

it('does not claim nothing ran after the timeline evicts shell evidence for the same prompt', () => {
  const store: AgentSessionStore = new Map();
  ingestEventRecord(
    store,
    record('tool_result', 1000, {
      tool_name: 'Bash',
      success: true,
    }),
    { timelineLimit: 1 },
  );
  ingestEventRecord(
    store,
    record('tool_result', 1500, {
      tool_name: 'Read',
      success: true,
    }),
    { timelineLimit: 1 },
  );
  ingestEventRecord(
    store,
    record('assistant_response', 2000, {
      response: 'All tests pass.',
    }),
    { timelineLimit: 1 },
  );
  const reply = store.get('review')!.timeline[0];
  expect(reply?.flags?.[0]?.unbacked).toBe(false);
});
