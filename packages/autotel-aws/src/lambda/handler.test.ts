/* oxlint-disable anti-slop/no-module-mocking -- the wrappers import flush() directly; these tests decide when it finishes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { flush } = vi.hoisted(() => ({ flush: vi.fn(async () => {}) }));
vi.mock('autotel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('autotel')>();
  return { ...actual, flush };
});

import { createMockLambdaContext } from '../testing/lambda-harness';
import { traceLambda, wrapHandler } from './handler';
import { tracingMiddleware } from './middleware';

// SAFETY: the fields the wrapper reads; without getRemainingTimeInMillis it
// watches no deadline.
const lambdaContext = {
  functionName: 'fn',
  functionVersion: '$LATEST',
  awsRequestId: 'req-1',
  invokedFunctionArn: 'arn:aws:lambda:eu-west-1:123456789012:function:fn',
} as never;

describe('wrapHandler flush', () => {
  beforeEach(() => flush.mockClear());
  afterEach(() => vi.restoreAllMocks());

  it('flushes after a successful handler', async () => {
    const handler = wrapHandler(async () => ({ statusCode: 200 }));
    await expect(handler({}, lambdaContext)).resolves.toEqual({
      statusCode: 200,
    });
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('flushes even when the handler throws', async () => {
    const handler = wrapHandler(async () => {
      throw new Error('boom');
    });
    await expect(handler({}, lambdaContext)).rejects.toThrow('boom');
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('traceLambda flushes too', async () => {
    const handler = traceLambda(() => async () => 'ok');
    await handler({}, lambdaContext);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('a failing flush never changes the outcome', async () => {
    flush.mockRejectedValueOnce(new Error('flush timeout'));
    const ok = wrapHandler(async () => 'ok');
    await expect(ok({}, lambdaContext)).resolves.toBe('ok');

    flush.mockRejectedValueOnce(new Error('flush timeout'));
    const bad = traceLambda(() => async () => {
      throw new Error('boom');
    });
    await expect(bad({}, lambdaContext)).rejects.toThrow('boom');
  });

  it('can be turned off', async () => {
    const handler = wrapHandler(async () => 'ok', { flush: false });
    await handler({}, lambdaContext);
    expect(flush).not.toHaveBeenCalled();
  });
});

// A timer left running would fire during a later invocation.
describe('the timeout watch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns a late success before Lambda expires if the deadline flush stalls', async () => {
    let finishFlush = () => {};
    const deadlineFlush = new Promise<void>((resolve) => {
      finishFlush = resolve;
    });
    flush.mockClear();
    flush.mockReturnValueOnce(deadlineFlush);
    const handler = wrapHandler(
      () => new Promise<string>((resolve) => setTimeout(resolve, 75, 'ok')),
      { timeoutMargin: 50 },
    );
    const returned = vi.fn();
    const invocation = handler(
      {},
      createMockLambdaContext({ getRemainingTimeInMillis: () => 100 }),
    ).then(returned);

    try {
      await vi.advanceTimersByTimeAsync(50);
      expect(flush).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(49);
      expect(returned).toHaveBeenCalledWith('ok');
    } finally {
      finishFlush();
      await invocation;
    }
  });

  it('counts what the handler does before its first await', async () => {
    flush.mockClear();
    const handler = wrapHandler(
      () => {
        // 60ms of synchronous work.
        vi.advanceTimersByTime(60);
        return new Promise<string>((resolve) => setTimeout(resolve, 35, 'ok'));
      },
      { timeoutMargin: 30 },
    );
    const invocation = handler(
      {},
      createMockLambdaContext({ getRemainingTimeInMillis: () => 100 }),
    );
    // Due at 70, not at 60 + 70.
    await vi.advanceTimersByTimeAsync(10);
    expect(flush).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(25);
    await expect(invocation).resolves.toBe('ok');
  });

  it('is over when a handler throws at once', async () => {
    const handler = wrapHandler(() => {
      throw new Error('boom');
    });
    await expect(handler({}, createMockLambdaContext())).rejects.toThrow(
      'boom',
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is over when the handler returns', async () => {
    let running = 0;
    const handler = wrapHandler(async () => {
      await Promise.resolve();
      running = vi.getTimerCount();
    });
    await handler({}, createMockLambdaContext());
    expect(running).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['after', 'onError'] as const)(
    'is over at the middleware’s %s',
    async (hook) => {
      const middleware = tracingMiddleware();
      const request = {
        event: {},
        context: createMockLambdaContext(),
        response: undefined,
        error: undefined,
        internal: {},
      };
      await middleware.before!(request);
      expect(vi.getTimerCount()).toBe(1);
      await middleware[hook]!(request);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});
