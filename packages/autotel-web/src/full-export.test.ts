// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  InMemorySpanExporter,
  TracerProvider,
  type ReadableSpan,
  type SpanExporter,
} from '@opentelemetry/sdk-trace';
import {
  exportProcessors,
  flushOnHide,
  splitNewest,
  withoutExportRequests,
} from './full-export';
import { initFull, resetFullForTesting } from './full';
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace';

afterEach(() => {
  resetFullForTesting();
  vi.restoreAllMocks();
});

/** An exporter that, like a networked one, starts a request (a span) as it sends. */
function networkedExporter(startRequest: () => boolean) {
  const recorded: boolean[] = [];
  const exporter: SpanExporter = {
    export(_spans: ReadableSpan[], done) {
      recorded.push(startRequest());
      done({ code: 0 });
    },
    shutdown: () => Promise.resolve(),
  };
  return { exporter, recorded };
}

interface ProviderRef {
  current?: TracerProvider;
}

describe('exportProcessors', () => {
  it("keeps an extra exporter's own request out of the traces it sends", async () => {
    const sink = new InMemorySpanExporter();
    // The exporter needs the provider it is part of; filled in just below.
    const providerRef: ProviderRef = {};
    const { exporter, recorded } = networkedExporter(() => {
      const request = providerRef.current!.getTracer('fetch').startSpan('POST');
      request.end();
      return request.isRecording();
    });
    const tracerProvider = new TracerProvider({
      sampler: withoutExportRequests(),
      spanProcessors: [
        ...exportProcessors(undefined, [exporter]),
        new SimpleSpanProcessor({ exporter: sink }),
      ],
    });
    providerRef.current = tracerProvider;

    tracerProvider.getTracer('app').startSpan('checkout').end();
    await tracerProvider.forceFlush();

    expect(recorded).toEqual([false]);
    // Spans outside an export are recorded as usual.
    expect(sink.getFinishedSpans().map((s) => s.name)).toEqual(['checkout']);
  });

  it('builds one processor per destination, none without one', () => {
    const { exporter } = networkedExporter(() => false);
    expect(exportProcessors(undefined)).toHaveLength(0);
    expect(
      exportProcessors('https://otel.example.com', [exporter]),
    ).toHaveLength(2);
  });
});

describe('spanProcessor beside spanExporters', () => {
  it('says the exporters are ignored rather than dropping them silently', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { exporter } = networkedExporter(() => false);
    initFull({
      service: 'web',
      captureNavigation: false,
      captureFetch: false,
      captureXHR: false,
      spanProcessor: new SimpleSpanProcessor({
        exporter: new InMemorySpanExporter(),
      }),
      spanExporters: [exporter],
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('spanExporters are ignored'),
    );
  });
});

describe('flushOnHide', () => {
  function recordingExporter() {
    const calls: string[][] = [];
    const exporter: SpanExporter = {
      export(spans, done) {
        calls.push(spans.map((span) => span.name));
        done({ code: 0 });
      },
      shutdown: () => Promise.resolve(),
    };
    return { exporter, calls };
  }

  it('sends the newest spans first, in a small request of their own', async () => {
    const { exporter, calls } = recordingExporter();
    const processors = exportProcessors(undefined, [exporter]);
    const tracer = new TracerProvider({ spanProcessors: processors }).getTracer(
      'app',
    );
    // Under the batch size, so nothing leaves before the page hides.
    for (let index = 0; index < 50; index++) {
      tracer
        .startSpan(`s${index}`, { attributes: { pad: 'x'.repeat(1000) } })
        .end();
    }

    flushOnHide(processors);
    await Promise.resolve();

    expect(calls).toHaveLength(2);
    expect(calls[0]!.at(-1)).toBe('s49');
    expect(calls[0]!.length).toBeLessThan(15);
    expect(calls[1]![0]).toBe('s0');
    expect(calls.flat()).toHaveLength(50);
  });

  it('leaves exports outside a hide flush alone', async () => {
    const { exporter, calls } = recordingExporter();
    const processors = exportProcessors(undefined, [exporter]);
    const provider = new TracerProvider({ spanProcessors: processors });
    provider.getTracer('app').startSpan('one').end();

    await provider.forceFlush();

    expect(calls).toEqual([['one']]);
  });

  it('always sends the newest span, whatever its size', () => {
    // SAFETY: splitNewest sizes a span from these four fields alone.
    const span = (name: string, size: number) =>
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a fake span with just the fields splitNewest reads
      ({
        name,
        attributes: { pad: 'x'.repeat(size) },
        events: [],
        links: [],
      }) as unknown as ReadableSpan;
    const { newest, older } = splitNewest(
      [span('a', 10), span('b', 50_000)],
      1000,
    );
    expect(newest.map((s) => s.name)).toEqual(['b']);
    expect(older.map((s) => s.name)).toEqual(['a']);
  });
});
