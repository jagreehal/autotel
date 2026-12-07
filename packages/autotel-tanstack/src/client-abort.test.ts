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
});
