import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDrainPipeline,
  DrainDeliveryError,
  type DrainDropReason,
} from './drain-pipeline';
import { defineHttpDrain } from './drain-toolkit';
import { fetchDouble } from './testing/doubles';

describe('createDrainPipeline', () => {
  it('batches by size and sends to drain', async () => {
    const batchDrain = vi.fn(async () => {});
    const pipeline = createDrainPipeline<number>({
      batch: { size: 2, intervalMs: 1000 },
    });
    const drain = pipeline(batchDrain);

    drain(1);
    drain(2);
    await new Promise((resolve) => setImmediate(resolve));

    expect(batchDrain).toHaveBeenCalledTimes(1);
    expect(batchDrain).toHaveBeenCalledWith([1, 2]);
    expect(drain.pending).toBe(0);
  });

  it('retries failed batches and eventually succeeds', async () => {
    let attempts = 0;
    const batchDrain = vi.fn(async () => {
      attempts++;
      if (attempts < 2) throw new Error('temporary');
    });

    const pipeline = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 1000 },
      retry: {
        maxAttempts: 3,
        initialDelayMs: 1,
        maxDelayMs: 2,
        backoff: 'fixed',
        jitter: false,
      },
    });
    const drain = pipeline(batchDrain);

    drain(42);
    await drain.flush();

    expect(batchDrain).toHaveBeenCalledTimes(2);
    expect(drain.pending).toBe(0);
  });

  it('drops overflowed events based on policy', async () => {
    const dropped: number[] = [];
    const batchDrain = vi.fn(async () => {});
    const pipeline = createDrainPipeline<number>({
      batch: { size: 10, intervalMs: 1000 },
      maxBufferSize: 2,
      dropPolicy: 'oldest',
      onDropped: (events) => dropped.push(...events),
    });
    const drain = pipeline(batchDrain);

    drain(1);
    drain(2);
    drain(3); // drops 1

    expect(dropped).toEqual([1]);
    expect(drain.stats().dropped['buffer-full']).toBe(1);
    expect(drain.pending).toBe(2);

    await drain.flush();
    expect(batchDrain).toHaveBeenCalledWith([2, 3]);
  });

  it('drops permanent failures without retrying them', async () => {
    const error = new Error('bad request');
    const batchDrain = vi.fn(async () => {
      throw error;
    });
    const onDropped = vi.fn();
    const shouldRetry = vi.fn(() => false);
    const drain = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 1000 },
      retry: {
        maxAttempts: 3,
        initialDelayMs: 1,
        jitter: false,
        shouldRetry,
      },
      onDropped,
    })(batchDrain);

    drain(7);
    await drain.flush();

    expect(batchDrain).toHaveBeenCalledTimes(1);
    expect(shouldRetry).toHaveBeenCalledWith(error, 1, [7]);
    expect(onDropped).toHaveBeenCalledWith([7], error, 'rejected');
  });

  it('stops deterministically when retry classification throws', async () => {
    const classifierError = new Error('classifier failed');
    const batchDrain = vi.fn(async () => {
      throw new Error('transient');
    });
    const onDropped = vi.fn();
    const drain = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 1000 },
      retry: {
        maxAttempts: 3,
        initialDelayMs: 1,
        jitter: false,
        shouldRetry: () => {
          throw classifierError;
        },
      },
      onDropped,
    })(batchDrain);

    drain(9);
    await drain.flush();

    expect(batchDrain).toHaveBeenCalledTimes(1);
    expect(onDropped).toHaveBeenCalledWith([9], classifierError, 'rejected');
  });
});

describe('delivery failures', () => {
  const originalFetch = globalThis.fetch;
  const drops: [DrainDropReason, number[], string | undefined][] = [];
  const onDropped = (
    events: number[],
    error: Error | undefined,
    reason: DrainDropReason,
  ) => {
    drops.push([reason, events, error?.message]);
  };
  const quota = (retryAfterMs: number) =>
    new DrainDeliveryError('quota', {
      status: 429,
      retryable: true,
      retryAfterMs,
    });

  /** A real HTTP drain whose endpoint answers each response in turn, then 200. */
  const httpDrain = (...answers: Response[]) => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        answers.shift() ?? new Response(null, { status: 200 }),
    );
    globalThis.fetch = fetchDouble(fetchMock);
    const drain = defineHttpDrain<number, { url: string }>({
      name: 'unit',
      resolve: () => ({ url: 'https://ingest.example.com?key=s3cret' }),
      encode: (events, { url }) => ({
        url,
        headers: {},
        body: JSON.stringify(events),
      }),
    });
    return { fetchMock, drain };
  };
  const limited = (seconds: number) =>
    new Response(null, {
      status: 429,
      headers: { 'retry-after': String(seconds) },
    });

  beforeEach(() => {
    vi.useFakeTimers();
    drops.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('drops a 400 from an HTTP drain after one request, without its URL', async () => {
    const { fetchMock, drain } = httpDrain(new Response('no', { status: 400 }));
    const push = createDrainPipeline<number>({ batch: { size: 1 }, onDropped })(
      drain,
    );

    push(1);
    await vi.runAllTimersAsync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(drops).toEqual([
      ['rejected', [1], '[autotel/unit] HTTP 400 from the drain endpoint'],
    ]);
  });

  it('waits for Retry-After instead of the backoff delay', async () => {
    const { fetchMock, drain } = httpDrain(limited(30));
    const push = createDrainPipeline<number>({ batch: { size: 1 }, onDropped })(
      drain,
    );

    push(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(push.stats()).toEqual({
      delivered: 1,
      skipped: 0,
      dropped: {
        'buffer-full': 0,
        rejected: 0,
        'retries-exhausted': 0,
        'rate-limited': 0,
        shutdown: 0,
      },
    });
  });

  it('pauses with the batch buffered, in order, when Retry-After exceeds maxDelayMs', async () => {
    const { fetchMock, drain } = httpDrain(limited(120));
    const push = createDrainPipeline<number>({
      batch: { size: 2, intervalMs: 1000 },
      retry: { maxAttempts: 1 },
      onDropped,
    })(drain);

    push(1);
    push(2);
    await vi.advanceTimersByTimeAsync(0);
    push(3);
    push(4);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(push.pending).toBe(4);

    await vi.advanceTimersByTimeAsync(1);
    const bodies = fetchMock.mock.calls.slice(1).map(([, init]) => init?.body);
    expect(bodies).toEqual(['[1,2]', '[3,4]']);
    expect(drops).toEqual([]);
  });

  it('gives a paused batch up on shutdown', async () => {
    const drain = vi.fn().mockRejectedValue(quota(120_000));
    const push = createDrainPipeline<number>({ batch: { size: 1 }, onDropped })(
      drain,
    );

    push(1);
    await vi.advanceTimersByTimeAsync(0);
    await push.shutdown();

    expect(drain).toHaveBeenCalledTimes(1);
    expect(drops).toEqual([['rate-limited', [1], 'quota']]);
    expect(push.pending).toBe(0);
  });

  it('keeps the events when flush() runs during a pause', async () => {
    const drain = vi.fn().mockRejectedValueOnce(quota(31_000));
    const push = createDrainPipeline<number>({
      batch: { size: 10 },
      onDropped,
    })(drain);

    for (const event of [1, 2, 3]) push(event);
    await push.flush();
    expect(push.pending).toBe(3);

    await vi.advanceTimersByTimeAsync(31_000);
    expect(drain).toHaveBeenLastCalledWith([1, 2, 3]);
    expect(push.stats().delivered).toBe(3);
    expect(drops).toEqual([]);
  });

  it('shutdown() waits for the delivery flush() started, and the rest', async () => {
    const resolves: (() => void)[] = [];
    const drain = vi.fn(
      () => new Promise<void>((resolve) => resolves.push(resolve)),
    );
    const push = createDrainPipeline<number>({ batch: { size: 10 } })(drain);

    push(1);
    void push.flush();
    await vi.advanceTimersByTimeAsync(0);
    push(2);
    const stopped = push.shutdown().then(() => push.stats().delivered);
    await vi.advanceTimersByTimeAsync(0);
    expect(drain).toHaveBeenCalledTimes(1);
    resolves[0]!();
    await vi.advanceTimersByTimeAsync(0);
    resolves[1]!();

    expect(await stopped).toBe(2);
    expect(drain).toHaveBeenLastCalledWith([2]);
  });

  it('holds the process open for a retry only while a flush is awaited', async () => {
    vi.useRealTimers();
    const drain = vi
      .fn()
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockRejectedValueOnce(new Error('socket hang up'));
    const push = createDrainPipeline<number>({
      batch: { size: 1 },
      retry: { initialDelayMs: 20, backoff: 'fixed', jitter: false },
    })(drain);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const lastTimer = () => timers.mock.results.at(-1)!.value;

    push(1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(lastTimer().hasRef()).toBe(false);
    const flushed = push.flush();
    expect(lastTimer().hasRef()).toBe(true);
    await flushed;

    expect(timers).toHaveBeenCalledTimes(2);
    expect(lastTimer()).not.toBe(timers.mock.results[0]!.value);
    expect(push.stats().delivered).toBe(1);
  });

  it('counts events a drain had no config for as skipped', async () => {
    const push = createDrainPipeline<number>({ onDropped })(
      defineHttpDrain<number, object>({
        name: 'unit',
        resolve: () => null,
        encode: () => null,
      }),
    );
    push(1);
    await push.flush();
    expect(push.stats()).toMatchObject({ delivered: 0, skipped: 1 });
    expect(drops).toEqual([]);
  });

  it('gives up on a dead endpoint once, and accounts for late events', async () => {
    const drain = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const push = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 600_000 },
      retry: { maxAttempts: 2, jitter: false },
      onDropped,
    })(drain);

    for (const event of [1, 2, 3, 4]) push(event);
    const stopped = push.shutdown();
    push(5);
    await vi.runAllTimersAsync();
    await stopped;

    expect(drain).toHaveBeenCalledTimes(3);
    expect(push.stats().dropped).toMatchObject({
      'retries-exhausted': 4,
      shutdown: 1,
    });
    expect(push.pending).toBe(0);
  });

  it('delivers the good batches behind a bad one at shutdown', async () => {
    const push = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 600_000 },
      retry: { maxAttempts: 2, jitter: false },
      onDropped,
    })(async ([event]) => {
      if (event === 1) throw new TypeError('cannot encode');
    });
    for (const event of [1, 2, 3]) push(event);
    const stopped = push.shutdown();
    await vi.runAllTimersAsync();
    await stopped;
    expect(push.stats()).toMatchObject({
      delivered: 2,
      dropped: { 'retries-exhausted': 1 },
    });
  });

  it('retries at shutdown however an earlier batch ended', async () => {
    let failures = 3;
    const push = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 600_000 },
      retry: { maxAttempts: 2, jitter: false },
      onDropped,
    })(async () => {
      if (failures-- > 0) throw new Error('ECONNRESET');
    });
    push(1);
    await vi.runAllTimersAsync();
    for (const event of [2, 3]) push(event);
    const stopped = push.shutdown();
    await vi.runAllTimersAsync();
    await stopped;
    expect(push.stats()).toMatchObject({
      delivered: 2,
      dropped: { 'retries-exhausted': 1 },
    });
  });

  it('counts a late event once when onDropped pushes it back', async () => {
    const push = createDrainPipeline<number>({
      onDropped: (events) => {
        for (const event of events) push(event);
      },
    })(async () => {});
    await push.shutdown();
    push(1);
    expect(push.stats().dropped.shutdown).toBe(1);
  });

  it('survives an onDropped that throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const drain = vi
      .fn()
      .mockRejectedValue(new DrainDeliveryError('no', { retryable: false }));
    const push = createDrainPipeline<number>({
      batch: { size: 1 },
      onDropped: () => {
        throw new Error('callback failed');
      },
    })(drain);

    push(1);
    push(2);
    await push.flush();

    expect(push.stats().dropped.rejected).toBe(2);
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it('keeps the buffer within its limit when a paused batch goes back', async () => {
    const rejects: ((error: Error) => void)[] = [];
    const drain = vi.fn(
      () => new Promise<void>((_, reject) => rejects.push(reject)),
    );
    const push = createDrainPipeline<number>({
      batch: { size: 1, intervalMs: 600_000 },
      maxBufferSize: 2,
      onDropped,
    })(drain);

    for (const event of [0, 1, 2, 3]) push(event);
    rejects[0]!(quota(60_000));
    await vi.advanceTimersByTimeAsync(0);

    expect(drops.map(([reason, events]) => [reason, events])).toEqual([
      ['buffer-full', [1]],
      ['buffer-full', [0]],
    ]);
    expect(push.pending).toBe(2);
  });

  it('waits out a Retry-After longer than setTimeout allows without spinning', async () => {
    const drain = vi.fn().mockRejectedValue(quota(30 * 24 * 3_600_000));
    const push = createDrainPipeline<number>({ batch: { size: 1 }, onDropped })(
      drain,
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    push(1);
    await vi.advanceTimersByTimeAsync(0);

    const delays = setTimeoutSpy.mock.calls.map(([, ms]) => ms ?? 0);
    expect(Math.max(...delays)).toBe(2_147_483_647);
    expect(drain).toHaveBeenCalledTimes(1);
  });

  it('logs drops without onDropped at most once a minute, and the rest on flush()', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const drain = vi
      .fn()
      .mockRejectedValue(
        new DrainDeliveryError('too large', { status: 413, retryable: false }),
      );
    const push = createDrainPipeline<number>({ batch: { size: 1 } })(drain);

    push(1);
    await vi.advanceTimersByTimeAsync(0);
    push(2);
    push(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    push(4);
    await push.flush();

    expect(errorSpy).toHaveBeenCalledTimes(2);
    expect(errorSpy.mock.calls[1]![0]).toContain('Dropped events: 3 rejected');
    expect(push.stats().dropped.rejected).toBe(4);
  });
});
