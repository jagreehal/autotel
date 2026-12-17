/**
 * Lambda handler wrappers
 *
 * Provides instrumentation wrappers for AWS Lambda handlers with automatic
 * trace context extraction from various event sources (API Gateway, SQS, SNS, etc.).
 *
 * @example Simple wrapper
 * ```typescript
 * import { wrapHandler } from 'autotel-aws/lambda';
 *
 * export const handler = wrapHandler(async (event, context) => {
 *   return { statusCode: 200 };
 * });
 * ```
 *
 * @example With context access
 * ```typescript
 * import { traceLambda } from 'autotel-aws/lambda';
 *
 * export const handler = traceLambda(ctx => async (event, context) => {
 *   ctx.setAttribute('user.id', event.userId);
 *   return { statusCode: 200 };
 * });
 * ```
 */

import { context, SpanStatusCode } from '@opentelemetry/api';
import { flush, trace as autotelTrace, type TraceContext } from 'autotel';
import type { LambdaHandler } from './types';
import type { LambdaEvent, LambdaContext } from '../types';
import { parentContextOf } from './context-extractor';
import {
  invocationError,
  invocationSpan,
  responseAttributes,
} from './invocation';
import type { LambdaInstrumentationConfig } from '../config';

/**
 * Wrap Lambda handler with OpenTelemetry instrumentation
 *
 * Automatically extracts trace context from incoming events and creates
 * a root span for the Lambda invocation with proper semantic attributes.
 *
 * @param handler - The Lambda handler function to wrap
 * @param config - Optional instrumentation configuration
 * @returns Wrapped handler with automatic tracing
 *
 * @example Basic usage
 * ```typescript
 * export const handler = wrapHandler(async (event, context) => {
 *   // Your handler code - automatically traced
 *   return { statusCode: 200 };
 * });
 * ```
 *
 * @example With configuration
 * ```typescript
 * export const handler = wrapHandler(
 *   async (event, context) => {
 *     return { statusCode: 200, body: JSON.stringify({ result: 'ok' }) };
 *   },
 *   { captureResponse: true, extractTraceContext: true }
 * );
 * ```
 *
 * @remarks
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
export function wrapHandler<TEvent = LambdaEvent, TResult = unknown>(
  handler: LambdaHandler<TEvent, TResult>,
  config?: LambdaInstrumentationConfig<TEvent>,
): LambdaHandler<TEvent, TResult> {
  return traceLambda(() => handler, config);
}

/**
 * Functional API for Lambda with trace context access
 *
 * Similar to `wrapHandler`, but provides access to the trace context
 * for setting custom attributes during handler execution.
 *
 * @param factory - Factory function that receives trace context and returns a handler
 * @param config - Optional instrumentation configuration
 * @returns Wrapped handler with automatic tracing
 *
 * @example
 * ```typescript
 * export const handler = traceLambda(ctx => async (event, context) => {
 *   // Access trace context for custom attributes
 *   ctx.setAttribute('user.id', event.userId);
 *   ctx.setAttribute('order.id', event.orderId);
 *
 *   // Use X-Ray annotations for indexed attributes
 *   setXRayAnnotation('user.tier', event.userTier);
 *
 *   const result = await processOrder(event);
 *   ctx.setAttribute('order.status', result.status);
 *
 *   return { statusCode: 200, body: JSON.stringify(result) };
 * });
 * ```
 *
 * @remarks
 * The trace context (`ctx`) provides:
 * - `setAttribute(key, value)` - Set a single attribute
 * - `setAttributes(attrs)` - Set multiple attributes
 * - `setStatus(status)` - Set span status
 * - `recordException(error)` - Record an exception
 * - `traceId`, `spanId` - Trace identifiers
 */
export function traceLambda<TEvent = LambdaEvent, TResult = unknown>(
  factory: (ctx: TraceContext) => LambdaHandler<TEvent, TResult>,
  config?: LambdaInstrumentationConfig<TEvent>,
): LambdaHandler<TEvent, TResult> {
  return async (
    event: TEvent,
    lambdaContext: LambdaContext,
  ): Promise<TResult> => {
    const parentContext = parentContextOf(event, config?.extractTraceContext);
    const invocation = invocationSpan(event, lambdaContext);

    const run = (): Promise<TResult> =>
      autotelTrace.run(
        { name: invocation.name, spanKind: invocation.kind },
        async (ctx): Promise<TResult> => {
          ctx.setAttributes(invocation.attributes);
          try {
            const result = await factory(ctx)(event, lambdaContext);
            if (config?.captureResponse) {
              ctx.setAttributes(responseAttributes(result));
            }
            return result;
          } catch (error) {
            const failure = invocationError(error);
            ctx.setStatus({
              code: SpanStatusCode.ERROR,
              message: failure.message,
            });
            ctx.setAttributes(failure.attributes);
            throw error;
          }
        },
      );

    const execute = (): Promise<TResult> =>
      parentContext ? context.with(parentContext, run) : run();

    if (config?.flush === false) return execute();

    // Lambda freezes the sandbox on return, so the invocation span leaves
    // here or not until the next invocation. A failed flush is already
    // logged and must not change the handler's outcome.
    try {
      return await execute();
    } finally {
      await flush().catch(() => {});
    }
  };
}
