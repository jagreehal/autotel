/* eslint-disable @typescript-eslint/no-explicit-any */
// `any` stands for the client's own objects, whose methods are wrapped at runtime.
import { context, type Context } from 'autotel';
import { finalizeSpan, runWithSpan } from 'autotel/trace-helpers';
import {
  SEMATTRS_DB_QUERY_SUMMARY,
  SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED,
} from '../common/constants';
import { asFunction, asString } from '../values.js';
import { instrumentationOf } from './config';
import { createQuerySummary, queryAttributes } from './query-text';
import { extractLocation, extractProjectId, startSpan } from './trace-method';

/**
 * Instruments BigQuery.createQueryStream() method.
 *
 * A streamed query is the read path for result sets too large to buffer. The
 * call itself returns immediately, so the span is held open and closed when the
 * stream ends or errors — that duration is the read, which is the thing worth
 * measuring.
 *
 * A stream that is never drained leaves its span open until the
 * process exits. Add a configurable idle timeout if that shows up in practice.
 */
export function instrumentCreateQueryStream(client: any): void {
  const originalCreateQueryStream = asFunction(client.createQueryStream);
  if (!originalCreateQueryStream) return;

  client.createQueryStream = function instrumentedCreateQueryStream(
    this: any,
    options: any,
  ): any {
    const instrumentation = instrumentationOf(this);
    if (!instrumentation) return originalCreateQueryStream.call(this, options);

    const queryText = asString(options) ?? options?.query;
    const summary = queryText ? createQuerySummary(queryText) : undefined;
    const span = startSpan(instrumentation, {
      operation: 'QUERY_STREAM',
      target: summary,
      projectId: extractProjectId(this),
      location: extractLocation(this, options),
      attributes: {
        [SEMATTRS_DB_QUERY_SUMMARY]: summary,
        ...(queryText && queryAttributes(queryText, instrumentation.config)),
      },
    });

    let stream: any;
    try {
      stream = originalCreateQueryStream.call(this, options);
    } catch (error) {
      finalizeSpan(
        span,
        error instanceof Error ? error : new Error(String(error)),
      );
      throw error;
    }

    const emit = asFunction(stream?.emit);
    if (!emit) {
      // Not an event emitter — nothing to wait for, so close immediately.
      finalizeSpan(span);
      return stream;
    }

    let rowsReturned = 0;
    let settled = false;
    const settle = (error?: Error) => {
      if (settled) return;
      settled = true;
      span.setAttribute(SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED, rowsReturned);
      finalizeSpan(span, error);
    };

    // What the SDK fetches for the stream belongs to the span, and what its
    // listeners do belongs to whoever reads it, not to whoever made it.
    let reader = context.active();
    const fetching = new WeakSet<Context>();
    const fetchMore = asFunction(stream._read);
    if (fetchMore)
      stream._read = (...size: unknown[]) => {
        if (fetching.has(context.active()))
          return fetchMore.apply(stream, size);
        reader = context.active();
        return runWithSpan(span, () => {
          fetching.add(context.active());
          return fetchMore.apply(stream, size);
        });
      };

    // Watched without listeners: one for `data` starts the stream before its
    // reader is there, and one for `error` hides a failure nobody handles.
    stream.emit = (event: string, ...values: any[]): any => {
      if (event === 'data') rowsReturned += 1;
      if (event === 'end') settle();
      if (event === 'close' && !settled) {
        // Its reader stopped early: no failure, and no query that succeeded.
        settled = true;
        span.setAttribute(SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED, rowsReturned);
        span.end();
      }
      if (event === 'error') {
        const [cause] = values;
        settle(cause instanceof Error ? cause : new Error(String(cause)));
      }
      const pass = () => emit.call(stream, event, ...values);
      return fetching.has(context.active())
        ? context.with(reader, pass)
        : pass();
    };

    return stream;
  };
}
