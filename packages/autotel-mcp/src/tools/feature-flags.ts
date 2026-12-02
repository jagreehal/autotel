import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  compareFlagEvaluations,
  type FlagOutcome,
} from 'autotel-devtools/feature-flags';
import type { LogRecord } from '../types';
import type { TelemetryBackend } from '../backends/telemetry';
import { READ_ONLY, respondSafe, toLogSearchQuery } from './shared';
import { queryWindow, sampleAcrossWindow } from '../modules/window-sample';

/** Uses logs rather than the single flag projected onto span attributes. */
export function registerFeatureFlagTools(
  server: McpServer,
  backend: TelemetryBackend,
): void {
  server.registerTool(
    'compare_feature_flags',
    {
      description:
        'Compare feature flag decisions by flag key, service and variant or typed value, including boolean off and flags evaluated second on a span. Reads canonical feature_flag.evaluation logs and joins exact trace/span ids for error rate and p95 latency. Missing spans give unknown outcomes, never zero errors. Counts are sampled and correlation is not causation; inspect the evidence traces. Requires traces and logs.',
      annotations: READ_ONLY,
      inputSchema: z.object({
        serviceName: z.string().min(1).optional(),
        from: z.string().min(1).optional(),
        to: z.string().min(1).optional(),
        lookbackMinutes: z.coerce
          .number()
          .int()
          .positive()
          .max(7 * 24 * 60)
          .default(60),
      }),
    },
    async (input) =>
      respondSafe(async () => {
        return compareFeatureFlags(backend, input);
      }, 'compare_feature_flags'),
  );
}

export async function compareFeatureFlags(
  backend: Pick<TelemetryBackend, 'searchLogs' | 'getTrace'>,
  input: {
    serviceName?: string;
    from?: string;
    to?: string;
    lookbackMinutes?: number;
  },
) {
  const query = toLogSearchQuery(input);
  const { startMs, endMs } = queryWindow(query);
  const sample = await sampleAcrossWindow<LogRecord>(
    startMs,
    endMs,
    (log) =>
      JSON.stringify([
        log.timestampUnixMs,
        log.traceId,
        log.spanId,
        log.attributes,
      ]),
    (from, to, limit) =>
      backend.searchLogs({
        ...query,
        attributes: { 'event.name': 'feature_flag.evaluation' },
        startTimeUnixMs: from,
        endTimeUnixMs: to,
        limit,
      }),
  );
  const traceIds = [
    ...new Set(
      sample.items.flatMap((log) => (log.traceId ? [log.traceId] : [])),
    ),
  ];
  const outcomes: FlagOutcome[] = [];
  let incompleteTraces = 0;
  const bounded = traceIds.slice(0, 100);
  // Limit fan-out while keeping the query interactive.
  for (let start = 0; start < bounded.length; start += 10) {
    const traces = await Promise.all(
      bounded.slice(start, start + 10).map((id) => backend.getTrace(id)),
    );
    for (const trace of traces) {
      if (!trace || trace.truncated) incompleteTraces++;
      for (const span of trace?.spans ?? [])
        outcomes.push({
          traceId: span.traceId,
          spanId: span.spanId,
          durationMs: span.durationMs,
          failed: span.hasError,
        });
    }
  }
  return {
    source: 'sample',
    sampledEvaluations: sample.items.length,
    truncated:
      sample.capped || traceIds.length > bounded.length || incompleteTraces > 0,
    rows: compareFlagEvaluations(
      sample.items.map((log) => ({ ...log, service: log.serviceName })),
      outcomes,
    ),
    hint: 'Up to 250 evaluations per quarter of the window and 100 traces. Outcomes cover exact correlated spans only. Narrow the window for fuller coverage. Repeated decisions on one span do not multiply its outcomes; a span can appear under multiple answers if it changed its decision.',
  };
}
