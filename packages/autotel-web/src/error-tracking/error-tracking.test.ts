// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { trace, type Context } from '@opentelemetry/api';
import { rememberRequestSpan } from '../join';
import {
  setupErrorTracking,
  captureException,
  resetErrorTrackingForTesting,
} from './index';

const mockRecordException = vi.fn();
const mockSetStatus = vi.fn();
const mockSetAttribute = vi.fn();
const mockAddEvent = vi.fn();
const mockEnd = vi.fn();

const mockSpan = {
  recordException: mockRecordException,
  setStatus: mockSetStatus,
  setAttribute: mockSetAttribute,
  addEvent: mockAddEvent,
  end: mockEnd,
  isRecording: () => true,
};

// The callback is always the last argument, whatever comes between.
const mockStartActiveSpan = vi.fn((...args: any[]) => args.at(-1)(mockSpan));
const mockTracer = {
  startActiveSpan: mockStartActiveSpan,
};

// SAFETY: the error tracking under test calls startSpan on the tracer and
// nothing else; mockTracer implements exactly that.
vi.spyOn(trace, 'getTracer').mockReturnValue(mockTracer as any);
vi.spyOn(trace, 'getActiveSpan').mockReturnValue(undefined);

describe('setupErrorTracking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetErrorTrackingForTesting();
  });

  it('captures window error events', () => {
    setupErrorTracking({ debug: false });

    const error = new TypeError('test error');
    window.dispatchEvent(
      new ErrorEvent('error', { error, message: 'test error' }),
    );

    expect(mockStartActiveSpan).toHaveBeenCalled();
    expect(mockSetAttribute).toHaveBeenCalledWith(
      'exception.type',
      'TypeError',
    );
    expect(mockSetAttribute).toHaveBeenCalledWith(
      'exception.message',
      'test error',
    );
    expect(mockSetAttribute).toHaveBeenCalledWith('error.source', 'onerror');
  });

  it('captures unhandled rejection events', () => {
    setupErrorTracking({ debug: false });

    const error = new Error('rejected');
    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        promise: Promise.resolve(),
        reason: error,
      }),
    );

    expect(mockStartActiveSpan).toHaveBeenCalled();
    expect(mockSetAttribute).toHaveBeenCalledWith(
      'error.source',
      'onunhandledrejection',
    );
  });

  it('adds exception.list attribute with structured data', () => {
    setupErrorTracking({ debug: false });

    const error = new Error('structured test');
    window.dispatchEvent(
      new ErrorEvent('error', { error, message: 'structured test' }),
    );

    expect(mockSetAttribute).toHaveBeenCalledWith(
      'exception.list',
      expect.any(String),
    );
    const call = mockSetAttribute.mock.calls.find(
      (c: any) => c[0] === 'exception.list',
    );
    const parsed = JSON.parse(call![1]);
    expect(parsed).toBeInstanceOf(Array);
    expect(parsed[0].type).toBe('Error');
  });

  it('rate-limits by exception type', () => {
    setupErrorTracking({
      debug: false,
      rateLimit: { maxPerType: 1, windowMs: 10000 },
    });

    const error1 = new TypeError('first');
    const error2 = new TypeError('second');
    window.dispatchEvent(
      new ErrorEvent('error', { error: error1, message: 'first' }),
    );
    window.dispatchEvent(
      new ErrorEvent('error', { error: error2, message: 'second' }),
    );

    expect(mockStartActiveSpan).toHaveBeenCalledTimes(1);
  });

  it('suppresses matching errors', () => {
    setupErrorTracking({
      debug: false,
      suppressionRules: [
        { key: 'value', operator: 'contains', value: 'Script error' },
      ],
    });

    const error = new Error('Script error.');
    window.dispatchEvent(
      new ErrorEvent('error', { error, message: 'Script error.' }),
    );

    expect(mockStartActiveSpan).not.toHaveBeenCalled();
  });

  it('skips autocapture when window.posthog detected and deferToPostHog=true', () => {
    // SAFETY: posthog is installed on the page by a script tag in production;
    // these tests put one there to exercise the deferral branch.
    (globalThis as any).posthog = { captureException: vi.fn() };

    setupErrorTracking({ debug: false, deferToPostHog: true });

    // Add a temporary listener to prevent jsdom from treating the ErrorEvent as uncaught
    const swallow = (e: ErrorEvent) => e.preventDefault();
    window.addEventListener('error', swallow);

    const error = new Error('test');
    window.dispatchEvent(
      new ErrorEvent('error', { error, message: 'test', cancelable: true }),
    );

    expect(mockStartActiveSpan).not.toHaveBeenCalled();

    window.removeEventListener('error', swallow);
    // SAFETY: removing what the test installed above.
    delete (globalThis as any).posthog;
  });

  it('still captures when deferToPostHog=false even if posthog exists', () => {
    // SAFETY: posthog is installed on the page by a script tag in production;
    // these tests put one there to exercise the deferral branch.
    (globalThis as any).posthog = { captureException: vi.fn() };

    setupErrorTracking({ debug: false, deferToPostHog: false });

    const error = new Error('test');
    window.dispatchEvent(new ErrorEvent('error', { error, message: 'test' }));

    expect(mockStartActiveSpan).toHaveBeenCalled();

    // SAFETY: removing what the test installed above.
    delete (globalThis as any).posthog;
  });
});

describe('captureException', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetErrorTrackingForTesting();
    setupErrorTracking({ debug: false });
  });

  it('reports an error once when it is captured and then rethrown', () => {
    const error = new Error('once');
    captureException(error);
    window.dispatchEvent(new ErrorEvent('error', { error, message: 'once' }));

    expect(mockStartActiveSpan).toHaveBeenCalledTimes(1);
    captureException(new Error('once'));
    expect(mockStartActiveSpan).toHaveBeenCalledTimes(2);
  });

  it('manually captures an error', () => {
    captureException(new Error('manual'));

    expect(mockStartActiveSpan).toHaveBeenCalled();
    expect(mockSetAttribute).toHaveBeenCalledWith('exception.type', 'Error');
    expect(mockSetAttribute).toHaveBeenCalledWith(
      'exception.message',
      'manual',
    );
  });

  it('sets mechanism to manual with handled=true', () => {
    captureException(new Error('manual'));

    const call = mockSetAttribute.mock.calls.find(
      (c: any) => c[0] === 'exception.list',
    );
    const parsed = JSON.parse(call![1]);
    expect(parsed[0].mechanism.type).toBe('manual');
    expect(parsed[0].mechanism.handled).toBe(true);
  });
});

describe('skipLocalhost', () => {
  // A dev server reloads on every keystroke, and each reload can throw. Those
  // exceptions group with the production ones — same code, same stack — and
  // then a real regression is buried under a day of local typos. Opt-in, since
  // plenty of teams do want their dev errors captured.
  beforeEach(() => {
    vi.clearAllMocks();
    resetErrorTrackingForTesting();
  });

  it('captures on localhost by default', () => {
    setupErrorTracking({ debug: false });

    captureException(new Error('dev'));

    expect(mockStartActiveSpan).toHaveBeenCalled();
  });

  it('drops exceptions on a localhost origin when enabled', () => {
    setupErrorTracking({ debug: false, skipLocalhost: true });

    captureException(new Error('dev'));

    expect(mockStartActiveSpan).not.toHaveBeenCalled();
  });

  it('still captures on a non-local origin when enabled', () => {
    // jsdom serves the suite from localhost, so the production case has to be
    // stated explicitly rather than assumed from the ambient location.
    // SAFETY: only `hostname` is read from location on this path, and stating
    // it explicitly is the point of the test - see the comment above.
    vi.spyOn(globalThis, 'location', 'get').mockReturnValue({
      hostname: 'app.example.com',
    } as Location);

    setupErrorTracking({ debug: false, skipLocalhost: true });

    captureException(new Error('prod'));

    expect(mockStartActiveSpan).toHaveBeenCalled();
  });
});

describe('captureException for a failed request', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetErrorTrackingForTesting();
  });

  it('records the error under the request span, not in a trace of its own', () => {
    // axios rejects after the request span has ended, with the XHR on the
    // error; the exception belongs to that request's trace.
    const xhr = {};
    const requestSpan = {
      traceId: 'c'.repeat(32),
      spanId: 'd'.repeat(16),
      traceFlags: 1,
    };
    rememberRequestSpan(xhr, requestSpan);

    const error = Object.assign(
      new Error('Request failed with status code 402'),
      {
        request: xhr,
      },
    );
    captureException(error);

    // SAFETY: the third argument of startActiveSpan is the parent context.
    const parent = mockStartActiveSpan.mock.calls[0]?.[2] as Context;
    expect(trace.getSpanContext(parent)).toEqual(requestSpan);
  });

  it('starts a trace of its own for an error from no request', () => {
    captureException(new Error('plain'));
    // SAFETY: the third argument of startActiveSpan is the parent context.
    const parent = mockStartActiveSpan.mock.calls[0]?.[2] as Context;
    expect(trace.getSpanContext(parent)).toBeUndefined();
  });
});
