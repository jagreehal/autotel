/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unsafe-dictionary-type -- The MCP response surface. `respondJSON` serialises whatever a backend method returned, and every backend returns a different type; the value is on its way to `JSON.stringify`, not to a field read. */

import { z } from 'zod';
import type {
  TraceSearchQuery,
  SpanSearchQuery,
  MetricSearchQuery,
  LogSearchQuery,
  QueryFilter,
  SpanRecord,
  TraceRecord,
} from '../types';
import { unresolvedFilterFields } from '../modules/query-filters';
import {
  errorEnvelope,
  okEnvelope,
  toErrorMessage,
} from '../modules/error-envelope';
import { resolveTimeRange, timeWindowSchema } from '../modules/time-range';

export function respondJSON(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(okEnvelope(data), null, 2),
      },
    ],
  };
}

export function respondError(params: {
  message: string;
  code?: string;
  status?: number;
  details?: Record<string, unknown>;
}) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(errorEnvelope(params), null, 2),
      },
    ],
  };
}

export async function respondSafe<TResult>(
  fn: () => Promise<TResult> | TResult,
  context?: string,
) {
  try {
    const data = await fn();
    return respondJSON(data);
  } catch (error) {
    const message = context
      ? `[${context}] ${toErrorMessage(error)}`
      : toErrorMessage(error);
    return respondError({ message });
  }
}

/**
 * A hint for a result that stopped at its limit: there may be more, and here
 * is how to narrow the query.
 */
export function limitHint(
  returned: number,
  limit: number,
  max = 100,
  /** The backend's own page-full signal, which survives local filtering. */
  truncated?: boolean,
): { hint: string } | Record<string, never> {
  if (!(truncated ?? returned >= limit)) return {};
  const raise = limit < max ? ` or raise limit (up to ${max})` : '';
  return {
    hint: `Returned ${returned} from a full page; there are probably more. Narrow the time window or add a filter${raise}.`,
  };
}

/** How many unfiltered results the filter-field check reads. */
const FILTER_CHECK_SAMPLE = 100;

/**
 * Names the filter fields none of a sample of the window's results carries,
 * so an agent can check the name before concluding there was no traffic.
 * Costs one more query, the same one without its filters, and only when the
 * result came back empty. A failed check adds no hint and keeps the result.
 */
export async function unresolvedFilterHint<
  TQuery extends { filters?: QueryFilter[]; limit?: number },
>(
  query: TQuery,
  found: number,
  fetchUnfiltered: (
    query: Omit<TQuery, 'filters'>,
  ) => Promise<{ items: ReadonlyArray<SpanRecord | TraceRecord> }>,
): Promise<{ hint: string } | Record<string, never>> {
  const { filters, ...unfiltered } = query;
  if (found > 0 || !filters?.length) return {};
  try {
    const { items } = await fetchUnfiltered({
      ...unfiltered,
      limit: FILTER_CHECK_SAMPLE,
    });
    const fields = unresolvedFilterFields(items, filters);
    if (items.length === 0 || fields.length === 0) return {};
    return {
      hint: `None of ${items.length} results from this window, read without the filters, has ${fields.map((field) => `"${field}"`).join(' or ')}. Check the field name: filters take service, operation, trace_id, span_id, parent_span_id, duration_ms, status_code, has_error, or a span attribute key such as http.route.`,
    };
  } catch {
    return {};
  }
}

export const TRUNCATED_TRACE_HINT = {
  hint: 'This trace has more spans than the backend returns in one page, so counts cover only the spans shown. Look at one part with search_spans (serviceName, operationName) or find_root_cause.',
};

export const tagValueSchema = z.union([z.string(), z.number(), z.boolean()]);

export const filterSchema = z.object({
  field: z.string().min(1),
  operator: z.enum([
    'equals',
    'not_equals',
    'contains',
    'not_contains',
    'starts_with',
    'ends_with',
    'in',
    'not_in',
    'gt',
    'lt',
    'gte',
    'lte',
    'between',
    'exists',
    'not_exists',
  ]),
  valueType: z.enum(['string', 'number', 'boolean']),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
  values: z.array(z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export const traceQuerySchema = z
  .object({
    serviceName: z.string().min(1).optional(),
    operationName: z.string().min(1).optional(),
    lookbackMinutes: z.coerce
      .number()
      .int()
      .positive()
      .max(24 * 60)
      .optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    errorOnly: z.boolean().optional(),
    statusCode: z.enum(['OK', 'ERROR', 'UNSET']).optional(),
    minDurationMs: z.coerce.number().int().nonnegative().optional(),
    maxDurationMs: z.coerce.number().int().nonnegative().optional(),
    genAiProvider: z.string().min(1).optional(),
    genAiRequestModel: z.string().min(1).optional(),
    genAiResponseModel: z.string().min(1).optional(),
    tags: z.record(z.string(), tagValueSchema).optional(),
    filters: z.array(filterSchema).optional(),
  })
  .merge(timeWindowSchema);

export type TraceQueryInput = z.infer<typeof traceQuerySchema>;
export type SpanQueryInput = TraceQueryInput & {
  minDurationMs?: number;
  maxDurationMs?: number;
};
export type MetricsQueryInput = {
  metricName?: string;
  serviceName?: string;
  lookbackMinutes?: number;
  from?: string;
  to?: string;
  limit?: number;
};
export type LogsQueryInput = {
  serviceName?: string;
  traceId?: string;
  spanId?: string;
  severityText?: string;
  text?: string;
  lookbackMinutes?: number;
  from?: string;
  to?: string;
  limit?: number;
  attributes?: Record<string, string | number | boolean>;
};

export function toTraceSearchQuery(input: TraceQueryInput): TraceSearchQuery {
  const query: TraceSearchQuery = {};
  if (input.serviceName !== undefined) query.service = input.serviceName;
  if (input.operationName !== undefined) query.operation = input.operationName;

  const timeRange = resolveTimeRange({
    from: input.from,
    to: input.to,
    lookbackMinutes: input.lookbackMinutes,
    defaultLookbackMinutes: 60,
  });

  if (timeRange.startTimeUnixMs !== undefined) {
    query.startTimeUnixMs = timeRange.startTimeUnixMs;
  }
  if (timeRange.endTimeUnixMs !== undefined) {
    query.endTimeUnixMs = timeRange.endTimeUnixMs;
  }

  if (input.limit !== undefined) query.limit = input.limit;
  if (input.errorOnly !== undefined) query.hasError = input.errorOnly;
  if (input.statusCode !== undefined) query.statusCode = input.statusCode;
  if (input.minDurationMs !== undefined)
    query.minDurationMs = input.minDurationMs;
  if (input.maxDurationMs !== undefined)
    query.maxDurationMs = input.maxDurationMs;
  if (input.genAiProvider !== undefined) {
    query.tags = {
      ...query.tags,
      'gen_ai.provider.name': input.genAiProvider,
    };
  }
  if (input.genAiRequestModel !== undefined) {
    query.tags = {
      ...query.tags,
      'gen_ai.request.model': input.genAiRequestModel,
    };
  }
  if (input.genAiResponseModel !== undefined) {
    query.tags = {
      ...query.tags,
      'gen_ai.response.model': input.genAiResponseModel,
    };
  }
  if (input.tags !== undefined) query.tags = { ...query.tags, ...input.tags };
  if (input.filters !== undefined)
    query.filters = sanitizeFilters(input.filters);
  return query;
}

export function toSpanSearchQuery(input: SpanQueryInput): SpanSearchQuery {
  const query: SpanSearchQuery = toTraceSearchQuery(input);
  if (input.minDurationMs !== undefined) {
    query.spanMinDurationMs = input.minDurationMs;
  }
  if (input.maxDurationMs !== undefined) {
    query.spanMaxDurationMs = input.maxDurationMs;
  }
  return query;
}

export function toMetricSearchQuery(
  input: MetricsQueryInput,
): MetricSearchQuery {
  const query: MetricSearchQuery = {};
  if (input.metricName !== undefined) query.metricName = input.metricName;
  if (input.serviceName !== undefined) query.serviceName = input.serviceName;
  if (input.lookbackMinutes !== undefined) {
    query.lookbackMinutes = input.lookbackMinutes;
  } else {
    const timeRange = resolveTimeRange({
      from: input.from,
      to: input.to,
      defaultLookbackMinutes: 60,
    });
    if (
      timeRange.startTimeUnixMs !== undefined &&
      timeRange.endTimeUnixMs !== undefined
    ) {
      const diffMs = Math.max(
        60_000,
        timeRange.endTimeUnixMs - timeRange.startTimeUnixMs,
      );
      query.lookbackMinutes = Math.ceil(diffMs / 60_000);
    }
  }
  if (input.limit !== undefined) query.limit = input.limit;
  return query;
}

export function toLogSearchQuery(input: LogsQueryInput): LogSearchQuery {
  const query: LogSearchQuery = {};
  if (input.serviceName !== undefined) query.serviceName = input.serviceName;
  if (input.traceId !== undefined) query.traceId = input.traceId;
  if (input.spanId !== undefined) query.spanId = input.spanId;
  if (input.severityText !== undefined) query.severityText = input.severityText;
  if (input.text !== undefined) query.text = input.text;

  const timeRange = resolveTimeRange({
    from: input.from,
    to: input.to,
    lookbackMinutes: input.lookbackMinutes,
    defaultLookbackMinutes: 60,
  });
  if (timeRange.startTimeUnixMs !== undefined) {
    query.startTimeUnixMs = timeRange.startTimeUnixMs;
  }
  if (timeRange.endTimeUnixMs !== undefined) {
    query.endTimeUnixMs = timeRange.endTimeUnixMs;
  }

  if (input.limit !== undefined) query.limit = input.limit;
  if (input.attributes !== undefined) query.attributes = input.attributes;
  return query;
}

function sanitizeFilters(
  filters: z.infer<typeof filterSchema>[],
): NonNullable<TraceSearchQuery['filters']> {
  return filters.map((filter) => {
    const sanitized: NonNullable<TraceSearchQuery['filters']>[number] = {
      field: filter.field,
      operator: filter.operator,
      valueType: filter.valueType,
    };
    if (filter.value !== undefined) sanitized.value = filter.value;
    if (filter.values !== undefined) sanitized.value = filter.values;
    return sanitized;
  });
}

/**
 * Every tool here reads telemetry and nothing else: no writes, no side effects,
 * and the same query twice gives the same answer. Saying so in the registration
 * is what lets a client run one without stopping to ask a human first.
 */
export const READ_ONLY = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: true,
} as const;
