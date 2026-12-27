import type { SpanProcessor } from '@opentelemetry/sdk-trace';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { expect, it } from 'vitest';
import { AttributeRedactingProcessor } from './attribute-redacting-processor';
import { FilteringSpanProcessor } from './filtering-span-processor';
import { SpanNameNormalizingProcessor } from './span-name-normalizer';
import { TailSamplingSpanProcessor } from './tail-sampling-processor';

/** Writes to a span at the last moment one can be written to. */
function writesAtEnd(next: SpanProcessor): SpanProcessor {
  return {
    onStart: (span, context) => next.onStart(span, context),
    onEnding: (span) => void span.setAttribute('at.end', 'a@example.com'),
    onEnd: (span) => next.onEnd(span),
    forceFlush: () => next.forceFlush(),
    shutdown: () => next.shutdown(),
  };
}

it.each<[string, (inner: SpanProcessor) => SpanProcessor, string]>([
  [
    'spanFilter',
    (inner) => new FilteringSpanProcessor(inner, { filter: () => true }),
    'a@example.com',
  ],
  [
    'spanNameNormalizer',
    (inner) =>
      new SpanNameNormalizingProcessor(inner, { normalizer: 'minimal' }),
    'a@example.com',
  ],
  [
    'tail sampling',
    (inner) => new TailSamplingSpanProcessor(inner),
    'a@example.com',
  ],
  [
    'attributeRedactor, which still redacts what was written',
    (inner) => new AttributeRedactingProcessor(inner, { redactor: 'default' }),
    'a***@***.com',
  ],
])(
  'lets a processor write as the span ends behind %s',
  (_name, wrap, value) => {
    const exporter = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [
        wrap(writesAtEnd(new SimpleSpanProcessor({ exporter }))),
      ],
    });
    provider.getTracer('t').startSpan('request').end();
    expect(exporter.getFinishedSpans()[0]?.attributes['at.end']).toBe(value);
  },
);
