import type { SpanRecord } from 'autotel-mcp';
import { expect, it, vi } from 'vitest';
import { findNewDestinations } from './security-destinations';

it('does not treat an earlier inbound request as an outbound destination call', async () => {
  const host = 'api.example.com';
  const recent: SpanRecord = {
    traceId: 'outbound',
    spanId: 'client',
    parentSpanId: null,
    operationName: 'GET',
    serviceName: 'api',
    startTimeUnixMs: 200,
    durationMs: 1,
    statusCode: 'UNSET',
    hasError: false,
    tags: { 'server.address': host, 'span.kind': 'client' },
  };
  const inbound: SpanRecord = {
    ...recent,
    traceId: 'inbound',
    spanId: 'server',
    startTimeUnixMs: 50,
    tags: { 'server.address': host, 'span.kind': 'server' },
  };
  const searchSpans = vi
    .fn()
    .mockResolvedValueOnce({ items: [recent], totalCount: 1 })
    .mockResolvedValueOnce({ items: [inbound], totalCount: 1 });
  const backend = { searchSpans };

  const result = await findNewDestinations(backend, {
    startMs: 100,
    endMs: 300,
    baselineStartMs: 0,
    limit: 100,
    maxChecks: 50,
  });

  expect(result.newDestinations).toEqual([
    expect.objectContaining({ service: 'api', host, calls: 1 }),
  ]);
});

it('leaves a host unchecked when only inbound requests fit in the search', async () => {
  const tags = { 'server.address': 'api.example.com' };
  const call: SpanRecord = {
    traceId: 't',
    spanId: 's',
    parentSpanId: null,
    operationName: 'GET',
    serviceName: 'api',
    startTimeUnixMs: 200,
    durationMs: 1,
    statusCode: 'UNSET',
    hasError: false,
    tags: { ...tags, 'span.kind': 'client' },
  };
  const inbound = {
    ...call,
    startTimeUnixMs: 50,
    tags: { ...tags, 'span.kind': 'server' },
  };
  const searchSpans = vi
    .fn()
    .mockResolvedValueOnce({ items: [call], totalCount: 1 })
    .mockResolvedValueOnce({ items: [inbound, inbound], totalCount: 9 });
  const backend = { searchSpans };

  const result = await findNewDestinations(backend, {
    startMs: 100,
    endMs: 300,
    baselineStartMs: 0,
    limit: 2,
    maxChecks: 50,
  });

  expect(result).toMatchObject({
    newDestinations: [],
    checked: 0,
    unchecked: 1,
  });
});
