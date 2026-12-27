import type { SpanRecord } from 'autotel-mcp';
import { expect, it, vi } from 'vitest';
import { parseAffected } from './security-advisories';
import {
  addRequests,
  findExposures,
  type InventoryReport,
} from './security-exposure';

it('does not attribute a patched replacement instance request to its stopped predecessor', async () => {
  const report = (
    instance: string,
    atMs: number,
    version: string,
  ): InventoryReport => ({
    service: 'api',
    serviceVersion: '1.0.0',
    instance,
    atMs,
    intervalMs: 10,
    coverage: 'modules',
    isPartial: false,
    packages: [{ name: 'lodash', version }],
  });
  // Rebuilding with patched dependencies need not change the app's version.
  const reports = [
    report('stopped', 100, '4.17.20'),
    report('replacement', 190, '4.17.21'),
  ];
  const request: SpanRecord = {
    traceId: 'patched-request',
    spanId: 'request',
    parentSpanId: null,
    serviceName: 'api',
    operationName: 'GET /orders',
    startTimeUnixMs: 195,
    durationMs: 1,
    statusCode: 'UNSET',
    hasError: false,
    tags: { 'span.kind': 'server', 'service.version': '1.0.0' },
  };
  const earlier: SpanRecord = {
    ...request,
    traceId: 'vulnerable-request',
    operationName: 'GET /basket',
    startTimeUnixMs: 95,
    durationMs: 10,
  };
  const backend = {
    searchTraces: vi.fn().mockResolvedValue({
      items: [{ traceId: request.traceId, spans: [request] }],
    }),
  };
  const window = { startMs: 0, endMs: 200 };
  const findings = findExposures(
    { reports, truncated: false },
    [parseAffected('lodash@<4.17.21')],
    window,
  );

  const result = await addRequests(backend, findings, reports, window);

  expect(result[0]).toMatchObject({ status: 'cleared', entryPoints: [] });
  expect(result[0]?.lastRequest).toBeUndefined();

  backend.searchTraces.mockResolvedValue({
    items: [request, earlier].map((span) => ({
      traceId: span.traceId,
      spans: [span],
    })),
  });
  const [both] = await addRequests(backend, findings, reports, window);
  expect(both?.entryPoints).toEqual([
    expect.objectContaining({ operation: 'GET /basket', requests: 1 }),
  ]);
});
