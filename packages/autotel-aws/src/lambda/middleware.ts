/**
 * Middy-compatible Lambda middleware for OpenTelemetry instrumentation
 *
 * Provides full span lifecycle management for Lambda handlers using Middy.
 *
 * @example Basic usage
 * ```typescript
 * import middy from '@middy/core';
 * import { tracingMiddleware } from 'autotel-aws/lambda';
 *
 * const baseHandler = async (event, context) => {
 *   return { statusCode: 200 };
 * };
 *
 * export const handler = middy(baseHandler)
 *   .use(tracingMiddleware());
 * ```
 *
 * @example With configuration
 * ```typescript
 * export const handler = middy(baseHandler)
 *   .use(tracingMiddleware({
 *     captureResponse: true,
 *     extractTraceContext: true
 *   }));
 * ```
 *
 * @example Combined with other middleware
 * ```typescript
 * export const handler = middy(baseHandler)
 *   .use(tracingMiddleware())
 *   .use(jsonBodyParser())
 *   .use(httpErrorHandler());
 * ```
 */

import type { MiddlewareObj, Request } from '@middy/core';
import type { Context as AWSLambdaContext } from 'aws-lambda';
import {
  context,
  trace as otelTrace,
  SpanStatusCode,
} from '@opentelemetry/api';
import type { Span, Context as OtelContext } from '@opentelemetry/api';
import { flush, forceKeep, getAutotelTracer } from 'autotel';
import type { LambdaEvent } from '../types';
import type { LambdaInstrumentationConfig } from '../config';
import { parentContextOf } from './context-extractor';
import {
  deliverInTime,
  endNearTimeout,
  watchDeadline,
  type StartedInvocation,
} from './deadline';
import {
  invocationError,
  invocationSpan,
  responseAttributes,
} from './invocation';

const SPAN_SYMBOL = Symbol.for('autotel-aws.span');
const CONTEXT_SYMBOL = Symbol.for('autotel-aws.context');
const DEADLINE_SYMBOL = Symbol.for('autotel-aws.deadline');

/** The watch on one invocation's timeout. */
interface Deadline {
  invocationId: string;
  cancel: () => void;
  /** The span was ended before the handler was. */
  passed: boolean;
  /** Export what has ended, unless `flush: false` in an invocation in time. */
  send: () => Promise<void>;
}

interface TracingRequest<
  TEvent = LambdaEvent,
  TResult = unknown,
> extends Request<TEvent, TResult, Error, AWSLambdaContext> {
  [SPAN_SYMBOL]?: Span;
  [CONTEXT_SYMBOL]?: OtelContext;
  [DEADLINE_SYMBOL]?: Deadline;
}

function recordFailure(span: Span, error: Request['error']): void {
  const failure = invocationError(error);
  span.setStatus({ code: SpanStatusCode.ERROR, message: failure.message });
  span.setAttributes(failure.attributes);
  try {
    if (error) span.recordException(error);
  } catch {
    // An error whose own fields cannot be read; it is told above.
  }
}

/**
 * Middy middleware for Lambda instrumentation with full span lifecycle
 *
 * Creates a span that wraps the entire handler execution, including:
 * - Trace context extraction from incoming events
 * - Cold start detection
 * - Semantic attributes for Lambda (faas.*, cloud.*)
 * - Error recording and status
 * - Response capture (optional)
 *
 * @param config - Optional instrumentation configuration
 * @returns Middy middleware object
 *
 * @remarks
 * This middleware uses Middy's before/after/onError hooks to manage
 * the span lifecycle. The span is created in `before`, ended in `after`
 * or `onError`. Middy runs neither when a later middleware answers early from
 * its own `before` (a cache hit, say), so such an invocation has no span.
 *
 * Semantic attributes set automatically:
 * - `faas.name` - Function name
 * - `faas.version` - Function version
 * - `faas.invocation.id` - AWS request ID
 * - `faas.coldstart` - Whether this is a cold start
 * - `faas.trigger` - Trigger type (http, pubsub, datasource, timer, other)
 * - `cloud.provider` - 'aws'
 * - `cloud.region` - AWS region
 * - `cloud.account.id` - AWS account ID (extracted from ARN)
 *
 * An SQS, SNS or EventBridge event makes it a CONSUMER span with `messaging.*`
 * attributes, in the producer's trace.
 */
export function tracingMiddleware(
  config?: LambdaInstrumentationConfig<LambdaEvent>,
): MiddlewareObj<LambdaEvent, unknown, Error, AWSLambdaContext> {
  /** Middy can end an invocation without telling: see `watch`. */
  let watched: Deadline | undefined;

  /** End the span just before Lambda's timeout, which would lose it. */
  const watch = (
    request: TracingRequest,
    span: Span,
    started: StartedInvocation,
  ): Deadline => {
    const lambdaContext = request.context;
    // An early answer, or an `onError` that throws before ours, ends one without
    // a hook. The next one tells, except where Lambda runs several at a time.
    if (
      watched?.invocationId !== lambdaContext.awsRequestId &&
      !process.env.AWS_LAMBDA_MAX_CONCURRENCY
    )
      watched?.cancel();
    const deadline: Deadline = {
      invocationId: lambdaContext.awsRequestId,
      cancel: () => {},
      passed: false,
      send: deliverInTime(lambdaContext, async () => {
        // At its timeout nobody else gets to flush.
        if (config?.flush !== false || deadline.passed) await flush();
      }),
    };
    deadline.cancel = watchDeadline(lambdaContext, {
      margin: config?.timeoutMargin,
      onNearTimeout: (error) => {
        // Another middleware answered, and Middy then skips our hooks: this is
        // the next invocation, not a timeout.
        const hasFailed = request.error !== undefined;
        if ('earlyResponse' in request && !hasFailed) return;
        deadline.passed = true;
        // It failed, and an `onError` before ours is slow, threw as well or has
        // answered. Which, Middy does not tell, and the failure is real.
        if (hasFailed) {
          recordFailure(span, request.error);
          forceKeep(span);
          span.end();
        } else {
          endNearTimeout(span, started, error);
        }
        void deadline.send();
      },
    });
    watched = deadline;
    return deadline;
  };

  /** Stop watching. True when the deadline has already ended the span. */
  const settled = async (request: TracingRequest): Promise<boolean> => {
    const deadline = request[DEADLINE_SYMBOL];
    deadline?.cancel();
    if (watched === deadline) watched = undefined;
    if (!deadline?.passed) return false;
    // Spans the handler finished since then still have to leave.
    await deadline.send();
    return true;
  };

  /** End the span and export it before Lambda freezes the sandbox on return. */
  const end = async (request: TracingRequest, span: Span): Promise<void> => {
    span.end();
    await request[DEADLINE_SYMBOL]?.send();
  };

  return {
    before: async (request: TracingRequest) => {
      const { event, context: lambdaContext } = request;
      const startedAt = Date.now();
      const parentContext =
        parentContextOf(event, config?.extractTraceContext) ?? context.active();
      const invocation = invocationSpan(event, lambdaContext);
      const span = getAutotelTracer('autotel-aws').startSpan(
        invocation.name,
        { kind: invocation.kind, attributes: invocation.attributes },
        parentContext,
      );
      request[SPAN_SYMBOL] = span;
      request[CONTEXT_SYMBOL] = otelTrace.setSpan(parentContext, span);
      request[DEADLINE_SYMBOL] = watch(request, span, {
        invocation,
        parent: parentContext,
        startedAt,
      });

      // Child spans the handler starts join the invocation span.
      return new Promise<void>((resolve) => {
        context.with(request[CONTEXT_SYMBOL]!, () => {
          resolve();
        });
      });
    },

    after: async (request: TracingRequest) => {
      const span = request[SPAN_SYMBOL];
      if (!span || (await settled(request))) return;

      if (config?.captureResponse) {
        span.setAttributes(responseAttributes(request.response));
      }
      span.setStatus({ code: SpanStatusCode.OK });

      await end(request, span);
    },

    onError: async (request: TracingRequest) => {
      const span = request[SPAN_SYMBOL];
      if (!span || (await settled(request))) return;

      if (request.error !== undefined) recordFailure(span, request.error);

      await end(request, span);
    },
  };
}

/**
 * @deprecated Use tracingMiddleware instead. LambdaMiddleware is an alias for backwards compatibility.
 */
export const LambdaMiddleware = tracingMiddleware;

/**
 * Get the current span from a Middy request object
 *
 * Useful for setting custom attributes within your handler when using
 * the tracing middleware.
 *
 * @param request - Middy request object
 * @returns The active span, or undefined if not available
 *
 * @example
 * ```typescript
 * const baseHandler = async (event, context) => {
 *   const span = getSpanFromRequest(request);
 *   if (span) {
 *     span.setAttribute('user.id', event.userId);
 *   }
 *   return { statusCode: 200 };
 * };
 * ```
 */
export function getSpanFromRequest(
  request: Request<any, any, any, any>,
): Span | undefined {
  // SAFETY: the symbol key is optional, and only tracingMiddleware writes it.
  return (request as TracingRequest)[SPAN_SYMBOL];
}

/**
 * Get the OpenTelemetry context from a Middy request object
 *
 * @param request - Middy request object
 * @returns The active context, or undefined if not available
 */
export function getContextFromRequest(
  request: Request<any, any, any, any>,
): OtelContext | undefined {
  // SAFETY: the symbol key is optional, and only tracingMiddleware writes it.
  return (request as TracingRequest)[CONTEXT_SYMBOL];
}
