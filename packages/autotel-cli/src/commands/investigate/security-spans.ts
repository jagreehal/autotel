import type { SpanRecord, SpanSearchResult } from 'autotel-mcp';
import {
  HTTP_STATUS_ATTRIBUTES,
  SECURITY_DENIED_STATUSES,
} from 'autotel/security-schema';

/** Whether the backend held back spans, so a count is a floor and not a total. */
export function isTruncated(result: SpanSearchResult, limit: number): boolean {
  return result.truncated ?? result.items.length >= limit;
}

/** The tag as text; undefined when absent or empty. */
export function tagText(span: SpanRecord, key: string): string | undefined {
  const value = span.tags[key];
  return value === undefined || value === '' ? undefined : String(value);
}

export function httpStatus(span: SpanRecord): number | undefined {
  const key = HTTP_STATUS_ATTRIBUTES.find((name) => name in span.tags);
  // Status codes are integers, numeric or string-typed; a boolean or a missing
  // tag parses to NaN.
  const parsed = Number.parseInt(String(key && span.tags[key]), 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function isDenied(
  span: SpanRecord,
  statuses: readonly number[] = SECURITY_DENIED_STATUSES,
): boolean {
  const status = httpStatus(span);
  return status !== undefined && statuses.includes(status);
}

/** A request this service answered, rather than one it made. */
export function isServerSpan(span: SpanRecord): boolean {
  const kind = tagText(span, 'span.kind');
  return kind === undefined
    ? 'http.route' in span.tags || 'url.path' in span.tags
    : kind === 'server';
}

/** A request this service made. */
export function isClientSpan(span: SpanRecord): boolean {
  const kind = tagText(span, 'span.kind');
  return kind === undefined ? !isServerSpan(span) : kind === 'client';
}

export function endedAtMs(span: SpanRecord): number {
  return span.startTimeUnixMs + span.durationMs;
}

export function isoTime(ms: number): string {
  return new Date(ms).toISOString();
}

export function groupBy<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export function dedupeSpans(...lists: SpanRecord[][]): SpanRecord[] {
  const seen = new Set<string>();
  const merged: SpanRecord[] = [];
  for (const list of lists) {
    for (const span of list) {
      const key = `${span.traceId}:${span.spanId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(span);
    }
  }
  return merged;
}
