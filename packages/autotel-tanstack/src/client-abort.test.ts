import { describe, expect, it } from 'vitest';
import { isClientAbort } from './http-status';

describe('isClientAbort', () => {
  it('preserves a genuine application failure after the client disconnects', () => {
    const controller = new AbortController();
    const request = new Request('http://localhost/orders', {
      signal: controller.signal,
    });
    controller.abort();

    expect(
      isClientAbort(new Error('database transaction failed'), request),
    ).toBe(false);
  });

  it('does not attribute an upstream connection reset to the incoming client', () => {
    const request = new Request('http://localhost/proxy');
    const upstreamFailure = Object.assign(new Error('aborted'), {
      code: 'ECONNRESET',
    });

    expect(isClientAbort(upstreamFailure, request)).toBe(false);
  });

  it("counts any AbortError after the client leaves as the client's, by policy", () => {
    const controller = new AbortController();
    const request = new Request('http://localhost/report', {
      signal: controller.signal,
    });
    controller.abort();
    // An unrelated operation's cancellation can't be told apart from one that
    // honoured the request signal, so the fallback accepts both.
    const unrelated = new DOMException('timer cancelled', 'AbortError');

    expect(isClientAbort(unrelated, request)).toBe(true);
  });
});
