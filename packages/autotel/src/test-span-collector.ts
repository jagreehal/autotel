/**
 * TestSpanCollector — SpanExporter that groups finished spans by traceId
 * and drains per-trace for embedding in test metadata.
 *
 * Wire it to a tracer provider, register that provider with autotel, then
 * create spans through autotel's tracer so finished spans reach the collector.
 *
 * @example
 * ```typescript
 * import { TestSpanCollector } from 'autotel/test-span-collector';
 * import { SimpleSpanProcessor } from 'autotel/processors';
 * import { setAutotelTracerProvider, getAutotelTracer } from 'autotel';
 * import { TracerProvider } from '@opentelemetry/sdk-trace';
 *
 * const collector = new TestSpanCollector();
 *
 * // OTel SDK v2: pass processors at construction, then register the provider.
 * const provider = new TracerProvider({
 *   spanProcessors: [new SimpleSpanProcessor({ exporter: collector })],
 * });
 * setAutotelTracerProvider(provider);
 *
 * const tracer = getAutotelTracer('test');
 * const root = tracer.startSpan('operation');
 * // ...work, child spans...
 * root.end();
 *
 * const spans = collector.drainTrace(
 *   root.spanContext().traceId,
 *   root.spanContext().spanId,
 * );
 * // spans contains the root span and its descendants
 * ```
 *
 * For high-level instrumentation written with `span()` / `track()`, prefer
 * `createTraceCollector()` from `autotel/testing`. For a plain low-level
 * exporter, use `InMemorySpanExporter` from `autotel/exporters`.
 */

import type { SpanExporter, ReadableSpan } from '@opentelemetry/sdk-trace';
import { SpanStatusCode } from '@opentelemetry/api';
import {
  asBooleanArray,
  asNumberArray,
  asScalar,
  asStringArray,
} from './values';

/** @see ExportResultCode from @opentelemetry/core */
const ExportResultCode = { SUCCESS: 0, FAILED: 1 } as const;

/** Attribute value types that survive serialization */
type SerializableValue =
  string | number | boolean | string[] | number[] | boolean[];

/**
 * Portable serialized span for embedding in test metadata.
 * `startTimeMs` is derived from OTel HrTime — epoch-based wall-clock ms in the current SDK.
 *
 * Defined as a `type` (not `interface`) so it is assignable to
 * `Record<string, unknown>` in TypeScript 6+ strict mode.
 */
export type SerializedSpan = {
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeMs: number;
  durationMs: number;
  status: 'ok' | 'error' | 'unset';
  statusMessage?: string;
  attributes?: Record<string, SerializableValue>;
  /** Server or client side of a call: readers counting what a server handled need it. */
  kind?: 'internal' | 'server' | 'client' | 'producer' | 'consumer';
  /** Spans this one links to, as a queue consumer links to its producer. */
  links?: Array<{ traceId: string; spanId: string }>;
  /** Span events (exceptions, console messages), when the span has any. */
  events?: Array<{
    name: string;
    timeMs: number;
    attributes?: Record<string, SerializableValue>;
  }>;
};

export class TestSpanCollector implements SpanExporter {
  private traces = new Map<string, ReadableSpan[]>();

  export(
    spans: ReadableSpan[],
    callback: (result: { code: number }) => void,
  ): void {
    for (const span of spans) {
      const traceId = span.spanContext().traceId;
      let list = this.traces.get(traceId);
      if (!list) {
        list = [];
        this.traces.set(traceId, list);
      }
      list.push(span);
    }
    callback({ code: ExportResultCode.SUCCESS });
  }

  /**
   * Drain and serialize spans that are descendants of `rootSpanId` within `traceId`.
   * Filters to the subtree rooted at the test span to prevent cross-test mixing.
   * Removes the entire traceId entry from the collector.
   */
  drainTrace(traceId: string, rootSpanId: string): SerializedSpan[] {
    const spans = this.peekTrace(traceId, rootSpanId);
    this.traces.delete(traceId);
    return spans;
  }

  /**
   * Serialize the finished spans of `traceId` without removing them — safe to
   * call repeatedly while a trace is still growing (e.g. a scenario checker
   * polling until an async flow's completion boundary closes).
   *
   * With `rootSpanId`, filters to that span's subtree like {@link drainTrace}.
   */
  peekTrace(traceId: string, rootSpanId?: string): SerializedSpan[] {
    const allSpans = this.traces.get(traceId);
    if (!allSpans?.length) return [];
    if (rootSpanId === undefined) return allSpans.map((s) => serializeSpan(s));

    // Build spanId → span index for efficient parent-chain walking
    const byId = new Map<string, ReadableSpan>();
    for (const s of allSpans) byId.set(s.spanContext().spanId, s);

    // Filter to spans that are the root or descendants of rootSpanId
    const included = allSpans.filter((s) => {
      let id: string | undefined = s.spanContext().spanId;
      while (id) {
        if (id === rootSpanId) return true;
        const parent = byId.get(id);
        const parentId = parent?.parentSpanContext?.spanId || undefined;
        if (parentId === id) break; // cycle guard
        id = parentId;
      }
      return false;
    });

    return included.map((s) => serializeSpan(s));
  }

  shutdown(): Promise<void> {
    this.traces.clear();
    return Promise.resolve();
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }
}

/** The OTel API numbers SpanKind from 0: INTERNAL, SERVER, CLIENT, PRODUCER, CONSUMER. */
const SPAN_KINDS = [
  'internal',
  'server',
  'client',
  'producer',
  'consumer',
] as const;

function hrTimeToMs(hr: [number, number]): number {
  return hr[0] * 1000 + hr[1] / 1_000_000;
}

/**
 * An attribute value in the form that survives a round trip through JSON: a
 * scalar, or a list whose entries are all the same kind of scalar. Anything
 * else - a mixed list, an empty one - is left out of the serialized span.
 */
function asSerializable(
  value: ReadableSpan['attributes'][string],
): SerializableValue | undefined {
  const scalar = asScalar(value);
  if (scalar !== undefined) return scalar;
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return asStringArray(value) ?? asNumberArray(value) ?? asBooleanArray(value);
}

function serializeAttributes(
  attributes: ReadableSpan['attributes'] | undefined,
): Record<string, SerializableValue> | undefined {
  const attrs: Record<string, SerializableValue> = {};
  for (const [k, v] of Object.entries(attributes ?? {})) {
    const serializable = asSerializable(v);
    if (serializable !== undefined) attrs[k] = serializable;
  }
  return Object.keys(attrs).length > 0 ? attrs : undefined;
}

export function serializeSpan(span: ReadableSpan): SerializedSpan {
  const attributes = serializeAttributes(span.attributes);
  const events = (span.events ?? []).map((event) => {
    const serialized: NonNullable<SerializedSpan['events']>[number] = {
      name: event.name,
      timeMs: hrTimeToMs(event.time),
    };
    const eventAttributes = serializeAttributes(event.attributes);
    if (eventAttributes) serialized.attributes = eventAttributes;
    return serialized;
  });
  const links = (span.links ?? []).map(({ context }) => ({
    traceId: context.traceId,
    spanId: context.spanId,
  }));
  const kind = SPAN_KINDS[span.kind];
  const serialized: SerializedSpan = {
    spanId: span.spanContext().spanId,
    parentSpanId: span.parentSpanContext?.spanId || undefined,
    name: span.name,
    startTimeMs: hrTimeToMs(span.startTime),
    durationMs: hrTimeToMs(span.duration),
    status:
      span.status.code === SpanStatusCode.ERROR
        ? 'error'
        : span.status.code === SpanStatusCode.OK
          ? 'ok'
          : 'unset',
    statusMessage: span.status.message || undefined,
    attributes,
  };
  if (kind) serialized.kind = kind;
  if (links.length > 0) serialized.links = links;
  if (events.length > 0) serialized.events = events;
  return serialized;
}
