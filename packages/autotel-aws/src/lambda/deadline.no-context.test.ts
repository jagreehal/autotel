/**
 * An isolated provider in an application that registered no OpenTelemetry
 * itself: there is no context manager, so no span is ever the active one.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import middy from '@middy/core';
import { ROOT_CONTEXT, trace as otelTrace } from '@opentelemetry/api';
import { TracerProvider } from '@opentelemetry/sdk-trace';
import { AdaptiveSampler, setAutotelTracerProvider } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { BatchSpanProcessor } from 'autotel/processors';
import { TailSamplingSpanProcessor } from 'autotel/tail-sampling-processor';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createMockLambdaContext } from '../testing/lambda-harness';
import { traceLambda } from './handler';
import { getSpanFromRequest, tracingMiddleware } from './middleware';

const exporter = new InMemorySpanExporter();
const lambdaContext = createMockLambdaContext({
  functionName: 'fn',
  getRemainingTimeInMillis: () => 80,
});
const config = { timeoutMargin: 40 };
const nearTimeout = {
  attributes: expect.objectContaining({ 'lambda.near_timeout': true }),
};
let provider: TracerProvider;

beforeEach(() => {
  exporter.reset();
  provider = new TracerProvider({
    spanProcessors: [
      new TailSamplingSpanProcessor(
        new BatchSpanProcessor({ exporter, scheduledDelayMillis: 600_000 }),
        { sampler: new AdaptiveSampler({ baselineSampleRate: 0 }) },
      ),
    ],
  });
  setAutotelTracerProvider(provider);
});
afterEach(() => setAutotelTracerProvider(null));

it('exports one span for a handler that never finishes', async () => {
  expect(otelTrace.getActiveSpan()).toBeUndefined();
  void traceLambda(() => () => new Promise(() => {}), config)(
    {},
    lambdaContext,
  );
  await sleep(70);
  expect(exporter.getFinishedSpans()).toMatchObject([nearTimeout]);
});

it('keeps the span of a middleware invocation with a child still open', async () => {
  const handler = middy(() => new Promise(() => {}), {
    timeoutEarlyInMillis: 0,
  })
    .use(tracingMiddleware(config))
    .before((request) => {
      const span = getSpanFromRequest(request);
      if (!span) throw new Error('no span');
      provider
        .getTracer('db')
        .startSpan('query', {}, otelTrace.setSpan(ROOT_CONTEXT, span));
    });
  // Middy gives up at the timeout itself.
  handler({}, lambdaContext).catch(() => {});
  await sleep(70);
  expect(exporter.getFinishedSpans()).toMatchObject([nearTimeout]);
});

it('keeps the span of a failure that another onError holds up', async () => {
  const handler = middy(() => {
    throw new Error('no');
  })
    .use(tracingMiddleware(config))
    .use({ onError: () => new Promise(() => {}) })
    .before((request) => {
      const span = getSpanFromRequest(request);
      if (!span) throw new Error('no span');
      provider
        .getTracer('db')
        .startSpan('query', {}, otelTrace.setSpan(ROOT_CONTEXT, span));
    });
  handler({}, lambdaContext).catch(() => {});
  await sleep(70);
  expect(exporter.getFinishedSpans()).toMatchObject([
    { status: { message: 'no' } },
  ]);
});

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

const unreadable = (field: string) =>
  Object.defineProperty(new Error('no'), field, {
    get: () => {
      throw new Error('unreadable');
    },
  });

it.each([
  ['answers and then hangs', new Error('no'), 'no'],
  ['hangs after a rejection with null', null, 'null'],
  ['hangs after one whose code cannot be read', unreadable('code'), 'no'],
  ['hangs after one whose stack cannot be read', unreadable('stack'), 'no'],
  [
    'hangs after one with a structured stack',
    Object.assign(new Error('no'), { stack: { frames: [] } }),
    'no',
  ],
  ['hangs after a revoked proxy', revoked(), expect.any(String)],
  ['hangs after an unprintable one', Object.create(null), '[object Object]'],
])('reports the failure when an onError %s', async (name, thrown, message) => {
  const handler = middy(() => Promise.reject(thrown))
    .use(tracingMiddleware(config))
    .use({
      onError: (request) => {
        if (name.startsWith('answers')) request.earlyResponse = 'sorry';
        return new Promise(() => {});
      },
    });
  handler({}, lambdaContext).catch(() => {});
  await sleep(70);
  const spans = exporter.getFinishedSpans();
  expect(spans).toMatchObject([{ status: { message } }]);
  expect(spans[0]?.attributes['lambda.near_timeout']).toBeUndefined();
});
