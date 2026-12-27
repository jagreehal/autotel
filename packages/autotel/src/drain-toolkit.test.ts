import { inspect } from 'node:util';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineDrain, defineHttpDrain } from './drain-toolkit';
import { fetchDouble } from './testing/doubles';

describe('defineDrain', () => {
  it('calls send with transformed payloads', async () => {
    const send = vi.fn(async () => {});
    const drain = defineDrain<
      { event: { id: string } },
      { key: string },
      string
    >({
      name: 'test',
      resolve: async () => ({ key: 'k' }),
      transform: (contexts) => contexts.map((c) => c.event.id),
      send,
    });

    await drain({ event: { id: 'a' } });
    expect(send).toHaveBeenCalledWith(['a'], { key: 'k' });
  });

  it('skips send when resolve returns null', async () => {
    const send = vi.fn(async () => {});
    const drain = defineDrain({
      name: 'test',
      resolve: async () => null,
      send,
    });

    await drain({ event: { id: 'a' } });
    expect(send).not.toHaveBeenCalled();
  });

  it('isolates send errors', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const drain = defineDrain({
      name: 'test',
      resolve: async () => ({ ok: true }),
      send: async () => {
        throw new Error('fail');
      },
    });

    await expect(drain({ event: { id: 'a' } })).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('defineHttpDrain', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('encodes payload and posts via fetch', async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(null, { status: 200 }),
    );
    globalThis.fetch = fetchDouble(fetchMock);

    const drain = defineHttpDrain<
      { event: { id: string } },
      { token: string },
      { id: string }
    >({
      name: 'http-drain',
      resolve: async () => ({ token: 't' }),
      transform: (contexts) => contexts.map((c) => c.event),
      encode: (payloads, config) => ({
        url: 'https://example.com/ingest',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.token}`,
        },
        body: JSON.stringify(payloads),
      }),
      retries: 1,
      timeoutMs: 2000,
    });

    await drain({ event: { id: 'evt_1' } });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://example.com/ingest');
  });

  it('retries failed requests', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    globalThis.fetch = fetchDouble(fetchMock);

    const drain = defineHttpDrain({
      name: 'http-drain',
      resolve: async () => ({ ok: true }),
      encode: () => ({
        url: 'https://example.com/ingest',
        headers: { 'content-type': 'application/json' },
        body: '[]',
      }),
      retries: 2,
      timeoutMs: 2000,
    });

    await drain({ event: { id: 'evt_1' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  describe('answers from the endpoint', () => {
    const drainTo = (...answers: (Response | Error)[]) => {
      const fetchMock = vi.fn(async () => {
        const answer = answers.shift() ?? new Response(null, { status: 200 });
        if (answer instanceof Error) throw answer;
        return answer;
      });
      globalThis.fetch = fetchDouble(fetchMock);
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const drain = defineHttpDrain<number, { key: string }>({
        name: 'unit',
        resolve: () => ({ key: 's3cret' }),
        encode: (events, { key }) => ({
          url: `https://ingest.example.com?key=${key}`,
          headers: {},
          body: JSON.stringify(events),
        }),
        retries: 3,
      });
      return { fetchMock, errorSpy, drain };
    };
    const status = (code: number, retryAfter?: string) =>
      new Response('echoed s3cret', {
        status: code,
        headers: retryAfter === undefined ? {} : { 'retry-after': retryAfter },
      });

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([400, 401, 403, 404, 413, 500])(
      'sends once when the answer is %i',
      async (code) => {
        const { fetchMock, errorSpy, drain } = drainTo(status(code));
        const sent = drain(1);
        await vi.runAllTimersAsync();
        await sent;

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(errorSpy.mock.calls[0]![1])).toContain(`HTTP ${code}`);
        expect(String(errorSpy.mock.calls[0]![1])).not.toContain('s3cret');
      },
    );

    it.each([408, 429, 502, 503, 504])('tries again after %i', async (code) => {
      const { fetchMock, errorSpy, drain } = drainTo(status(code));
      const sent = drain(1);
      await vi.runAllTimersAsync();
      await sent;

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it.each(['5', new Date(Date.UTC(2030, 0, 1, 0, 0, 5)).toUTCString()])(
      'waits for Retry-After: %s',
      async (retryAfter) => {
        vi.setSystemTime(Date.UTC(2030, 0, 1));
        const { fetchMock, drain } = drainTo(status(503, retryAfter));
        const sent = drain(1);
        await vi.advanceTimersByTimeAsync(4999);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await sent;
        expect(fetchMock).toHaveBeenCalledTimes(2);
      },
    );

    it('ends the call when Retry-After is long, and attempt() reports it', async () => {
      const { fetchMock, drain } = drainTo(
        status(429, '60'),
        status(429, '60'),
      );
      await drain(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await expect(drain.attempt(1)).rejects.toMatchObject({
        name: 'DrainDeliveryError',
        status: 429,
        retryable: true,
        retryAfterMs: 60_000,
      });
    });

    it('attempt() sends once and rejects on a network error', async () => {
      const refused = Object.assign(new Error('connect'), {
        code: 'ECONNREFUSED',
      });
      const { fetchMock, drain } = drainTo(
        new TypeError('fetch failed', { cause: refused }),
      );
      await expect(drain.attempt(1)).rejects.toMatchObject({
        message:
          '[autotel/unit] could not reach the drain endpoint (ECONNREFUSED)',
        retryable: true,
        cause: undefined,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['https://user:s3cret@host/in', {}],
      ['not-a-url?key=s3cret', {}],
      ['https://host/in', { authorization: 's3cret\n' + 'x' }],
    ])(
      'rejects an invalid request once, without quoting it: %s',
      async (url, headers) => {
        const drain = defineHttpDrain<number, object>({
          name: 'unit',
          resolve: () => ({}),
          encode: () => ({ url, headers, body: '[]' }),
        });
        const [result] = await Promise.allSettled([drain.attempt(1)]);
        expect(result).toMatchObject({
          reason: {
            name: 'DrainDeliveryError',
            retryable: false,
            cause: undefined,
          },
        });
        expect(inspect(result)).not.toContain('s3cret');
      },
    );
  });
});
