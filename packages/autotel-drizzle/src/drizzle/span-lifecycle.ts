/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpanStatusCode } from '@opentelemetry/api';
import { finalizeSpan, runWithSpan } from 'autotel/trace-helpers';
import type { PlanAttributes } from 'autotel-db';
import { isThenable } from './boundary';

/** Runs `run`, then `after` once it has settled, sync or async. */
export function thenAfter<T>(run: () => T, after: () => void): T {
  let result: T;
  try {
    result = run();
  } catch (error) {
    after();
    throw error;
  }
  if (isThenable(result)) {
    // SAFETY: the probe above found a thenable; settling it runs `after`
    // whichever way it ends, and the caller gets the same outcome.
    return Promise.resolve(result).finally(after) as T;
  }
  after();
  return result;
}

/**
 * Runs `fn` under `span` without waiting for `planned`, then ends the span
 * once both have settled, at the time `fn` finished, with the plan on it.
 * The caller gets `fn`'s result as soon as it has one.
 */
export function runAlongsidePlan<T>(
  span: any,
  planned: Promise<PlanAttributes>,
  fn: () => T,
): T {
  const end = (failure?: Error) => {
    const endTime = performance.timeOrigin + performance.now();
    void planned
      .then((attributes) => {
        span.setAttributes(attributes);
      })
      .finally(() => {
        if (failure) {
          span.recordException(failure);
          span.setStatus({ code: SpanStatusCode.ERROR });
        } else {
          span.setStatus({ code: SpanStatusCode.OK });
        }
        span.end(endTime);
      });
  };
  return runWithSpan(span, () => {
    try {
      const result = fn();
      if (isThenable(result)) {
        // SAFETY: the guard narrowed the result to a thenable; the caller
        // gets the same outcome back.
        return result.then(
          (value) => {
            end();
            return value;
          },
          (error) => {
            end(error instanceof Error ? error : new Error(String(error)));
            throw error;
          },
        ) as T;
      }
      end();
      return result;
    } catch (error) {
      end(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  });
}

export function executeWithSpan<T>(span: any, fn: () => T): T {
  return runWithSpan(span, () => {
    try {
      const result = fn();

      if (isThenable(result)) {
        // SAFETY: the guard narrowed the result to a thenable; the caller
        // gets the same outcome back.
        return result.then(
          (value) => {
            finalizeSpan(span);
            return value;
          },
          (error) => {
            finalizeSpan(span, error);
            throw error;
          },
        ) as T;
      }

      finalizeSpan(span);
      return result;
    } catch (error) {
      finalizeSpan(span, error);
      throw error;
    }
  });
}
