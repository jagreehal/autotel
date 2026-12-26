import { trace, TraceFlags } from '@opentelemetry/api';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { TailSamplingSpanProcessor } from './tail-sampling-processor';
import { forceKeep } from './force-keep';
import { instrument } from './functional';
import { init } from './init';
import type { Sampler } from './sampling';

/**
 * Observed through what survives the tail sampling processor, which is the
 * boundary deciding whether a trace reaches a backend.
 *
 * The sampler is passed per wrapper here to keep each case's decision local.
 * A sampler given to `init()` reaches the same decision (see
 * `init-sampler.test.ts`); the wrapper's own sampler wins when both are set.
 */
const dropEverything: Sampler = {
  shouldSample: () => true,
  needsTailSampling: () => true,
  shouldKeepTrace: () => false,
};

describe('forceKeep()', () => {
  const exporter = new InMemorySpanExporter();

  beforeAll(() => {
    init({
      service: 'force-keep-test',
      spanProcessor: new TailSamplingSpanProcessor(
        new SimpleSpanProcessor({ exporter }),
      ),
    });
  });

  beforeEach(() => {
    exporter.reset();
  });

  const names = () => exporter.getFinishedSpans().map((s) => s.name);

  it('drops a span when the sampler decides against it', async () => {
    const dropped = instrument({
      key: 'checkout.dropped',
      fn: async () => {},
      sampler: dropEverything,
    });
    // A span that always survives, so absence is read after export has run
    // rather than before it started.
    const marker = instrument({ key: 'marker.one', fn: async () => {} });

    await dropped();
    await marker();

    await expect.poll(() => names()).toContain('marker.one');
    expect(names()).not.toContain('checkout.dropped');
  });

  it('keeps a span the sampler decided against', async () => {
    const kept = instrument({
      key: 'checkout.kept',
      fn: async () => {
        forceKeep();
      },
      sampler: dropEverything,
    });
    const marker = instrument({ key: 'marker.two', fn: async () => {} });

    await kept();
    await marker();

    await expect.poll(() => names()).toContain('marker.two');
    expect(names()).toContain('checkout.kept');
  });

  it('is seen by the other copy of this package (ESM and CommonJS)', async () => {
    vi.resetModules();
    const other =
      await vi.importActual<typeof import('./sampling')>('./sampling');
    const span = trace.wrapSpanContext({
      traceId: '0af7651916cd43dd8448eb211c80319c',
      spanId: 'b7ad6b7169203331',
      traceFlags: TraceFlags.SAMPLED,
    });
    forceKeep(span);
    expect(other.isForceKept(span)).toBe(true);
  });
});
