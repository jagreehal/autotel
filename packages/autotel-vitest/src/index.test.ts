import type { SpanOptions } from 'autotel';
import type { TaskMeta } from 'vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

let spanIdCounter = 0;
const createdSpans: Array<{
  end: ReturnType<typeof vi.fn>;
  recordException: ReturnType<typeof vi.fn>;
  setStatus: ReturnType<typeof vi.fn>;
  spanContext: () => { traceId: string; spanId: string };
}> = [];

vi.mock('autotel', () => ({
  SpanStatusCode: { UNSET: 0, OK: 1, ERROR: 2 },
  context: {
    active: () => ({}),
    with: (_ctx: never, fn: () => Promise<void>) => fn(),
  },
  getTracer: () => ({
    startSpan: (_name: string, _options?: SpanOptions) => {
      const id = String(++spanIdCounter);
      const span = {
        end: vi.fn(),
        recordException: vi.fn(),
        setStatus: vi.fn(),
        spanContext: () => ({ traceId: `trace-${id}`, spanId: `span-${id}` }),
      };
      createdSpans.push(span);
      return span;
    },
  }),
  otelTrace: {
    getSpanContext: () => undefined,
    setSpan: () => ({}),
  },
  flush: vi.fn(async () => {}),
  getAutotelTracerProvider: vi.fn(() => ({})),
  getTraceContext: vi.fn(() => null),
  resolveTraceUrl: vi.fn(() => undefined),
  isTracing: vi.fn(() => false),
  enrichWithTraceContext: vi.fn((obj: Record<string, string>) => obj),
}));

let mockDrainResult: unknown[] = [];
vi.mock('autotel/test-span-collector', () => ({
  TestSpanCollector: class {
    export = vi.fn();
    drainTrace = vi.fn(() => mockDrainResult);
    shutdown = vi.fn(() => Promise.resolve());
    forceFlush = vi.fn(() => Promise.resolve());
  },
}));

vi.mock('autotel/processors', () => ({
  SimpleSpanProcessor: class {
    constructor() {}
  },
}));

describe('autotel-vitest fixture', () => {
  afterEach(() => {
    createdSpans.length = 0;
    spanIdCounter = 0;
    mockDrainResult = [];
    vi.resetModules();
  });

  async function getFixture() {
    const { otelTestSpanFixture } = await import('./fixture');
    const [fixtureFn, options] = otelTestSpanFixture;
    return { fixtureFn, options, fixture: otelTestSpanFixture };
  }

  it('creates a span for each test via the _otelTestSpan fixture', async () => {
    const { fixtureFn } = await getFixture();
    expect(fixtureFn).toBeTypeOf('function');

    await fixtureFn(
      {
        task: {
          name: 'creates user',
          file: { name: 'user.test.ts' },
          suite: { name: 'UserService' },
          meta: {},
        },
      },
      async () => {},
    );

    expect(createdSpans).toHaveLength(1);
    expect(createdSpans[0].end).toHaveBeenCalledTimes(1);
  });

  it('annotates the test with the trace id so reporters can link to it', async () => {
    const { fixtureFn } = await getFixture();
    const annotate = vi.fn(async () => {});

    await fixtureFn(
      {
        task: {
          name: 'annotated',
          file: { name: 'a.test.ts' },
          suite: { name: '' },
          meta: {},
        },
        annotate,
      },
      async () => {},
    );

    expect(annotate).toHaveBeenCalledWith('trace-1', 'otel-trace');
  });

  it('annotates with the backend trace URL when one is configured', async () => {
    const { resolveTraceUrl } = await import('autotel');
    vi.mocked(resolveTraceUrl).mockReturnValueOnce(
      'https://grafana.example.com/explore?traceId=trace-1',
    );

    const { fixtureFn } = await getFixture();
    const annotate = vi.fn(async () => {});

    await fixtureFn(
      {
        task: {
          name: 'annotated with url',
          file: { name: 'a.test.ts' },
          suite: { name: '' },
          meta: {},
        },
        annotate,
      },
      async () => {},
    );

    expect(annotate).toHaveBeenCalledWith(
      'https://grafana.example.com/explore?traceId=trace-1',
      'otel-trace',
    );
  });

  it('does not fail the test when annotate rejects', async () => {
    const { fixtureFn } = await getFixture();

    await expect(
      fixtureFn(
        {
          task: {
            name: 'annotate rejects',
            file: { name: 'a.test.ts' },
            suite: { name: '' },
            meta: {},
          },
          annotate: vi.fn(async () => {
            throw new Error('too late to annotate');
          }),
        },
        async () => {},
      ),
    ).resolves.toBeUndefined();
  });

  it('ends the span after the test completes', async () => {
    const { fixtureFn } = await getFixture();

    let spanDuringTest: unknown;

    await fixtureFn(
      {
        task: {
          name: 'test end timing',
          file: { name: 'timing.test.ts' },
          suite: { name: '' },
          meta: {},
        },
      },
      async (span) => {
        spanDuringTest = span;
        // Span should not yet be ended during the test
        expect(createdSpans[0].end).not.toHaveBeenCalled();
      },
    );

    // Span should be ended after use() resolves
    expect(spanDuringTest).toBeDefined();
    expect(createdSpans[0].end).toHaveBeenCalledTimes(1);
  });

  it('sets error status from the failed task result', async () => {
    const { fixtureFn } = await getFixture();
    const error = { name: 'Error', message: 'test failure' };
    const task: Parameters<typeof fixtureFn>[0]['task'] = {
      name: 'failing test',
      file: { name: 'fail.test.ts' },
      suite: { name: '' },
      meta: {},
    };

    // What vitest does with a failing test: catch the error, record it on the
    // task, and resolve use().
    await fixtureFn({ task }, async () => {
      task.result = { state: 'fail', errors: [error] };
    });

    const span = createdSpans[0];
    expect(span.setStatus).toHaveBeenCalledWith({ code: 2 });
    expect(span.recordException).toHaveBeenCalledWith(error);
    expect(span.end).toHaveBeenCalledTimes(1);
  });

  it('never fails a test when the flush rejects, warns once and stops flushing', async () => {
    const { flush } = await import('autotel');
    vi.mocked(flush).mockRejectedValue(new Error('Flush timeout'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockDrainResult = [{ spanId: 'span-1' }];
    const { fixtureFn } = await getFixture();
    const meta: TaskMeta = {};

    for (const name of ['first', 'second']) {
      await expect(
        fixtureFn({ task: { name, meta } }, async () => {}),
      ).resolves.toBeUndefined();
    }

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('Flush timeout');
    // A missing collector costs one timeout, not one per test.
    expect(flush).toHaveBeenCalledTimes(1);
    // Whatever did reach the collector is still drained.
    expect(meta.otelSpans).toEqual([{ spanId: 'span-1' }]);
    warn.mockRestore();
    vi.mocked(flush).mockResolvedValue(undefined);
  });

  it('attaches otelSpans to task.meta when collector returns spans', async () => {
    mockDrainResult = [
      {
        spanId: 'span-1',
        name: 'test:my-test',
        startTimeMs: 1000,
        durationMs: 100,
        status: 'ok',
      },
    ];

    const { fixtureFn } = await getFixture();

    const meta: TaskMeta = {};
    await fixtureFn(
      {
        task: {
          name: 'my-test',
          file: { name: 'test.ts' },
          suite: { name: '' },
          meta,
        },
      },
      async () => {},
    );

    expect(meta.otelSpans).toEqual([
      {
        spanId: 'span-1',
        name: 'test:my-test',
        startTimeMs: 1000,
        durationMs: 100,
        status: 'ok',
      },
    ]);
  });

  it('uses auto: true to activate for every test', async () => {
    const { fixture } = await getFixture();
    expect(Array.isArray(fixture)).toBe(true);
    if (Array.isArray(fixture)) {
      expect(fixture[1]).toEqual({ auto: true });
    }
  });
});

describe('trace context helper re-exports', () => {
  it('re-exports getTraceContext', async () => {
    const mod = await import('./index');
    expect(mod.getTraceContext).toBeTypeOf('function');
  });

  it('re-exports resolveTraceUrl', async () => {
    const mod = await import('./index');
    expect(mod.resolveTraceUrl).toBeTypeOf('function');
  });

  it('re-exports isTracing', async () => {
    const mod = await import('./index');
    expect(mod.isTracing).toBeTypeOf('function');
  });

  it('re-exports enrichWithTraceContext', async () => {
    const mod = await import('./index');
    expect(mod.enrichWithTraceContext).toBeTypeOf('function');
  });
});
