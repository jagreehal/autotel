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
import { flush } from 'autotel';
import type { LambdaEvent } from '../types';
import type { LambdaInstrumentationConfig } from '../config';
import { parentContextOf } from './context-extractor';
import {
  invocationError,
  invocationSpan,
  responseAttributes,
} from './invocation';

const SPAN_SYMBOL = Symbol.for('autotel-aws.span');
const CONTEXT_SYMBOL = Symbol.for('autotel-aws.context');

interface TracingRequest<
  TEvent = LambdaEvent,
  TResult = unknown,
> extends Request<TEvent, TResult, Error, AWSLambdaContext> {
  [SPAN_SYMBOL]?: Span;
  [CONTEXT_SYMBOL]?: OtelContext;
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
 * or `onError`.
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
  const tracer = otelTrace.getTracer('autotel-aws');

  /**
   * Ends the invocation span and, unless `flush: false`, exports it before
   * Lambda freezes the sandbox on return. A failed flush is already logged
   * and must never fail the invocation or replace the handler's own error.
   */
  const end = async (span: Span): Promise<void> => {
    span.end();
    if (config?.flush !== false) await flush().catch(() => {});
  };

  return {
    before: async (request: TracingRequest) => {
      const { event, context: lambdaContext } = request;
      const parentContext =
        parentContextOf(event, config?.extractTraceContext) ?? context.active();
      const invocation = invocationSpan(event, lambdaContext);
      const span = tracer.startSpan(
        invocation.name,
        { kind: invocation.kind, attributes: invocation.attributes },
        parentContext,
      );
      request[SPAN_SYMBOL] = span;
      request[CONTEXT_SYMBOL] = otelTrace.setSpan(parentContext, span);

      // Child spans the handler starts join the invocation span.
      return new Promise<void>((resolve) => {
        context.with(request[CONTEXT_SYMBOL]!, () => {
          resolve();
        });
      });
    },

    after: async (request: TracingRequest) => {
      const span = request[SPAN_SYMBOL];
      if (!span) return;

      if (config?.captureResponse) {
        span.setAttributes(responseAttributes(request.response));
      }
      span.setStatus({ code: SpanStatusCode.OK });

      await end(span);
    },

    onError: async (request: TracingRequest) => {
      const span = request[SPAN_SYMBOL];
      if (!span) return;

      const error = request.error;
      if (error) {
        const failure = invocationError(error);
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: failure.message,
        });
        span.setAttributes(failure.attributes);
        span.recordException(error);
      }

      await end(span);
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
