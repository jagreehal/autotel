/**
 * Trace context types and utilities
 */

import {
  SpanStatusCode,
  type AttributeValue,
  type Link,
  type Span,
  type TimeInput,
} from '@opentelemetry/api';
import { inheritNativeExceptions } from './native-bridge';
import { asRecord, errorTypeOf, toError } from '../values';

/**
 * WeakMap to store span names for active spans.
 * Enables retrieving span names for correlation helpers.
 */
const spanNameMap = new WeakMap<Span, string>();
const spansWithExplicitStatus = new WeakSet<Span>();

/** Whether a TraceContext consumer explicitly chose this span's status. */
export function hasExplicitSpanStatus(span: Span): boolean {
  return spansWithExplicitStatus.has(span);
}

/**
 * Base trace context containing trace identifiers
 */
export interface TraceContextBase {
  traceId: string;
  spanId: string;
  correlationId: string;
  'code.function'?: string;
}

/**
 * Span methods available on trace context
 */
export interface SpanMethods {
  /** Set a single attribute on the span */
  setAttribute(key: string, value: AttributeValue): void;
  /** Set multiple attributes on the span */
  setAttributes(attrs: Record<string, AttributeValue>): void;
  /** Set the status of the span */
  setStatus(status: { code: SpanStatusCode; message?: string }): void;
  /** Record an exception on the span */
  recordException(exception: Error, time?: TimeInput): void;
  /**
   * Record a failure: ERROR status, `error.type` and the exception. Takes
   * whatever a `catch` caught, like autotel's `ctx.recordError`. Never throws.
   */
  recordError(cause: unknown): void;
  /** Add an event to the span (for logging milestones/checkpoints) */
  addEvent(
    name: string,
    attributesOrStartTime?: Record<string, AttributeValue> | TimeInput,
    startTime?: TimeInput,
  ): void;
  /** Add a link to another span */
  addLink(link: Link): void;
  /** Add multiple links to other spans */
  addLinks(links: Link[]): void;
  /** Update the span name dynamically */
  updateName(name: string): void;
  /** Check if the span is recording */
  isRecording(): boolean;
}

/**
 * Complete trace context that merges base context and span methods
 *
 * This is the ctx parameter passed to factory functions in trace().
 * It provides access to trace IDs and span manipulation methods.
 */
export type TraceContext = TraceContextBase & SpanMethods;

function messageOf(error: Error): string | undefined {
  try {
    return String(error.message);
  } catch {
    return undefined;
  }
}

/** The span errors are recorded on, or the context of a native one. */
type ErrorTarget = Pick<SpanMethods, 'recordException'>;

const recordedErrors = new WeakMap<ErrorTarget, WeakSet<object>>();

/**
 * Record what the traced code threw, once: `recordError()` may have put the
 * same error on `owner` before the code rethrew it.
 */
export function recordThrown(
  target: ErrorTarget,
  cause: unknown,
  owner: ErrorTarget,
): void {
  const error = asRecord(cause);
  if (error && recordedErrors.get(owner)?.has(error)) return;
  target.recordException(
    cause instanceof Error ? cause : new Error(String(cause)),
  );
}

/** The one `recordError` behind every edge TraceContext. Never throws. */
export function recordErrorOn(
  ctx: Pick<SpanMethods, 'setStatus' | 'setAttribute' | 'recordException'>,
  cause: unknown,
  owner: ErrorTarget = ctx,
): void {
  const error = toError(cause);
  // Each step on its own, so one that throws cannot drop the others.
  for (const step of [
    () =>
      ctx.setStatus({ code: SpanStatusCode.ERROR, message: messageOf(error) }),
    () => ctx.setAttribute('error.type', errorTypeOf(error)),
    () => {
      ctx.recordException(error);
      const thrown = asRecord(cause);
      if (!thrown) return;
      const errors = recordedErrors.get(owner) ?? new WeakSet();
      recordedErrors.set(owner, errors.add(thrown));
    },
  ]) {
    try {
      step();
    } catch {
      // Recording an error never fails the traced code.
    }
  }
}

/**
 * Create a TraceContext from an OpenTelemetry Span
 *
 * This utility extracts trace context information from a span
 * and provides span manipulation methods in a consistent format.
 */
export function createTraceContext(span: Span): TraceContext {
  const spanContext = span.spanContext();
  const ctx: TraceContext = {
    traceId: spanContext.traceId,
    spanId: spanContext.spanId,
    correlationId: spanContext.traceId.slice(0, 16),
    'code.function': spanNameMap.get(span),
    setAttribute: span.setAttribute.bind(span),
    setAttributes: span.setAttributes.bind(span),
    setStatus: (status) => {
      spansWithExplicitStatus.add(span);
      span.setStatus(status);
    },
    recordException: span.recordException.bind(span),
    addEvent: span.addEvent.bind(span),
    addLink: span.addLink.bind(span),
    addLinks: span.addLinks.bind(span),
    updateName: span.updateName.bind(span),
    isRecording: span.isRecording.bind(span),
    recordError: (cause) => recordErrorOn(ctx, cause, span),
  };
  // A span backed by a native one keeps its exceptions on the platform.
  inheritNativeExceptions(span, ctx);
  return ctx;
}

/**
 * Store the span name for later retrieval via trace context helpers.
 */
export function setSpanName(span: Span, name: string): void {
  spanNameMap.set(span, name);
}
