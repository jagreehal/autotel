/** What one invocation leaves behind for the next one in the same sandbox. */
import { setTimeout as sleep } from 'node:timers/promises';
import middy from '@middy/core';
import { logs, trace as otelTrace } from '@opentelemetry/api';
import {
  TraceIdRatioBasedSampler,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { init, keepMarkedSpans, track } from 'autotel';
import { configure, resetConfig } from 'autotel/config';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createMockLambdaContext } from '../testing/lambda-harness';
import { injectTraceContext } from 'autotel/http';
import { traceLambda, wrapHandler } from './handler';
import { tracingMiddleware } from './middleware';

const exporter = new InMemorySpanExporter();
const delivered: string[] = [];
/** The trace that is active when the subscriber gets an event. */
const carried: Array<string | undefined> = [];
const seen: Array<string | undefined> = [];
const contextOf = (awsRequestId: string, remaining = () => 80) =>
  createMockLambdaContext({
    awsRequestId,
    getRemainingTimeInMillis: remaining,
  });
const config = { timeoutMargin: 40 };
const timedOut = () =>
  exporter
    .getFinishedSpans()
    .filter((span) => span.attributes['lambda.near_timeout']);

beforeAll(() => {
  init({
    service: 'reuse',
    spanProcessor: new SimpleSpanProcessor({ exporter }),
    subscribers: [
      {
        name: 'slow',
        trackEvent: async (name: string) => {
          carried.push(injectTraceContext({}).baggage);
          seen.push(otelTrace.getActiveSpan()?.spanContext().traceId);
          await sleep(2300);
          delivered.push(name);
        },
        trackFunnelStep: async () => {},
        trackOutcome: async () => {},
        trackValue: async () => {},
      },
    ],
  });
});
beforeEach(() => exporter.reset());

const failing = middy(() => {
  throw new Error('no');
})
  .use({
    onError: () => {
      throw new Error('handled badly');
    },
  })
  .use(tracingMiddleware(config))
  .use({
    onError: () => {
      throw new Error('handled badly');
    },
  });

it('does not call a failed invocation timed out once the next one runs', async () => {
  await expect(failing({}, contextOf('1'))).rejects.toThrow('handled badly');
  await expect(
    failing(
      {},
      contextOf('2', () => 9e5),
    ),
  ).rejects.toThrow();
  await sleep(70);
  expect(timedOut()).toEqual([]);
});

it('does not call an invocation timed out after its timeout', async () => {
  let left = 80;
  await expect(
    failing(
      {},
      contextOf('3', () => left),
    ),
  ).rejects.toThrow();
  left = -5;
  await sleep(70);
  expect(timedOut()).toEqual([]);
});

it('lets go of an invocation answered early when the next one starts', async () => {
  const cached = middy(() => 'answer')
    .use(tracingMiddleware(config))
    .before((request) => {
      request.earlyResponse = 'cached';
    });
  const cleared = vi.spyOn(globalThis, 'clearTimeout');
  await cached({}, contextOf('4'));
  const before = cleared.mock.calls.length;
  await cached({}, contextOf('5'));
  expect(cleared.mock.calls.length).toBeGreaterThan(before);
});

it('keeps watching each of the invocations that run side by side', async () => {
  vi.stubEnv('AWS_LAMBDA_MAX_CONCURRENCY', '10');
  const stuck = middy(() => new Promise(() => {}), {
    timeoutEarlyInMillis: 0,
  }).use(tracingMiddleware(config));
  for (const id of ['6', '7']) stuck({}, contextOf(id)).catch(() => {});
  await sleep(70);
  vi.unstubAllEnvs();
  expect(timedOut()).toHaveLength(2);
});

it('reports the failure, not a timeout, where onError never got to it', async () => {
  vi.stubEnv('AWS_LAMBDA_MAX_CONCURRENCY', '10');
  await expect(failing({}, contextOf('9'))).rejects.toThrow('handled badly');
  await sleep(70);
  vi.unstubAllEnvs();
  expect(timedOut()).toEqual([]);
  expect(exporter.getFinishedSpans()).toMatchObject([
    { status: { message: 'handled badly' } },
  ]);
});

it('reports a failure whose onError has a response and hangs', async () => {
  const handler = middy(() => {
    throw new Error('no');
  })
    .use(tracingMiddleware(config))
    .use({
      onError: async (request) => {
        request.response = 'sorry';
        await new Promise(() => {});
      },
    });
  void handler({}, contextOf('13'));
  await sleep(70);
  expect(exporter.getFinishedSpans()).toMatchObject([
    { status: { message: 'no' } },
  ]);
});

it('makes the span of a dropped invocation with the configured tracer', async () => {
  const own = new InMemorySpanExporter();
  const provider = new TracerProvider({
    sampler: keepMarkedSpans(new TraceIdRatioBasedSampler(0)),
    spanProcessors: [new SimpleSpanProcessor({ exporter: own })],
  });
  configure({ tracer: provider.getTracer('own') });
  try {
    void wrapHandler(() => new Promise(() => {}), config)({}, contextOf('10'));
    await sleep(70);
  } finally {
    resetConfig();
  }
  expect(own.getFinishedSpans()).toHaveLength(1);
  expect(timedOut()).toEqual([]);
});

it('delivers events within the invocation, for what a subscriber logs', async () => {
  seen.length = 0;
  const handler = traceLambda(
    (ctx) => async () => {
      ctx.setBaggage('tenant', 'acme');
      track('order.placed');
    },
    { flush: false },
  );
  await handler(
    {},
    contextOf('11', () => 30_000),
  );
  expect(carried.at(-1)).toContain('tenant=acme');
  const [span] = exporter.getFinishedSpans();
  expect(seen).toEqual([span?.spanContext().traceId]);
});

it('exports what a slow subscriber logs', async () => {
  const flushed: number[] = [];
  const original = logs.getLoggerProvider();
  logs.disable();
  const provider = {
    getLogger: original.getLogger.bind(original),
    forceFlush: async () => {
      const count = delivered.length;
      await sleep(200);
      flushed.push(count);
    },
  };
  logs.setGlobalLoggerProvider(provider);
  delivered.length = 0;
  await wrapHandler(async () => track('order.placed'))(
    {},
    contextOf('12', () => 30_000),
  );
  logs.disable();
  logs.setGlobalLoggerProvider(original);
  expect(flushed.at(-1)).toBe(1);
});

it('starts to export with little time left, whatever a subscriber does', async () => {
  const forceFlush = vi.spyOn(SimpleSpanProcessor.prototype, 'forceFlush');
  await wrapHandler(async () => track('order.placed'))(
    {},
    contextOf('15', () => 200),
  );
  const calls = forceFlush.mock.calls.length;
  forceFlush.mockRestore();
  expect(calls).toBeGreaterThan(0);
});

it('waits for a slow subscriber as init() asks', async () => {
  delivered.length = 0;
  const handler = wrapHandler(async () => track('order.placed'));
  await handler(
    {},
    contextOf('8', () => 30_000),
  );
  expect(delivered.at(-1)).toBe('order.placed');
});
