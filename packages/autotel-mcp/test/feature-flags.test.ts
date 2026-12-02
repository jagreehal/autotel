/* oxlint-disable unicorn/no-null -- Backend wire contracts use null for absent traces, parents and unknown outcomes. */
import { expect, it, vi } from 'vitest';
import { compareFeatureFlags } from '../src/tools/feature-flags';
import type { LogRecord, TraceRecord } from '../src/types';

it('joins a second flag and boolean off to the exact span with bounded trace reads', async () => {
  const logs: LogRecord[] = ['a', 'b'].map((key) => ({
    body: 'feature_flag.evaluation',
    timestampUnixMs: 1000,
    severityText: 'INFO',
    serviceName: 'api',
    traceId: 't',
    spanId: 's',
    attributes: {
      'event.name': 'feature_flag.evaluation',
      'feature_flag.key': key,
      'feature_flag.result.value': false,
    },
  }));
  const trace: TraceRecord = {
    traceId: 't',
    spans: [
      {
        traceId: 't',
        spanId: 's',
        parentSpanId: null,
        operationName: 'checkout',
        serviceName: 'api',
        startTimeUnixMs: 1000,
        durationMs: 45,
        hasError: true,
        statusCode: 'ERROR',
        tags: {},
      },
    ],
  };
  const backend = {
    searchLogs: vi.fn(async () => ({ items: logs, totalCount: 2 })),
    getTrace: vi.fn(async () => trace),
  };
  const result = await compareFeatureFlags(backend, {
    from: new Date(0).toISOString(),
    to: new Date(4000).toISOString(),
  });
  expect(backend.getTrace).toHaveBeenCalledExactlyOnceWith('t');
  expect(result.rows.find((row) => row.key === 'b')).toMatchObject({
    value: false,
    evaluations: 1,
    spans: 1,
    errorRate: 1,
    p95Ms: 45,
  });
  expect(result.source).toBe('sample');
});

it('does not report missing span outcomes as zero errors', async () => {
  const result = await compareFeatureFlags(
    {
      searchLogs: async () => ({
        items: [
          {
            body: 'feature_flag.evaluation',
            timestampUnixMs: 1,
            severityText: 'INFO',
            traceId: 'missing',
            spanId: 's',
            attributes: {
              'feature_flag.key': 'a',
              'feature_flag.result.value': true,
            },
          },
        ],
        totalCount: 1,
      }),
      getTrace: async () => null,
    },
    {},
  );
  expect(result.rows[0]).toMatchObject({
    spans: 0,
    errorRate: null,
    p95Ms: null,
  });
  expect(result.truncated).toBe(true);
});
