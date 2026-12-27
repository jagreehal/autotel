import type { SpanRecord, TelemetryBackend } from 'autotel-mcp';
import {
  isClientSpan,
  isoTime,
  isTruncated,
  tagText,
  groupBy,
} from './security-spans.js';

export interface NewDestination {
  service: string;
  host: string;
  calls: number;
  firstSeen: string;
  sampleTraceIds: string[];
}

export interface DestinationsResult {
  newDestinations: NewDestination[];
  /** Hosts called in the window and looked up, new or not. */
  checked: number;
  /** Hosts past `maxChecks`, or whose baseline search was cut off. */
  unchecked: number;
  truncated: boolean;
}

export interface DestinationsQuery {
  service?: string;
  startMs: number;
  endMs: number;
  /** Start of the period a host must be absent from to count as new. */
  baselineStartMs: number;
  limit: number;
  /** Each host costs one search of the baseline. */
  maxChecks: number;
}

const HOST = 'server.address';
const SAMPLE_TRACE_IDS = 3;

/** The one thing this needs of a backend. */
type SpanSearch = Pick<TelemetryBackend, 'searchSpans'>;

/**
 * Hosts a service called in the window and never in the baseline before it.
 * The baseline is searched for each host by name, so a busy one is not missed
 * the way it would be in a sample.
 */
export async function findNewDestinations(
  backend: SpanSearch,
  query: DestinationsQuery,
): Promise<DestinationsResult> {
  const recent = await backend.searchSpans({
    ...(query.service !== undefined && { service: query.service }),
    startTimeUnixMs: query.startMs,
    endTimeUnixMs: query.endMs,
    limit: query.limit,
    filters: [{ field: HOST, operator: 'exists' }],
  });
  const calls = recent.items.filter(
    (span) => isClientSpan(span) && tagText(span, HOST) !== undefined,
  );
  const byDestination = groupBy(calls, (span) =>
    JSON.stringify([span.serviceName, span.tags[HOST]]),
  );
  const candidates = [...byDestination.values()];

  const newDestinations: NewDestination[] = [];
  let checked = 0;
  // One at a time: hosted backends allow few searches a minute.
  for (const spans of candidates.slice(0, query.maxChecks)) {
    const [span] = spans;
    if (!span) continue;
    const isKnown = await wasCalledBefore(backend, span, query);
    if (isKnown === undefined) continue;
    checked += 1;
    if (!isKnown) newDestinations.push(describe(span, spans));
  }
  return {
    newDestinations,
    checked,
    unchecked: candidates.length - checked,
    truncated: isTruncated(recent, query.limit),
  };
}

/** Undefined when the search was cut off before a call out turned up. */
async function wasCalledBefore(
  backend: SpanSearch,
  call: SpanRecord,
  query: DestinationsQuery,
): Promise<boolean | undefined> {
  const baseline = await backend.searchSpans({
    service: call.serviceName,
    startTimeUnixMs: query.baselineStartMs,
    endTimeUnixMs: query.startMs,
    limit: query.limit,
    filters: [{ field: HOST, operator: 'equals', value: call.tags[HOST] }],
  });
  const isKnown = baseline.items.some(
    (span) =>
      isClientSpan(span) &&
      span.serviceName === call.serviceName &&
      span.tags[HOST] === call.tags[HOST] &&
      span.startTimeUnixMs < query.startMs,
  );
  return !isKnown && isTruncated(baseline, query.limit) ? undefined : isKnown;
}

function describe(call: SpanRecord, spans: SpanRecord[]): NewDestination {
  return {
    service: call.serviceName,
    host: String(call.tags[HOST]),
    calls: spans.length,
    firstSeen: isoTime(Math.min(...spans.map((span) => span.startTimeUnixMs))),
    sampleTraceIds: [...new Set(spans.map((span) => span.traceId))].slice(
      0,
      SAMPLE_TRACE_IDS,
    ),
  };
}
