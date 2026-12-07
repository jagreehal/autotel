import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { init } from 'autotel';
import { createTraceCollector } from 'autotel/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { errorStore } from './error-reporting';
import { createTracingMiddleware } from './middleware';

/** What Node rejects a request with when the client closes the connection. */
const clientClosed = (): Error =>
  Object.assign(new Error('aborted'), { code: 'ECONNRESET' });

type Served = { response?: Response };

const handle = (
  request: Request,
  next: () => Promise<Served>,
): Promise<Served> =>
  createTracingMiddleware<Served>()({
    next,
    request,
    pathname: new URL(request.url).pathname,
    context: {},
  });

describe('request spans', () => {
  beforeAll(() => {
    init({ service: 'tanstack-request-span-test' });
  });

  it('marks the request span as a server span', async () => {
    const collector = createTraceCollector();

    await handle(new Request('http://localhost/users'), async () => ({
      response: new Response('ok'),
    }));

    const [span] = collector.getSpansByName('GET /users');
    expect(span.kind).toBe(SpanKind.SERVER);
  });

  it('does not record a client that closed the connection as an error', async () => {
    const collector = createTraceCollector();
    const closed = clientClosed();
    const controller = new AbortController();
    const request = new Request('http://localhost/report', {
      signal: controller.signal,
    });
    errorStore.clear();

    await expect(
      handle(request, async () => {
        // The server adapter aborts the request signal with the error it saw.
        controller.abort(closed);
        throw closed;
      }),
    ).rejects.toBe(closed);

    const [span] = collector.getSpansByName('GET /report');
    expect(span.status.code).not.toBe(SpanStatusCode.ERROR);
    expect(span.attributes['tanstack.request.aborted']).toBe(true);
    expect(span.attributes['exception.message']).toBeUndefined();
    expect(errorStore.getAllErrors()).toEqual([]);
  });

  it('reads an aborted request signal as the client leaving', async () => {
    const collector = createTraceCollector();
    const controller = new AbortController();
    const request = new Request('http://localhost/stream', {
      signal: controller.signal,
    });
    const reason = new DOMException('The operation was aborted.', 'AbortError');

    await expect(
      handle(request, async () => {
        controller.abort();
        throw reason;
      }),
    ).rejects.toBe(reason);

    const [span] = collector.getSpansByName('GET /stream');
    expect(span.status.code).not.toBe(SpanStatusCode.ERROR);
    expect(span.attributes['tanstack.request.aborted']).toBe(true);
  });

  it('still records a server failure as an error', async () => {
    const collector = createTraceCollector();
    const failure = new Error('db down');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      handle(new Request('http://localhost/orders'), async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    quiet.mockRestore();

    const [span] = collector.getSpansByName('GET /orders');
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(span.attributes['tanstack.request.aborted']).toBeUndefined();
  });
});
