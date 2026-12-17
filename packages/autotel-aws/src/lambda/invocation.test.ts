import { beforeAll, beforeEach, expect, it } from 'vitest';
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';
import { createMockLambdaContext } from '../testing/lambda-harness';
import { traceLambda, wrapHandler } from './handler';
import { responseAttributes } from './invocation';

const exporter = new InMemorySpanExporter();
const lambdaContext = createMockLambdaContext({ functionName: 'fn' });
const lastSpan = () => exporter.getFinishedSpans().at(-1)!;

beforeAll(() => {
  init({
    service: 'invocation-test',
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });
});

beforeEach(() => exporter.reset());

it('records the response for traceLambda as it does for wrapHandler', async () => {
  const config = { captureResponse: true };
  await traceLambda(() => async () => ({ ok: 1 }), config)({}, lambdaContext);
  expect(lastSpan().attributes['lambda.response']).toBe('{"ok":1}');

  await wrapHandler(async () => ({ ok: 2 }), config)({}, lambdaContext);
  expect(lastSpan().attributes['lambda.response']).toBe('{"ok":2}');
});

it('records the exception on a failed traceLambda invocation', async () => {
  class PaymentDeclined extends Error {}
  const handler = traceLambda(() => async () => {
    throw new PaymentDeclined('card declined');
  });

  await expect(handler({}, lambdaContext)).rejects.toThrow('card declined');
  expect(lastSpan().attributes).toMatchObject({
    'exception.type': 'PaymentDeclined',
    'exception.message': 'card declined',
  });
});

it('records the size of a response too large to keep', () => {
  expect(responseAttributes({ body: 'x'.repeat(5000) })).toMatchObject({
    'lambda.response.truncated': true,
  });
  expect(responseAttributes(undefined)).toEqual({});
});
