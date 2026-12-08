import { describe, expect, it, vi } from 'vitest';
import { SpanStatusCode, type Span } from '@opentelemetry/api';
import { createTraceContext } from './trace-context';
import {
  createNativeTraceContext,
  type NativeSpanHandle,
} from './native-bridge';

function otelSpan() {
  const span = {
    spanContext: () => ({
      traceId: 't'.repeat(32),
      spanId: 's'.repeat(16),
      traceFlags: 1,
    }),
    setAttribute: vi.fn(),
    setAttributes: vi.fn(),
    setStatus: vi.fn(),
    recordException: vi.fn(),
    addEvent: vi.fn(),
    addLink: vi.fn(),
    addLinks: vi.fn(),
    updateName: vi.fn(),
    isRecording: () => true,
    end: vi.fn(),
  } satisfies Span;
  return span;
}

describe('ctx.recordError', () => {
  it('sets ERROR status, error.type and the exception on an OTel span', () => {
    const span = otelSpan();
    const error = new TypeError('upstream 503');
    createTraceContext(span).recordError(error);
    expect(span.setStatus).toHaveBeenCalledWith({
      code: SpanStatusCode.ERROR,
      message: 'upstream 503',
    });
    expect(span.setAttribute).toHaveBeenCalledWith('error.type', 'TypeError');
    expect(span.recordException).toHaveBeenCalledWith(error);
  });

  it('takes a non-Error throw value', () => {
    const span = otelSpan();
    createTraceContext(span).recordError('boom');
    expect(span.setStatus).toHaveBeenCalledWith({
      code: SpanStatusCode.ERROR,
      message: 'boom',
    });
  });

  it('never throws, even when the span does', () => {
    const span = otelSpan();
    span.setStatus.mockImplementation(() => {
      throw new Error('span ended');
    });
    expect(() =>
      createTraceContext(span).recordError(new Error('x')),
    ).not.toThrow();
  });

  it('records a subclass under its class name, as autotel does', () => {
    class PaymentDeclined extends Error {}
    const span = otelSpan();
    createTraceContext(span).recordError(new PaymentDeclined('card'));
    expect(span.setAttribute).toHaveBeenCalledWith(
      'error.type',
      'PaymentDeclined',
    );
  });

  it('keeps an explicitly set name, and the name of a non-Error object', () => {
    const named = new Error('slow');
    named.name = 'Timeout';
    const span = otelSpan();
    const ctx = createTraceContext(span);
    ctx.recordError(named);
    ctx.recordError({ name: 'RateLimited', message: 'x' });
    expect(span.setAttribute).toHaveBeenCalledWith('error.type', 'Timeout');
    expect(span.setAttribute).toHaveBeenCalledWith('error.type', 'RateLimited');
  });

  it('still sets ERROR status for a value with no string form', () => {
    const span = otelSpan();
    createTraceContext(span).recordError(Object.create(null));
    expect(span.setStatus).toHaveBeenCalledWith({
      code: SpanStatusCode.ERROR,
      message: 'Unknown error',
    });
    expect(span.setAttribute).toHaveBeenCalledWith('error.type', 'Error');
    expect(span.recordException).toHaveBeenCalled();
  });

  it('records on a native span', () => {
    const native: NativeSpanHandle = {
      isTraced: true,
      setAttribute: vi.fn(),
      setStatus: vi.fn(),
      recordException: vi.fn(),
    };
    createNativeTraceContext(native, 'op').recordError(
      new Error('upstream 503'),
    );
    expect(native.setStatus).toHaveBeenCalled();
    expect(native.setAttribute).toHaveBeenCalledWith('error.type', 'Error');
    expect(native.recordException).toHaveBeenCalled();
  });
});
