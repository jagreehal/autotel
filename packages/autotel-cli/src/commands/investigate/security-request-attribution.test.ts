import type { SpanRecord } from 'autotel-mcp';
import { expect, it, vi } from 'vitest';
import { parseAffected } from './security-advisories';
import {
  addRequests,
  findExposures,
  type InventoryReport,
} from './security-exposure';

it('does not attribute requests to a package loaded later in that service version', async () => {
  const report = (
    instance: string,
    serviceVersion: string,
    atMs: number,
    vulnerable: boolean,
  ): InventoryReport => ({
    service: 'api',
    instance,
    serviceVersion,
    atMs,
    intervalMs: 1000,
    coverage: 'modules',
    isPartial: false,
    packages: vulnerable ? [{ name: 'lodash', version: '4.17.20' }] : [],
  });
  const reports = [
    report('old', '1', 100, true),
    report('new', '2', 100, false),
    report('new', '2', 200, false),
    // A lazy import loads lodash only after the request has finished.
    report('new', '2', 300, true),
  ];
  const request: SpanRecord = {
    traceId: 'before-import',
    spanId: 'request',
    parentSpanId: null,
    serviceName: 'api',
    operationName: 'GET /health',
    startTimeUnixMs: 150,
    durationMs: 1,
    statusCode: 'UNSET',
    hasError: false,
    tags: { 'span.kind': 'server', 'service.version': '2' },
  };
  const backend = {
    searchTraces: vi.fn().mockResolvedValue({
      items: [{ traceId: request.traceId, spans: [request] }],
    }),
  };
  const window = { startMs: 0, endMs: 400 };
  const findings = findExposures(
    { reports, truncated: false },
    [parseAffected('lodash@<4.17.21')],
    window,
  );

  const result = await addRequests(backend, findings, reports, window);

  expect(result[0]).toMatchObject({ status: 'running', entryPoints: [] });
});
