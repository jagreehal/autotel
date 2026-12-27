/**
 * Lambda runs no code once an invocation times out, so its span has to be
 * ended and exported just before. A batch processor that holds spans for ten
 * minutes shows what was really sent.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import {
  logs,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace as otelTrace,
  TraceFlags,
} from '@opentelemetry/api';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  flush,
  init,
  keepMarkedSpans,
  setAutotelTracerProvider,
  trace,
} from 'autotel';
import { SamplingDecision, TracerProvider } from '@opentelemetry/sdk-trace';
import { InMemorySpanExporter } from 'autotel/exporters';
import { BatchSpanProcessor } from 'autotel/processors';
import middy from '@middy/core';
import { createMockLambdaContext } from '../testing/lambda-harness';
import {
  deliverInTime,
  endNearTimeout,
  LambdaNearTimeoutError,
  markNearTimeout,
  watchDeadline,
} from './deadline';
import { traceLambda, wrapHandler } from './handler';
import { getSpanFromRequest, tracingMiddleware } from './middleware';

/** Holds every export until released, as a slow collector would. */
class StallingExporter extends InMemorySpanExporter {
  stall: Promise<void> | undefined;

  override export(
    ...[batch, done]: Parameters<InMemorySpanExporter['export']>
  ) {
    super.export(batch, (result) => {
      void Promise.resolve(this.stall).then(() => done(result));
    });
  }
}

const exporter = new StallingExporter();
const spans = () => exporter.getFinishedSpans();

/** Called 80ms before its timeout, with a 40ms margin: ended after 40ms. */
const lambdaContext = createMockLambdaContext({
  functionName: 'fn',
  getRemainingTimeInMillis: () => 80,
});
const config = { timeoutMargin: 40 };
const PAST_DEADLINE = 70;

const nearTimeout = {
  status: {
    code: SpanStatusCode.ERROR,
    message: expect.stringMatching(
      /^Still running with \d+ms left before the Lambda timeout$/u,
    ),
  },
  attributes: expect.objectContaining({
    'lambda.near_timeout': true,
    'error.type': 'timeout',
  }),
};

let sampling = true;

beforeAll(() => {
  init({
    service: 'deadline-test',
    sampler: { shouldSample: () => sampling },
    // Core then exports at the end of a root span too, which must not stall.
    forceFlushOnShutdown: true,
    spanProcessors: [
      new BatchSpanProcessor({ exporter, scheduledDelayMillis: 600_000 }),
    ],
  });
});

beforeEach(() => exporter.reset());

describe('watchDeadline', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const watch = (remaining: number, margin?: number | false) => {
    const onNearTimeout = vi.fn();
    const cancel = watchDeadline(
      { getRemainingTimeInMillis: () => remaining },
      { margin, onNearTimeout },
    );
    return { onNearTimeout, cancel };
  };

  it.each([
    ['the default margin', 3000, undefined, 2500],
    ['a chosen margin', 3000, 1000, 2000],
    ['half of a timeout shorter than the margin', 400, undefined, 200],
    ['the default margin for one of 0', 3000, 0, 2500],
  ])('fires once at %s', (_what, remaining, margin, at) => {
    const { onNearTimeout } = watch(remaining, margin);
    vi.advanceTimersByTime(at - 1);
    expect(onNearTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(remaining);
    expect(onNearTimeout).toHaveBeenCalledTimes(1);
  });

  it('says how much time is really left when it fires late', () => {
    const { onNearTimeout } = watch(3000);
    // 350ms of blocking work after the timer came due.
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 2850);
    vi.runAllTimers();
    vi.restoreAllMocks();
    expect(onNearTimeout.mock.calls[0]?.[0].message).toContain('150ms left');
  });

  it('starts no timer when off, and leaves none when cancelled', () => {
    watch(3000, false);
    watch(3000).cancel();
    watchDeadline({}, { margin: undefined, onNearTimeout: vi.fn() });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('wrapHandler near the timeout', () => {
  it('exports the span of a handler that never finishes', async () => {
    void wrapHandler(() => new Promise(() => {}), config)({}, lambdaContext);
    await vi.waitFor(() => expect(spans()).toHaveLength(1));
    expect(spans()[0]).toMatchObject(nearTimeout);
  });

  it('still returns the result of a handler that finishes in the time left', async () => {
    const handler = wrapHandler(() => sleep(PAST_DEADLINE, 'late'), config);
    await expect(handler({}, lambdaContext)).resolves.toBe('late');
    expect(spans()).toHaveLength(1);
    expect(spans()[0]).toMatchObject(nearTimeout);
  });

  it('still throws the error of a handler that fails in the time left', async () => {
    const handler = wrapHandler(async () => {
      await sleep(PAST_DEADLINE);
      throw new Error('late');
    }, config);
    await expect(handler({}, lambdaContext)).rejects.toThrow('late');
    expect(spans()).toHaveLength(1);
  });

  it('does not call a rejection with undefined a timeout', async () => {
    const handler = wrapHandler(() => Promise.reject(undefined), config);
    await expect(handler({}, lambdaContext)).rejects.toBeUndefined();
    expect(spans()[0]?.status.code).toBe(SpanStatusCode.ERROR);
    expect(spans()[0]?.attributes).not.toHaveProperty('lambda.near_timeout');
  });

  it('changes nothing for a handler that finishes in time', async () => {
    await wrapHandler(async () => 'ok', config)({}, lambdaContext);
    expect(spans()[0]?.attributes).not.toHaveProperty('lambda.near_timeout');
  });
});

describe('tracingMiddleware near the timeout', () => {
  const request = () => ({
    event: {},
    context: lambdaContext,
    response: { statusCode: 200 },
    error: undefined,
    internal: {},
  });

  it('exports the span once, and leaves it alone if the handler then finishes', async () => {
    const middleware = tracingMiddleware(config);
    const req = request();
    await middleware.before!(req);
    await vi.waitFor(() => expect(spans()).toHaveLength(1));

    await middleware.after!(req);
    expect(spans()).toHaveLength(1);
    expect(spans()[0]).toMatchObject(nearTimeout);
  });

  it('changes nothing for a handler that finishes in time', async () => {
    const middleware = tracingMiddleware(config);
    const req = request();
    await middleware.before!(req);
    await middleware.after!(req);
    await sleep(PAST_DEADLINE);
    expect(spans()).toHaveLength(1);
    expect(spans()[0]?.status.code).toBe(SpanStatusCode.OK);
  });

  it('is not a timeout when another middleware answers early', async () => {
    const handler = middy(async () => 'handled')
      .use(tracingMiddleware(config))
      .use({ before: async () => 'cached' });
    await expect(handler({}, lambdaContext)).resolves.toBe('cached');
    await sleep(PAST_DEADLINE);
    expect(spans()).toEqual([]);
  });
});

it.each([
  [
    'traceLambda',
    () =>
      traceLambda(
        (ctx) => () => {
          ctx.setStatus({ code: SpanStatusCode.OK });
          return new Promise(() => {});
        },
        config,
      ),
  ],
  [
    'tracingMiddleware',
    () =>
      middy(() => new Promise<string>(() => {}))
        .use(tracingMiddleware(config))
        .before((request) => {
          getSpanFromRequest(request)?.setStatus({ code: SpanStatusCode.OK });
        }),
  ],
])('is an error though the handler said OK, in %s', async (_name, create) => {
  // Middy rejects at its own timeout.
  void create()({}, lambdaContext).catch(() => {});
  await vi.waitFor(() => expect(spans()).toHaveLength(1));
  expect(spans()[0]).toMatchObject(nearTimeout);
});

it('says so on a span that has no room for more attributes', async () => {
  void traceLambda(
    (ctx) => () => {
      for (let at = 0; at < 200; at++) ctx.setAttribute(`own.${at}`, at);
      return new Promise(() => {});
    },
    config,
  )({}, lambdaContext);
  await vi.waitFor(() => expect(spans()).toHaveLength(1));
  expect(spans()[0]?.attributes['own.150']).toBeUndefined();
  expect(spans()[0]).toMatchObject(nearTimeout);
});

describe.each([true, false])(
  'an isolated provider (sampled: %s)',
  (sampled) => {
    const isolated = new InMemorySpanExporter();
    beforeEach(() => {
      sampling = sampled;
      setAutotelTracerProvider(
        new TracerProvider({
          sampler: keepMarkedSpans({
            shouldSample: () => ({
              decision: sampled
                ? SamplingDecision.RECORD_AND_SAMPLED
                : SamplingDecision.NOT_RECORD,
            }),
            toString: () => 'Toggled',
          }),
          spanProcessors: [
            new BatchSpanProcessor({
              exporter: isolated,
              scheduledDelayMillis: 600_000,
            }),
          ],
        }),
      );
    });
    afterEach(() => {
      sampling = true;
      setAutotelTracerProvider(null);
      isolated.reset();
    });

    it.each([
      ['wrapHandler', () => wrapHandler(() => new Promise(() => {}), config)],
      [
        'tracingMiddleware',
        () =>
          middy(() => new Promise<string>(() => {})).use(
            tracingMiddleware(config),
          ),
      ],
    ])('gets the timed-out span of %s', async (_name, create) => {
      // Middy rejects at its own timeout.
      void create()({}, lambdaContext).catch(() => {});
      await vi.waitFor(() =>
        expect(isolated.getFinishedSpans()).toHaveLength(1),
      );
      expect(isolated.getFinishedSpans()[0]).toMatchObject(nearTimeout);
      await flush();
      expect(spans()).toEqual([]);
    });
  },
);

describe('an invocation the head sampler dropped', () => {
  beforeEach(() => {
    sampling = false;
  });
  afterEach(() => {
    sampling = true;
  });

  it.each([
    ['wrapHandler', () => wrapHandler(() => new Promise(() => {}), config)],
    [
      'tracingMiddleware',
      () =>
        middy(() => new Promise<string>(() => {})).use(
          tracingMiddleware(config),
        ),
    ],
  ])('still leaves a span when it times out in %s', async (_name, create) => {
    const calledAt = Date.now();
    // Middy rejects at its own timeout.
    void create()({}, lambdaContext).catch(() => {});
    await vi.waitFor(() => expect(spans()).toHaveLength(1));
    const [span] = spans();
    expect(span).toMatchObject({ ...nearTimeout, name: 'lambda.fn' });
    expect(span?.attributes['faas.name']).toBe('fn');
    // It covers the invocation, not the moment it was noticed.
    const startedAt = span!.startTime[0] * 1000 + span!.startTime[1] / 1e6;
    expect(Math.abs(startedAt - calledAt)).toBeLessThan(20);
  });

  it('counts a span that is recorded but not sampled as dropped', () => {
    const span = otelTrace.wrapSpanContext({
      traceId: '0af7651916cd43dd8448eb211c80319c',
      spanId: 'b7ad6b7169203331',
      traceFlags: TraceFlags.NONE,
    });
    vi.spyOn(span, 'isRecording').mockReturnValue(true);
    const end = vi.spyOn(span, 'end');
    endNearTimeout(
      span,
      {
        invocation: { name: 'lambda.fn', kind: undefined, attributes: {} },
        parent: ROOT_CONTEXT,
        startedAt: Date.now(),
      },
      new LambdaNearTimeoutError(40),
    );
    return vi.waitFor(async () => {
      await flush();
      expect(spans()).toHaveLength(1);
      expect(spans()[0]).toMatchObject(nearTimeout);
      expect(end).toHaveBeenCalledOnce();
    });
  });

  it('does not mark the span it was called in', async () => {
    sampling = true;
    const tracer = otelTrace.getTracer('caller');
    await tracer.startActiveSpan('caller', async (caller) => {
      sampling = false;
      void wrapHandler(() => new Promise(() => {}), config)({}, lambdaContext);
      await sleep(PAST_DEADLINE);
      caller.end();
    });
    await flush();
    const named = (name: string) => spans().find((span) => span.name === name);
    expect(named('lambda.fn')).toMatchObject(nearTimeout);
    expect(named('caller')?.attributes).toEqual({});
  });

  it('takes a span whose status and attributes cannot be written', () => {
    const span = Object.defineProperties(
      otelTrace.wrapSpanContext({
        traceId: '0af7651916cd43dd8448eb211c80319c',
        spanId: 'b7ad6b7169203331',
        traceFlags: TraceFlags.SAMPLED,
      }),
      {
        status: { get: () => ({ code: SpanStatusCode.UNSET }) },
        attributes: { get: () => Object.freeze({}) },
      },
    );
    const setStatus = vi.spyOn(span, 'setStatus');
    markNearTimeout(span, new LambdaNearTimeoutError(40));
    expect(setStatus).toHaveBeenCalledWith(nearTimeout.status);
  });

  it('stays in the trace TRACEPARENT names', async () => {
    const traceId = '0af7651916cd43dd8448eb211c80319c';
    vi.stubEnv('TRACEPARENT', `00-${traceId}-b7ad6b7169203331-01`);
    try {
      void wrapHandler(() => new Promise(() => {}), config)({}, lambdaContext);
      await vi.waitFor(() => expect(spans()).toHaveLength(1));
      expect(spans()[0]?.spanContext().traceId).toBe(traceId);
      expect(spans()[0]?.parentSpanContext?.spanId).toBe('b7ad6b7169203331');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('leaves none when it finishes in time', async () => {
    await wrapHandler(async () => 'ok', config)({}, lambdaContext);
    await sleep(PAST_DEADLINE);
    expect(spans()).toEqual([]);
  });
});

describe('a collector that stalls', () => {
  let release = () => {};
  beforeEach(() => {
    exporter.stall = new Promise((resolve) => {
      release = resolve;
    });
  });
  afterEach(() => {
    release();
    exporter.stall = undefined;
  });

  /** Well past the 80ms timeout, well before flush gives up by itself. */
  const orTimeOut = <T>(invocation: Promise<T>) =>
    Promise.race([invocation, sleep(500, 'timed out')]);

  it.each([
    ['in time', 10, true],
    ['past the deadline', PAST_DEADLINE - 15, true],
    ['past the deadline, with flush off', PAST_DEADLINE - 15, false],
  ])(
    'does not cost a handler that finishes %s its result',
    async (_when, ms, flush) => {
      const handler = wrapHandler(() => sleep(ms, 'ok'), { ...config, flush });
      await expect(orTimeOut(handler({}, lambdaContext))).resolves.toBe('ok');
    },
  );

  it.each([10, PAST_DEADLINE - 15])(
    'does not hold up the middleware after %sms',
    async (ms) => {
      const middleware = tracingMiddleware(config);
      const req = {
        event: {},
        context: lambdaContext,
        response: {},
        error: undefined,
        internal: {},
      };
      await middleware.before!(req);
      await sleep(ms);
      const after = Promise.resolve(middleware.after!(req)).then(() => 'ok');
      await expect(orTimeOut(after)).resolves.toBe('ok');
    },
  );
});

it('waits for a slow export when init() asks for one, past the limit of flush()', async () => {
  exporter.stall = sleep(2300);
  try {
    const startedAt = performance.now();
    await wrapHandler(async () => 'ok')(
      {},
      createMockLambdaContext({ getRemainingTimeInMillis: () => 20_000 }),
    );
    expect(performance.now() - startedAt).toBeGreaterThan(2200);
  } finally {
    exporter.stall = undefined;
  }
});

describe('with flush off', () => {
  const batch = () => vi.spyOn(BatchSpanProcessor.prototype, 'forceFlush');
  afterEach(() => vi.restoreAllMocks());

  it('delivers what init() asks of a root span', async () => {
    const forceFlush = batch();
    await wrapHandler(async () => 'ok', { flush: false })({}, lambdaContext);
    expect(forceFlush).toHaveBeenCalledTimes(1);
  });

  it('exports what a span processor logs while it is flushed', async () => {
    let logged = 0;
    const exported: number[] = [];
    batch().mockImplementation(async () => {
      await sleep(20);
      logged += 1;
    });
    const original = logs.getLoggerProvider();
    logs.disable();
    const provider = {
      getLogger: original.getLogger.bind(original),
      forceFlush: async () => void exported.push(logged),
    };
    logs.setGlobalLoggerProvider(provider);
    await wrapHandler(async () => 'ok')(
      {},
      createMockLambdaContext({ getRemainingTimeInMillis: () => 30_000 }),
    );
    logs.disable();
    logs.setGlobalLoggerProvider(original);
    expect(exported.at(-1)).toBeGreaterThan(0);
  });

  it('delivers nothing for an invocation the sampler dropped', async () => {
    const forceFlush = batch();
    sampling = false;
    try {
      await wrapHandler(async () => 'ok', { flush: false })({}, lambdaContext);
    } finally {
      sampling = true;
    }
    expect(forceFlush).not.toHaveBeenCalled();
  });

  it('leaves that to the local span it runs inside', async () => {
    const forceFlush = batch();
    let inside = -1;
    await trace.run('outer', async () => {
      await wrapHandler(async () => 'ok', { flush: false })({}, lambdaContext);
      inside = forceFlush.mock.calls.length;
    });
    expect(inside).toBe(0);
  });
});

describe('a time or margin that is no use', () => {
  it.each([
    ['a NaN margin', 60_000, Number.NaN],
    ['no limit', Infinity, undefined],
    ['more than a timer holds', Number.MAX_SAFE_INTEGER, undefined],
  ])('does not end a span at once for %s', async (_case, remaining, margin) => {
    const onNearTimeout = vi.fn();
    const cancel = watchDeadline(
      { getRemainingTimeInMillis: () => remaining },
      { margin, onNearTimeout },
    );
    await sleep(20);
    cancel();
    expect(onNearTimeout).not.toHaveBeenCalled();
  });
});

it('sends what ends while an earlier delivery is stuck', async () => {
  let release = () => {};
  const stuck = new Promise<void>((resolve) => {
    release = resolve;
  });
  const deliver = vi.fn(async () => {});
  deliver.mockReturnValueOnce(stuck);
  const send = deliverInTime({ getRemainingTimeInMillis: () => 100 }, deliver);
  void send();
  await send();
  expect(deliver).toHaveBeenCalledTimes(2);
  release();
});

describe('with flush: false', () => {
  const unflushed = { ...config, flush: false };

  it('still sends the span of a handler that never finishes', async () => {
    const handler = wrapHandler(() => new Promise(() => {}), unflushed);
    // Inside a local span, whose own end would deliver a root's telemetry.
    void trace.run('caller', () => handler({}, lambdaContext));
    await sleep(PAST_DEADLINE);
    expect(spans()).toMatchObject([nearTimeout]);
  });

  it('still sends the span of a middleware invocation that never finishes', async () => {
    const handler = middy(() => new Promise(() => {})).use(
      tracingMiddleware(unflushed),
    );
    // Middy gives up at the timeout itself.
    handler({}, lambdaContext).catch(() => {});
    await sleep(PAST_DEADLINE);
    expect(spans()).toMatchObject([nearTimeout]);
  });
});
