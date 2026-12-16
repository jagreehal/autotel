import { afterEach, describe, expect, it, vi } from 'vitest';

import type { APIRequestContext } from '@playwright/test';
import type { AutotelConfig } from 'autotel';
import type { SerializedSpan } from './index';

/** What the `_otelTestSpan` fixture hands to the request fixture. */
type OtelTestSpanData = {
  apiBaseUrls: Array<string>;
  carrier: Record<string, string>;
  testInfo: { title: string };
};

type Fixtures = {
  _otelWorker?: [
    (
      args: Record<string, never>,
      use: (v: undefined) => Promise<void>,
    ) => Promise<void>,
    { scope: 'worker'; auto: true },
  ];
  _otelTestSpan?: TestSpanFixtureFn | [TestSpanFixtureFn, { scope: 'test' }];
  requestWithTrace?: (
    args: { request: APIRequestContext; _otelTestSpan: OtelTestSpanData },
    use: (wrapped: APIRequestContext) => Promise<void>,
  ) => Promise<void>;
};

type TestSpanFixtureFn = (
  args: Record<string, never>,
  use: (spanData: OtelTestSpanData) => Promise<void>,
  testInfo: {
    annotations: Array<{ type: string; description?: string }>;
    file?: string;
    line?: number;
    project: { name: string };
    title: string;
  },
) => Promise<void>;

/** Holds whatever the module under test passed to `test.extend()`. */
const state: { fixtures?: Fixtures } = Object.create(null);
let spanIdCounter = 0;
let mockDrainResult: unknown[] = [];
let mockInitialized = true;
const initSpy = vi.fn();
const flushSpy = vi.fn(() => Promise.resolve());
const contextWithSpy = vi.fn((_ctx: never, fn: () => Promise<void>) => fn());
const createdSpans: Array<{
  end: ReturnType<typeof vi.fn>;
  recordException: ReturnType<typeof vi.fn>;
  setAttribute: ReturnType<typeof vi.fn>;
  setStatus: ReturnType<typeof vi.fn>;
  spanContext: () => { traceId: string; spanId: string };
}> = [];

vi.mock('@playwright/test', () => ({
  expect,
  test: {
    extend: (fixtures: Fixtures) => {
      state.fixtures = fixtures;
      return fixtures;
    },
  },
}));

vi.mock('autotel', () => ({
  SpanStatusCode: { UNSET: 0, OK: 1, ERROR: 2 },
  isInitialized: () => mockInitialized,
  init: (config: AutotelConfig) => initSpy(config),
  flush: () => flushSpy(),
  context: {
    active: () => ({}),
    with: contextWithSpy,
  },
  getTracer: () => ({
    startSpan: () => {
      const id = String(++spanIdCounter);
      const span = {
        end: vi.fn(),
        recordException: vi.fn(),
        setAttribute: vi.fn(),
        setStatus: vi.fn(),
        spanContext: () => ({ traceId: `trace-${id}`, spanId: `span-${id}` }),
      };
      createdSpans.push(span);
      return span;
    },
  }),
  propagation: {
    inject: (_ctx: never, carrier: Record<string, string>) => {
      carrier.traceparent = '00-testtrace-testspan-01';
    },
  },
  otelTrace: {
    setSpan: () => ({}),
    getSpan: () => undefined,
  },
  getAutotelTracerProvider: vi.fn(() => ({})),
  getTraceContext: vi.fn(() => null),
  resolveTraceUrl: vi.fn(() => undefined),
  isTracing: vi.fn(() => false),
  enrichWithTraceContext: vi.fn((obj: Record<string, string>) => obj),
}));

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

describe('autotel-playwright requestWithTrace.fetch', () => {
  afterEach(() => {
    delete process.env.API_BASE_URL;
    delete process.env.AUTOTEL_PLAYWRIGHT_API_ORIGIN;
    state.fixtures = undefined;
    createdSpans.length = 0;
    spanIdCounter = 0;
    mockDrainResult = [];
    contextWithSpy.mockClear();
    vi.resetModules();
  });

  it('injects trace headers for string URLs', async () => {
    await import('./index');

    const requestWithTraceFixture = state.fixtures?.requestWithTrace;
    expect(requestWithTraceFixture).toBeTypeOf('function');

    const fetchSpy = vi.fn(async () => ({ ok: true }));
    // SAFETY: the fixture only forwards to fetch() on the context it is given.
    const request = { fetch: fetchSpy } as unknown as APIRequestContext;
    let wrapped: any;

    await requestWithTraceFixture?.(
      {
        request,
        _otelTestSpan: {
          apiBaseUrls: ['http://localhost:3000'],
          carrier: { traceparent: '00-testtrace-testspan-01' },
          testInfo: { title: 'fetch string url' },
        },
      },
      async (value) => {
        wrapped = value;
      },
    );

    await wrapped.fetch('http://localhost:3000/health');

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/health',
      expect.objectContaining({
        headers: expect.objectContaining({
          traceparent: '00-testtrace-testspan-01',
          'x-test-name': 'fetch string url',
        }),
      }),
    );
  });

  it('injects trace headers for Playwright Request objects', async () => {
    await import('./index');

    const requestWithTraceFixture = state.fixtures?.requestWithTrace;
    expect(requestWithTraceFixture).toBeTypeOf('function');

    const fetchSpy = vi.fn(async () => ({ ok: true }));
    // SAFETY: the fixture only forwards to fetch() on the context it is given.
    const request = { fetch: fetchSpy } as unknown as APIRequestContext;
    let wrapped: any;

    await requestWithTraceFixture?.(
      {
        request,
        _otelTestSpan: {
          apiBaseUrls: ['http://localhost:3000'],
          carrier: { traceparent: '00-testtrace-testspan-01' },
          testInfo: { title: 'fetch request object' },
        },
      },
      async (value) => {
        wrapped = value;
      },
    );

    const playwrightRequestLike = {
      url: () => 'http://localhost:3000/health',
    };

    await wrapped.fetch(playwrightRequestLike);

    expect(fetchSpy).toHaveBeenCalledWith(
      playwrightRequestLike,
      expect.objectContaining({
        headers: expect.objectContaining({
          traceparent: '00-testtrace-testspan-01',
          'x-test-name': 'fetch request object',
        }),
      }),
    );
  });
});

describe('autotel-playwright annotations', () => {
  afterEach(() => {
    delete process.env.API_BASE_URL;
    delete process.env.AUTOTEL_PLAYWRIGHT_API_ORIGIN;
    state.fixtures = undefined;
    createdSpans.length = 0;
    spanIdCounter = 0;
    mockDrainResult = [];
    contextWithSpy.mockClear();
    vi.resetModules();
  });

  it('supports semicolon-delimited autotel.attribute key-value pairs', async () => {
    await import('./index');

    const spanFixture = state.fixtures?._otelTestSpan;
    const spanFixtureFn = Array.isArray(spanFixture)
      ? spanFixture[0]
      : spanFixture;
    expect(spanFixtureFn).toBeTypeOf('function');

    await spanFixtureFn?.({}, async () => {}, {
      annotations: [
        {
          type: 'autotel.attribute',
          description: 'team=checkout;flow=signup',
        },
      ],
      project: { name: 'chromium' },
      title: 'annotation parsing',
    });

    const span = createdSpans[0];
    expect(span).toBeDefined();
    expect(span.setAttribute).toHaveBeenCalledWith('team', 'checkout');
    expect(span.setAttribute).toHaveBeenCalledWith('flow', 'signup');
  });

  it('annotates the test with the trace id so reporters can link to it', async () => {
    await import('./index');

    const spanFixture = state.fixtures?._otelTestSpan;
    const spanFixtureFn = Array.isArray(spanFixture)
      ? spanFixture[0]
      : spanFixture;

    const annotations: Array<{ type: string; description?: string }> = [];
    await spanFixtureFn?.({}, async () => {}, {
      annotations,
      project: { name: 'chromium' },
      title: 'otel-trace test',
    });

    expect(annotations.find((a) => a.type === 'otel-trace')).toEqual({
      type: 'otel-trace',
      description: 'trace-1',
    }); // The bare id too: the test body has no active span to read it from.
    expect(annotations.find((a) => a.type === 'otel-trace-id')).toEqual({
      type: 'otel-trace-id',
      description: 'trace-1',
    });
  });

  it('annotates with the backend trace URL when one is configured', async () => {
    const { resolveTraceUrl } = await import('autotel');
    vi.mocked(resolveTraceUrl).mockReturnValueOnce(
      'https://grafana.example.com/explore?traceId=trace-1',
    );

    await import('./index');

    const spanFixture = state.fixtures?._otelTestSpan;
    const spanFixtureFn = Array.isArray(spanFixture)
      ? spanFixture[0]
      : spanFixture;

    const annotations: Array<{ type: string; description?: string }> = [];
    await spanFixtureFn?.({}, async () => {}, {
      annotations,
      project: { name: 'chromium' },
      title: 'otel-trace url test',
    });

    expect(annotations.find((a) => a.type === 'otel-trace')?.description).toBe(
      'https://grafana.example.com/explore?traceId=trace-1',
    );
  });

  it('attaches otel-spans annotation to testInfo when collector returns spans', async () => {
    mockDrainResult = [
      {
        spanId: 's1',
        name: 'e2e:test',
        startTimeMs: 1000,
        durationMs: 100,
        status: 'ok',
      },
    ];

    await import('./index');

    const spanFixture = state.fixtures?._otelTestSpan;
    const spanFixtureFn = Array.isArray(spanFixture)
      ? spanFixture[0]
      : spanFixture;

    const annotations: Array<{ type: string; description?: string }> = [];
    await spanFixtureFn?.({}, async () => {}, {
      annotations,
      project: { name: 'chromium' },
      title: 'otel-spans test',
    });

    const spansAnnotation = annotations.find((a) => a.type === 'otel-spans');
    expect(spansAnnotation).toBeDefined();
    expect(JSON.parse(spansAnnotation!.description!)).toEqual([
      {
        spanId: 's1',
        name: 'e2e:test',
        startTimeMs: 1000,
        durationMs: 100,
        status: 'ok',
      },
    ]);
  });

  it('marks the test span as error and records exception when test body throws', async () => {
    await import('./index');

    const spanFixture = state.fixtures?._otelTestSpan;
    const spanFixtureFn = Array.isArray(spanFixture)
      ? spanFixture[0]
      : spanFixture;
    expect(spanFixtureFn).toBeTypeOf('function');

    const testError = new Error('fixture blew up');
    await expect(
      spanFixtureFn?.(
        {},
        async () => {
          throw testError;
        },
        {
          annotations: [],
          project: { name: 'chromium' },
          title: 'failing fixture test',
        },
      ),
    ).rejects.toThrow('fixture blew up');

    const span = createdSpans[0];
    expect(span).toBeDefined();
    expect(span.setStatus).toHaveBeenCalled();
    expect(span.recordException).toHaveBeenCalledWith(testError);
  });

  it('runs test body inside the test span context', async () => {
    await import('./index');

    const spanFixture = state.fixtures?._otelTestSpan;
    const spanFixtureFn = Array.isArray(spanFixture)
      ? spanFixture[0]
      : spanFixture;
    expect(spanFixtureFn).toBeTypeOf('function');

    await spanFixtureFn?.({}, async () => {}, {
      annotations: [],
      project: { name: 'chromium' },
      title: 'context propagation test',
    });

    // Once to build carrier, once to run the test body under the span context.
    expect(contextWithSpy).toHaveBeenCalledTimes(2);
  });
});

describe('autotel-playwright step', () => {
  afterEach(() => {
    createdSpans.length = 0;
    vi.resetModules();
  });

  it('marks step span as error and records exception when the step throws', async () => {
    const { step } = await import('./index');
    const err = new Error('step failed');

    await expect(step('boom', async () => Promise.reject(err))).rejects.toThrow(
      'step failed',
    );

    const stepSpan = createdSpans.at(-1);
    expect(stepSpan).toBeDefined();
    expect(stepSpan?.setStatus).toHaveBeenCalled();
    expect(stepSpan?.recordException).toHaveBeenCalledWith(err);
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

/** What the test-spans endpoint answers with, across these tests. */
type SpansEndpointBody =
  { spans: Array<SerializedSpan> } | { error: string } | { ok: true };

/**
 * A stand-in for the request context createTestSpansClient is handed. It answers
 * `get` and `delete` with one canned response and keeps the spies for assertions.
 */
function makeRequest(responseBody: SpansEndpointBody, status = 200) {
  const mockResponse = {
    ok: () => status >= 200 && status < 300,
    status: () => status,
    json: async () => responseBody,
  };
  const get = vi.fn().mockResolvedValue(mockResponse);
  const del = vi.fn().mockResolvedValue(mockResponse);
  // SAFETY: createTestSpansClient calls get() and delete() and reads ok(),
  // status() and json() off what they resolve to. Nothing else is reached.
  const request = { get, delete: del } as unknown as APIRequestContext;
  return { request, get, delete: del };
}

describe('createTestSpansClient', () => {
  afterEach(() => {
    vi.resetModules();
  });

  it('getSpans calls GET /api/test-spans', async () => {
    const { createTestSpansClient } = await import('./index');
    const mockSpan = {
      name: 'sendMoney.handler',
      spanId: 'abc',
      traceId: 'trace',
      attributes: {},
      status: { code: 0 },
      durationMs: 100,
    };
    const { request: req, ...spies } = makeRequest({ spans: [mockSpan] });
    const client = createTestSpansClient('http://localhost:3100');
    const spans = await client.getSpans(req);
    expect(spies.get).toHaveBeenCalledWith(
      'http://localhost:3100/api/test-spans',
    );
    expect(spans).toHaveLength(1);
    expect(spans[0].name).toBe('sendMoney.handler');
  });

  it('getSpans uses custom path when provided', async () => {
    const { createTestSpansClient } = await import('./index');
    const { request: req, ...spies } = makeRequest({ spans: [] });
    const client = createTestSpansClient('http://localhost:3100', {
      path: '/custom/spans',
    });
    await client.getSpans(req);
    expect(spies.get).toHaveBeenCalledWith(
      'http://localhost:3100/custom/spans',
    );
  });

  it('getSpans throws when response not ok', async () => {
    const { createTestSpansClient } = await import('./index');
    const { request: req } = makeRequest({ error: 'not found' }, 404);
    const client = createTestSpansClient('http://localhost:3100');
    await expect(client.getSpans(req)).rejects.toThrow(
      'GET /api/test-spans failed: 404',
    );
  });

  it('clearSpans calls DELETE /api/test-spans', async () => {
    const { createTestSpansClient } = await import('./index');
    const { request: req, ...spies } = makeRequest({ ok: true });
    const client = createTestSpansClient('http://localhost:3100');
    await client.clearSpans(req);
    expect(spies.delete).toHaveBeenCalledWith(
      'http://localhost:3100/api/test-spans',
    );
  });

  it('clearSpans uses custom path when provided', async () => {
    const { createTestSpansClient } = await import('./index');
    const { request: req, ...spies } = makeRequest({ ok: true });
    const client = createTestSpansClient('http://localhost:3100', {
      path: '/custom/spans',
    });
    await client.clearSpans(req);
    expect(spies.delete).toHaveBeenCalledWith(
      'http://localhost:3100/custom/spans',
    );
  });

  it('clearSpans throws when response not ok', async () => {
    const { createTestSpansClient } = await import('./index');
    const { request: req } = makeRequest({ error: 'not found' }, 404);
    const client = createTestSpansClient('http://localhost:3100');
    await expect(client.clearSpans(req)).rejects.toThrow(
      'DELETE /api/test-spans failed: 404',
    );
  });

  it('strips trailing slash from baseUrl', async () => {
    const { createTestSpansClient } = await import('./index');
    const { request: req, ...spies } = makeRequest({ spans: [] });
    const client = createTestSpansClient('http://localhost:3100/');
    await client.getSpans(req);
    expect(spies.get).toHaveBeenCalledWith(
      'http://localhost:3100/api/test-spans',
    );
  });
});

describe('worker initialization', () => {
  afterEach(() => {
    delete process.env.AUTOTEL_PLAYWRIGHT_INIT;
    mockInitialized = true;
    initSpy.mockClear();
    flushSpy.mockClear();
    state.fixtures = undefined;
    vi.restoreAllMocks();
    vi.resetModules();
  });

  async function workerOptionsFrom(options: AutotelConfig) {
    const { createGlobalSetup } = await import('./index');
    await createGlobalSetup(options)();
    return JSON.parse(process.env.AUTOTEL_PLAYWRIGHT_INIT ?? '');
  }

  async function runWorker(body: () => Promise<void> = async () => {}) {
    await import('./index');
    const [fixture, options] = state.fixtures?._otelWorker ?? [];
    await fixture?.({}, body);
    return options;
  }

  it('passes the plain-data options on to workers, without the runner debug default', async () => {
    class Processor {}

    expect(
      await workerOptionsFrom({
        service: 'checkout-e2e',
        endpoint: 'http://localhost:4318',
        // SAFETY: a stand-in instance; only its class matters here.
        spanProcessors: [new Processor() as never],
      }),
    ).toEqual({ service: 'checkout-e2e', endpoint: 'http://localhost:4318' });
  });

  it('omits unset nested values and keeps the rest of the option', async () => {
    expect(
      await workerOptionsFrom({
        service: 'checkout-e2e',
        resourceAttributes: { team: 'checkout', environment: undefined },
      }),
    ).toEqual({
      service: 'checkout-e2e',
      resourceAttributes: { team: 'checkout' },
    });
  });

  it('initializes a worker that has no provider from what globalSetup passed', async () => {
    mockInitialized = false;
    process.env.AUTOTEL_PLAYWRIGHT_INIT = JSON.stringify({ service: 'e2e' });

    await runWorker();

    expect(initSpy).toHaveBeenCalledWith({ service: 'e2e' });
  });

  it('leaves a worker that already has a provider alone', async () => {
    process.env.AUTOTEL_PLAYWRIGHT_INIT = JSON.stringify({ service: 'e2e' });

    await runWorker();

    expect(initSpy).not.toHaveBeenCalled();
  });

  it('warns when nothing initialized the worker', async () => {
    mockInitialized = false;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await runWorker();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('not initialized in this worker');
  });

  it('runs once per worker and flushes after its tests', async () => {
    const options = await runWorker(async () => {
      expect(flushSpy).not.toHaveBeenCalled();
    });

    expect(options).toEqual({ scope: 'worker', auto: true });
    expect(flushSpy).toHaveBeenCalledTimes(1);
  });
});
