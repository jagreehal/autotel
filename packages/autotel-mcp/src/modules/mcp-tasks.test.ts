import { describe, expect, it } from 'vitest';
import type { SpanRecord, SpanSearchQuery, TagValue } from '../types';
import { sampleToolCalls } from './mcp-tasks';

function span(
  spanId: string,
  method: string,
  tags: Record<string, TagValue> = {},
): SpanRecord {
  return {
    traceId: 't',
    spanId,
    parentSpanId: null,
    operationName: method,
    serviceName: 'crm-mcp',
    startTimeUnixMs: 1000,
    durationMs: 20,
    statusCode: 'OK',
    hasError: false,
    tags: { 'mcp.method.name': method, ...tags },
  };
}

function backendWith(...spans: SpanRecord[]) {
  const queries: SpanSearchQuery[] = [];
  return {
    queries,
    searchSpans: async (query: SpanSearchQuery) => {
      queries.push(query);
      const items = spans.filter(
        (s) =>
          s.tags['mcp.method.name'] === query.tags?.['mcp.method.name'] &&
          s.startTimeUnixMs >= (query.startTimeUnixMs ?? 0) &&
          s.startTimeUnixMs < (query.endTimeUnixMs ?? Infinity),
      );
      return { items, totalCount: items.length };
    },
  };
}

const window = {
  service: 'crm-mcp',
  startTimeUnixMs: 0,
  endTimeUnixMs: 4000,
};

describe('sampleToolCalls', () => {
  it('reads the polls when a call ran as a task', async () => {
    const backend = backendWith(
      span('a', 'tools/call', { 'mcp.task.augmented': true }),
      span('b', 'tasks/get'),
    );
    const sample = await sampleToolCalls(backend, window);
    expect(sample.calls.map((s) => s.spanId)).toEqual(['a']);
    expect(sample.polls.map((s) => s.spanId)).toEqual(['b']);
    expect(sample.capped).toBe(false);
    // Datadog can allow as few as five span searches a minute.
    expect(backend.queries).toHaveLength(5);
    expect(backend.queries.at(-1)).toMatchObject(window);
  });

  it('skips that search when no call ran as a task', async () => {
    const backend = backendWith(
      span('a', 'tools/call'),
      span('b', 'tasks/get'),
    );
    const sample = await sampleToolCalls(backend, window);
    expect(sample.polls).toEqual([]);
    expect(backend.queries).toHaveLength(4);
  });
});
