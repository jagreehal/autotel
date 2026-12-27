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

import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  context,
  SpanStatusCode,
  trace as otelTrace,
} from '@opentelemetry/api';
import {
  flush,
  flushRootTelemetry,
  getContextSpan,
  trace as autotelTrace,
  withEnvParent,
  type TraceContext,
} from 'autotel';
import { getConfig } from 'autotel/config';
import type { LambdaHandler } from './types';
import type { LambdaEvent, LambdaContext } from '../types';
import { parentContextOf } from './context-extractor';
import {
  deliverInTime,
  endNearTimeout,
  isExported,
  markNearTimeout,
  watchDeadline,
  type LambdaNearTimeoutError,
  remainingTime,
} from './deadline';
import {
  invocationError,
  invocationSpan,
  responseAttributes,
} from './invocation';
import type { LambdaInstrumentationConfig } from '../config';

/** How long the first flush waits for what a root span delivers, at most. */
const DELIVERY_PATIENCE_MS = 200;

const runNow = <T>(work: () => T): T => work();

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
 *
 * A handler still running just before Lambda's timeout has its span ended as an
 * error and exported (`timeoutMargin`); Lambda would otherwise lose it.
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
    const startedAt = Date.now();
    const parentContext = parentContextOf(event, config?.extractTraceContext);
    const parent = parentContext ?? context.active();
    const invocation = invocationSpan(event, lambdaContext);
    // Lambda freezes the sandbox on return, so the invocation span leaves
    // before that or not until the next invocation.
    const caller = otelTrace.getSpanContext(parent);
    const send = deliverInTime(lambdaContext, async () => {
      // `init()` still decides what a root span delivers, and may wait longer
      // for it than `flush()` does. Inside a local span, that span is the root,
      // and a sampler may have left none at all.
      const isRoot = hasSpan && (!caller || caller.isRemote);
      // First, while the queue still holds the events it waits for.
      const delivering = isRoot
        ? withinInvocation(() => flushRootTelemetry())
        : undefined;
      const flushIfAsked = async () => {
        // At its timeout nobody else gets to flush.
        if (config?.flush === false && !nearTimeout) return;
        // It has logged why it failed, and the rest still has to leave.
        await flush().catch(() => {});
      };
      const delivered = delivering?.then(() => true);
      // As a rule one flush, with what a subscriber or span processor recorded.
      // One that is slow, or a timeout, must not hold up what is ready to go.
      const left = nearTimeout ? 0 : (remainingTime(lambdaContext) ?? Infinity);
      const patience = sleep(Math.min(left / 10, DELIVERY_PATIENCE_MS), false, {
        ref: false,
      });
      const isDelivered = await Promise.race([delivered ?? true, patience]);
      await flushIfAsked();
      if (isDelivered) return;
      await delivered;
      await flushIfAsked();
    });

    let hasSpan = false;
    /** Runs what it is given where the handler ran, with its span and baggage. */
    let withinInvocation: typeof runNow = runNow;
    let handled: Promise<TResult> | undefined;
    let nearTimeout: LambdaNearTimeoutError | undefined;

    /** What `start` resolves with, or a rejection just before Lambda gives up. */
    const beforeDeadline = async (
      start: () => Promise<TResult>,
    ): Promise<TResult> => {
      let cancel = () => {};
      // Watched from before the handler starts: what it does before its first
      // `await` counts too.
      const deadline = new Promise<never>((_resolve, reject) => {
        cancel = watchDeadline(lambdaContext, {
          margin: config?.timeoutMargin,
          onNearTimeout: (error) => {
            nearTimeout = error;
            reject(error);
          },
        });
      });
      try {
        return await Promise.race([start(), deadline]);
      } finally {
        cancel();
      }
    };

    const run = (): Promise<TResult> =>
      autotelTrace.run(
        {
          name: invocation.name,
          spanKind: invocation.kind,
          // `send` does this, without holding up a handler near its timeout.
          flushOnRootSpanEnd: false,
        },
        async (ctx): Promise<TResult> => {
          hasSpan = ctx.spanId !== '';
          ctx.setAttributes(invocation.attributes);
          try {
            const result = await beforeDeadline(() => {
              handled = Promise.resolve(factory(ctx)(event, lambdaContext));
              return handled;
            });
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
            if (nearTimeout && error === nearTimeout) {
              // Without a span of its own, the active one is the caller's.
              const span = hasSpan ? getContextSpan(ctx) : undefined;
              if (span && isExported(span)) {
                markNearTimeout(span, nearTimeout);
              } else {
                endNearTimeout(
                  undefined,
                  // The parent `trace.run` would have given it.
                  {
                    invocation,
                    parent: withEnvParent(parent),
                    startedAt,
                    tracer: getConfig().tracer,
                  },
                  nearTimeout,
                );
                hasSpan = true;
              }
            }
            throw error;
          } finally {
            withinInvocation = AsyncLocalStorage.snapshot();
          }
        },
      );

    const execute = (): Promise<TResult> =>
      parentContext ? context.with(parentContext, run) : run();

    try {
      return await execute();
    } catch (error) {
      // A handler may reject with undefined, which is no deadline either.
      if (!handled || !nearTimeout || error !== nearTimeout) throw error;
      // The span has ended; the handler has not. Send the span meanwhile, and
      // let the handler finish if it can.
      void send();
      return await handled;
    } finally {
      await send();
    }
  };
}
