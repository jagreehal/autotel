/**
 * A tail sampler holds a trace until its last span ends. In a handler that
 * times out, that span never ends.
 */
import { trace } from '@opentelemetry/api';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { AdaptiveSampler } from 'autotel/sampling';
import { BatchSpanProcessor } from 'autotel/processors';
import { TailSamplingSpanProcessor } from 'autotel/tail-sampling-processor';
import { createMockLambdaContext } from '../testing/lambda-harness';
import { wrapHandler } from './handler';
import { getContextFromRequest, tracingMiddleware } from './middleware';

const exporter = new InMemorySpanExporter();
const lambdaContext = createMockLambdaContext({
  functionName: 'fn',
  getRemainingTimeInMillis: () => 80,
});
const config = { timeoutMargin: 40 };
const query = () => trace.getTracer('db').startSpan('query');
const exported = () => exporter.getFinishedSpans().map((span) => span.name);

beforeAll(() => {
  const sampler = new AdaptiveSampler({ baselineSampleRate: 0 });
  init({
    service: 'deadline-tail-sampling-test',
    sampler,
    spanProcessors: [
      new TailSamplingSpanProcessor(
        new BatchSpanProcessor({ exporter, scheduledDelayMillis: 600_000 }),
        { sampler },
      ),
    ],
  });
});

beforeEach(() => exporter.reset());

it('wrapHandler exports its span while a query is still open', async () => {
  void wrapHandler(() => {
    query();
    return new Promise(() => {});
  }, config)({}, lambdaContext);
  await vi.waitFor(() => expect(exported()).toHaveLength(1));
  expect(exported()).not.toContain('query');
});

it('tracingMiddleware exports its span while a query is still open', async () => {
  const request = {
    event: {},
    context: lambdaContext,
    response: undefined,
    error: undefined,
    internal: {},
  };
  await tracingMiddleware(config).before!(request);
  trace.getTracer('db').startSpan('query', {}, getContextFromRequest(request));
  await vi.waitFor(() => expect(exported()).toHaveLength(1));
  expect(exported()).not.toContain('query');
});
