/**
 * Full mode's span export: one batch per destination, spans filed under the
 * settled session, and extra exporters kept out of the traces they send.
 */
import type { Attributes } from '@opentelemetry/api';
import { ExportResultCode, type ExportResult } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  SamplingDecision,
  type ReadableSpan,
  type Sampler,
  type SpanExporter,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace';
import { normaliseOtlpEndpoint } from './otlp-endpoint';
import { settledSessionId } from './session';
import { asString } from './values';

/**
 * A processor per destination: the OTLP `endpoint` and each extra exporter.
 * One batch each, so a destination that is slow or down does not hold back,
 * or drop, what the others are sent. Empty when there is nowhere to send.
 */
export function exportProcessors(
  endpoint: string | undefined,
  extra: SpanExporter[] = [],
): SpanProcessor[] {
  const destinations = [
    // The endpoint's own requests are excluded by URL (selfInstrumentationIgnoreUrls).
    ...(endpoint
      ? [
          {
            // Accept a bare origin as init() does; without this a bare origin
            // POSTs to the collector root and 404s.
            exporter: new OTLPTraceExporter({
              url: normaliseOtlpEndpoint(endpoint),
            }),
            untraced: false,
          },
        ]
      : []),
    ...extra.map((exporter) => ({ exporter, untraced: true })),
  ];
  return destinations.map(
    ({ exporter, untraced }) =>
      new BatchSpanProcessor({
        exporter: outgoing(exporter, untraced),
        scheduledDelayMillis: 1000,
        maxExportBatchSize: 64,
        // `flushOnHide` does this, newest spans first. The processor's own
        // listener sends oldest first and sits on `document`, ahead of the
        // app's later listeners.
        disableAutoFlushOnDocumentHide: true,
      }),
  );
}

/** How many extra exporters are inside `export()` right now. */
let exporting = 0;

/** True while `flushOnHide` is asking the processors for their spans. */
let collectingHide = false;

/**
 * Bytes, roughly, of the request that carries the newest spans of a hide
 * flush. A request started while the page unloads only completes when it is
 * `keepalive`, and the browser allows about 64 KiB of those in flight, which
 * the OTLP transport and autotel's own log beacons share.
 */
const HIDE_KEEPALIVE_BYTES = 12_000;

/**
 * Bytes the log and event beacons may use on page hide in full mode. With
 * `HIDE_KEEPALIVE_BYTES` and the OTLP request overhead it stays under the
 * browser's ~64 KiB quota, so the span flush is not refused for want of room.
 */
export const HIDE_LOG_BEACON_BYTES = 36_000;

/**
 * Flushes every processor because the page may be going away, newest spans
 * first. Each processor hands its queue to the exporter in batches, oldest
 * first, all in this task; `outgoing` collects them and sends the newest
 * spans in one small request, then the rest, in the same task. Sending them
 * in queue order spends the keepalive quota on the oldest spans and leaves
 * the newest, the ones nearest whatever ended the visit, on requests the
 * unload can cancel.
 */
export function flushOnHide(processors: SpanProcessor[]): void {
  collectingHide = true;
  try {
    for (const processor of processors) {
      processor.forceFlush().catch(() => {});
    }
  } finally {
    collectingHide = false;
  }
}

/** Serialized size of a span, estimated: names, attributes, events, links. */
function estimatedBytes(span: ReadableSpan): number {
  return (
    JSON.stringify([span.name, span.attributes, span.events, span.links])
      .length + 200
  );
}

/** A hide flush's spans: the newest that fit the budget, and the rest. */
export interface HideSplit {
  newest: ReadableSpan[];
  older: ReadableSpan[];
}

/**
 * The newest spans whose estimated size fits `budget`, and the rest. The
 * newest span always goes first, whatever its size.
 */
export function splitNewest(spans: ReadableSpan[], budget: number): HideSplit {
  let start = spans.length - 1;
  let bytes = start >= 0 ? estimatedBytes(spans[start]) : 0;
  while (start > 0) {
    const next = estimatedBytes(spans[start - 1]);
    if (bytes + next > budget) break;
    bytes += next;
    start -= 1;
  }
  const cut = Math.max(start, 0);
  return { newest: spans.slice(cut), older: spans.slice(0, cut) };
}

/**
 * Prepares a batch for one destination. Spans are filed under the visit's
 * settled session: one that ended while the owning join's SDK was still
 * starting carries a stand-in id, and by export time (the batch waits ~1s)
 * the vendor's session usually exists. See `settledSessionId`.
 *
 * `untraced` marks the requests an extra exporter makes. The fetch and XHR
 * instrumentations ignore OpenTelemetry's suppressed-tracing context, so
 * without this an exporter that sends over the network traces its own
 * request, which the next batch exports, forever.
 *
 * `untraced` covers requests started synchronously inside `export()`; an
 * exporter that sends later takes its URL in `ignoreUrls`.
 */
function outgoing(inner: SpanExporter, untraced: boolean): SpanExporter {
  const send = (
    spans: ReadableSpan[],
    done: (result: ExportResult) => void,
  ): void => {
    for (const span of spans) {
      // SAFETY: attributes are plain and mutable until serialized; this
      // runs just before that.
      const attributes = span.attributes as Attributes;
      const id = asString(attributes['session.id']);
      if (id) attributes['session.id'] = settledSessionId(id);
    }
    if (untraced) exporting += 1;
    try {
      inner.export(spans, done);
    } finally {
      if (untraced) exporting -= 1;
    }
  };

  let hidden: Array<{
    spans: ReadableSpan[];
    done: (result: ExportResult) => void;
  }> = [];
  const sendHidden = (): void => {
    const batches = hidden;
    hidden = [];
    const { newest, older } = splitNewest(
      batches.flatMap((batch) => batch.spans),
      HIDE_KEEPALIVE_BYTES,
    );
    let waiting = older.length > 0 ? 2 : 1;
    let failure: ExportResult | undefined;
    const settle = (result: ExportResult): void => {
      if (result.code !== ExportResultCode.SUCCESS) failure ??= result;
      waiting -= 1;
      if (waiting > 0) return;
      for (const batch of batches)
        batch.done(failure ?? { code: ExportResultCode.SUCCESS });
    };
    // Both start in this task: a page that unloads never sees the first
    // response, so waiting for it would leave the rest unsent.
    send(newest, settle);
    if (older.length > 0) send(older, settle);
  };

  return {
    export(spans, done) {
      if (collectingHide) {
        hidden.push({ spans, done });
        if (hidden.length === 1) queueMicrotask(sendHidden);
        return;
      }
      send(spans, done);
    },
    shutdown: () => inner.shutdown(),
    forceFlush: () => inner.forceFlush?.() ?? Promise.resolve(),
  };
}

/**
 * Declines every span started while an extra exporter is sending, and
 * delegates the rest to `inner` (by default what a provider applies with no
 * sampler: parent-based always-on).
 */
export function withoutExportRequests(
  inner: Sampler = new ParentBasedSampler({ root: new AlwaysOnSampler() }),
): Sampler {
  return {
    shouldSample(context, traceId, spanName, spanKind, attributes, links) {
      if (exporting > 0) return { decision: SamplingDecision.NOT_RECORD };
      return inner.shouldSample(
        context,
        traceId,
        spanName,
        spanKind,
        attributes,
        links,
      );
    },
    toString() {
      return `WithoutExportRequests{${inner.toString()}}`;
    },
  };
}
