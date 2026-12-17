/**
 * `tracingMiddleware` takes `LambdaInstrumentationConfig`, whose `flush`
 * defaults to true because Lambda freezes the sandbox on return. With a batch
 * processor that would hold the span for ten minutes, the span is exported
 * only if the middleware flushed it.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { BatchSpanProcessor } from 'autotel/processors';
import { createMockLambdaContext } from '../testing/lambda-harness';
import { tracingMiddleware } from './middleware';

const exporter = new InMemorySpanExporter();

function request(error?: Error) {
  return {
    event: {},
    context: createMockLambdaContext({ functionName: 'fn' }),
    response: error ? undefined : { statusCode: 200 },
    error,
    internal: {},
  };
}

const exportedNames = () => exporter.getFinishedSpans().map((s) => s.name);

describe('tracingMiddleware flush', () => {
  beforeAll(() => {
    init({
      service: 'middleware-flush-test',
      spanProcessors: [
        new BatchSpanProcessor({ exporter, scheduledDelayMillis: 600_000 }),
      ],
    });
  });

  beforeEach(() => exporter.reset());

  it('exports the span before returning after a successful invocation', async () => {
    const middleware = tracingMiddleware();
    const req = request();
    await middleware.before!(req);
    await middleware.after!(req);
    expect(exportedNames()).toEqual(['lambda.fn']);
  });

  it('exports it after onError too', async () => {
    const middleware = tracingMiddleware();
    const req = request(new Error('boom'));
    await middleware.before!(req);
    await middleware.onError!(req);
    expect(exportedNames()).toEqual(['lambda.fn']);
  });

  it('leaves it to the batch with flush: false', async () => {
    const middleware = tracingMiddleware({ flush: false });
    const req = request();
    await middleware.before!(req);
    await middleware.after!(req);
    expect(exportedNames()).toEqual([]);
  });
});
