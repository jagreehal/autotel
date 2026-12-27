/* oxlint-disable anti-slop/no-module-mocking, anti-slop/no-unknown-returns, anti-slop/no-chained-type-assertions, anti-slop/require-safety-comment-for-type-assertion -- the command builds its own backend; this replaces it with one that records the log search. */
import type { TelemetryBackend } from 'autotel-mcp';
import { expect, it, vi } from 'vitest';
import type { InvestigateFlags } from './runtime';
import { runSecurityInvestigate } from './security';

const backend = vi.hoisted(() => ({
  capabilities: () => ({ logs: 'available' }),
  getTrace: vi.fn().mockResolvedValue({ traceId: 'yesterday', spans: [] }),
  searchLogs: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock('./runtime', () => ({
  runInvestigate: async (
    _name: string,
    _flags: InvestigateFlags,
    fn: (backend: TelemetryBackend) => Promise<unknown>,
  ) => {
    await fn(backend as unknown as TelemetryBackend);
  },
}));

it('passes the historical incident window to the log search', async () => {
  const from = '2026-01-01T10:00:00.000Z';
  const to = '2026-01-01T11:00:00.000Z';
  await runSecurityInvestigate({ traceId: 'yesterday', from, to });

  expect(backend.searchLogs).toHaveBeenCalledWith(
    expect.objectContaining({
      traceId: 'yesterday',
      startTimeUnixMs: Date.parse(from),
      endTimeUnixMs: Date.parse(to),
    }),
  );
});

it('covers an old trace that was named without a window', async () => {
  const startTimeUnixMs = Date.parse('2026-01-01T10:00:00.000Z');
  backend.getTrace.mockResolvedValueOnce({
    traceId: 'old',
    spans: [
      {
        traceId: 'old',
        spanId: 's',
        parentSpanId: null,
        operationName: 'GET',
        serviceName: 'api',
        startTimeUnixMs,
        durationMs: 5,
        statusCode: 'ERROR',
        hasError: true,
        tags: {},
      },
    ],
  });
  await runSecurityInvestigate({ traceId: 'old' });

  expect(backend.searchLogs).toHaveBeenLastCalledWith(
    expect.objectContaining({ traceId: 'old', startTimeUnixMs }),
  );
});
