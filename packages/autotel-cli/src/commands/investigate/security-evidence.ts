import type { LogRecord, SpanRecord, TelemetryBackend } from 'autotel-mcp';
import type { IncidentEvidence } from './security-incident.js';
import { dedupeSpans, endedAtMs, isTruncated } from './security-spans.js';

/** One trace, or everything one client address sent. */
export type IncidentSubject = { traceId: string } | { client: string };

export interface EvidenceQuery {
  subject: IncidentSubject;
  service?: string;
  startMs: number;
  endMs: number;
  limit: number;
}

export interface CollectedEvidence {
  traces: { found: number; read: number };
  evidence: IncidentEvidence;
}

/** Traces read in full for one client. */
const MAX_TRACES = 20;

/** Read the spans and logs an investigation rests on. */
export async function collectEvidence(
  backend: TelemetryBackend,
  query: EvidenceQuery,
): Promise<CollectedEvidence> {
  const { subject, limit } = query;
  const own =
    'client' in subject
      ? await spansFrom(backend, subject.client, query)
      : undefined;
  const traceIds =
    'traceId' in subject
      ? [subject.traceId]
      : [...new Set(own?.items.map((span) => span.traceId))];
  const read = traceIds.slice(0, MAX_TRACES);
  const hasLogs = backend.capabilities().logs === 'available';

  const spans: SpanRecord[][] = [own?.items ?? []];
  const logs: LogRecord[] = [];
  let truncated = own?.truncated === true || traceIds.length > read.length;
  // One at a time: hosted backends allow few searches a minute.
  for (const traceId of read) {
    const trace = await backend.getTrace(traceId);
    const found = trace?.spans ?? [];
    spans.push(found);
    truncated ||= trace?.truncated === true;
    if (!hasLogs) continue;

    // An old trace can be named without its time, so the search covers both.
    const times = found.flatMap((span) => [
      span.startTimeUnixMs,
      endedAtMs(span),
    ]);
    const { items } = await backend.searchLogs({
      traceId,
      startTimeUnixMs: Math.min(query.startMs, ...times),
      endTimeUnixMs: Math.max(query.endMs, ...times),
      limit,
    });
    logs.push(...items);
    truncated ||= items.length >= limit;
  }

  return {
    traces: { found: traceIds.length, read: read.length },
    evidence: { spans: dedupeSpans(...spans), logs, hasLogs, truncated },
  };
}

async function spansFrom(
  backend: TelemetryBackend,
  client: string,
  query: EvidenceQuery,
): Promise<{ items: SpanRecord[]; truncated: boolean }> {
  const result = await backend.searchSpans({
    ...(query.service !== undefined && { service: query.service }),
    startTimeUnixMs: query.startMs,
    endTimeUnixMs: query.endMs,
    limit: query.limit,
    filters: [{ field: 'client.address', operator: 'equals', value: client }],
  });
  return {
    items: result.items.filter(
      (span) => span.tags['client.address'] === client,
    ),
    truncated: isTruncated(result, query.limit),
  };
}
