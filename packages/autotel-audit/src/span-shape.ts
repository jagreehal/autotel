/* oxlint-disable anti-slop/no-runtime-typeof -- span attributes arrive with OpenTelemetry's open value type, which typeof narrows. */
import {
  AUTOTEL_SAMPLING_TAIL_EVALUATED,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  type Attributes,
} from 'autotel';
import { SECURITY_ATTR } from 'autotel/security-schema';
import {
  applySecurityEventAttributes,
  type SecurityEventMetadata,
} from './security.js';

// A structural subset of the SDK's span types, so this package needs only
// `autotel` and its processor is still assignable to `SpanProcessor`.

/** An attribute value, as OpenTelemetry declares one. */
export type AttributeValue = Attributes[string];

export interface ReadableSpanLike {
  attributes: Attributes;
  /** OpenTelemetry's `SpanKind` number. */
  kind?: number;
  /** `[seconds, nanoseconds]` since the epoch. */
  startTime?: readonly [number, number];
  spanContext(): { traceId: string };
}

export interface MutableSpanLike extends ReadableSpanLike {
  setAttribute(key: string, value: AttributeValue): void;
}

/** `SpanKind.CLIENT`, spelled out so no OpenTelemetry package is imported. */
const CLIENT_KIND = 2;

export function isClientSpan(span: ReadableSpanLike): boolean {
  return span.kind === CLIENT_KIND;
}

/** The first of `keys` the span carries. */
export function readAttribute(
  attributes: Attributes,
  keys: readonly string[],
): AttributeValue | undefined {
  for (const key of keys) {
    const value = attributes[key];
    if (value !== undefined) return value;
  }
  return undefined;
}

/** The first of `keys` that holds a non-empty string. */
export function readString(
  attributes: Attributes,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = attributes[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

export function readNumber(
  attributes: Attributes,
  keys: readonly string[],
): number | undefined {
  const value = readAttribute(attributes, keys);
  return typeof value === 'number' ? value : undefined;
}

/** When the span started, in epoch milliseconds. */
export function startedAtMs(span: ReadableSpanLike): number | undefined {
  if (!span.startTime) return undefined;
  const [seconds, nanoseconds] = span.startTime;
  return seconds * 1000 + nanoseconds / 1_000_000;
}

export function keepSpan(span: MutableSpanLike): void {
  span.setAttribute(AUTOTEL_SAMPLING_TAIL_EVALUATED, true);
  span.setAttribute(AUTOTEL_SAMPLING_TAIL_KEEP, true);
}

/**
 * Write a detected event onto a span, unless the application already recorded
 * one there: a span holds one `security.event`, and the application's own is
 * the better witness. The span is kept either way.
 */
export function markDetected(
  span: MutableSpanLike,
  metadata: Omit<SecurityEventMetadata, 'outcome'>,
  options: { metrics: boolean },
): void {
  if (span.attributes[SECURITY_ATTR.event] !== undefined) {
    keepSpan(span);
    return;
  }
  // SAFETY: Omit over an index signature drops the named keys, and every one
  // of them but `outcome` was given by the caller.
  const event = { ...metadata, outcome: 'detected' } as SecurityEventMetadata;
  applySecurityEventAttributes(span, event, { metrics: options.metrics });
}
