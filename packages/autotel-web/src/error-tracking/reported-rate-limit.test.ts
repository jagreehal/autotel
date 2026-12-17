// @vitest-environment jsdom
/**
 * `reported` must mean "already delivered", not "already considered". Marking
 * an error before rate-limit (or suppression) returns leaves
 * `captureException(e); throw e` with no report at all once the window opens.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trace } from '@opentelemetry/api';
import {
  captureException,
  resetErrorTrackingForTesting,
  setupErrorTracking,
} from './index';

const mockStartActiveSpan = vi.fn((...args: unknown[]) => {
  const span = {
    recordException: vi.fn(),
    setStatus: vi.fn(),
    setAttribute: vi.fn(),
    addEvent: vi.fn(),
    end: vi.fn(),
    isRecording: () => true,
  };
  // SAFETY: startActiveSpan's callback is always its last argument.
  const callback = args.at(-1) as (s: typeof span) => void;
  callback(span);
});

// SAFETY: error tracking calls startActiveSpan on the tracer and nothing else.
vi.spyOn(trace, 'getTracer').mockReturnValue({
  startActiveSpan: mockStartActiveSpan,
} as never);
vi.spyOn(trace, 'getActiveSpan').mockReturnValue(undefined);

beforeEach(() => {
  vi.clearAllMocks();
  resetErrorTrackingForTesting();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  resetErrorTrackingForTesting();
});

it('does not treat a rate-limited captureException as already reported', () => {
  setupErrorTracking({
    debug: false,
    rateLimit: { maxPerType: 1, windowMs: 10_000 },
  });

  captureException(new TypeError('first'));
  expect(mockStartActiveSpan).toHaveBeenCalledTimes(1);

  const error = new TypeError('second');
  captureException(error);
  // Rate-limited: never delivered.
  expect(mockStartActiveSpan).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(10_001);

  // Same object after the window resets — must still be eligible.
  captureException(error);
  expect(mockStartActiveSpan).toHaveBeenCalledTimes(2);

  window.dispatchEvent(new ErrorEvent('error', { error, message: 'second' }));
  // Already delivered above; the rethrow path stays a no-op.
  expect(mockStartActiveSpan).toHaveBeenCalledTimes(2);
});
