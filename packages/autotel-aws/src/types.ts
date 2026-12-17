/**
 * AWS-specific types for autotel-aws
 */

import type { Context } from 'aws-lambda';
import type { SpanContext } from '@opentelemetry/api';

/**
 * AWS Lambda event types
 */
export interface LambdaEvent {
  headers?: Record<string, string>;
  Records?: Array<{
    messageId?: string;
    eventSource?: string;
    eventSourceARN?: string;
    /** Lambda delivers these in lower camel case; the SQS API does not. */
    messageAttributes?: Record<
      string,
      { dataType: string; stringValue?: string }
    >;
    Sns?: {
      MessageId?: string;
      TopicArn?: string;
      MessageAttributes?: Record<string, { Type: string; Value?: string }>;
    };
    kinesis?: {
      data?: string;
    };
    /** SQS: the message, or the SNS notification envelope without raw delivery. */
    body?: string;
    /** SQS system attributes; `AWSTraceHeader` is X-Ray's context. */
    attributes?: { AWSTraceHeader?: string };
  }>;
  /** EventBridge envelope. */
  id?: string;
  source?: string;
  'detail-type'?: string;
  _autotel_trace_context?: SpanContext;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- a Lambda event is whatever its trigger sends; this type names only the fields autotel reads, and the rest pass through to the handler untouched
  [key: string]: unknown;
}

/**
 * AWS Lambda context.
 *
 * Aliased to `aws-lambda`'s `Context` so consumers can pass a standard
 * Lambda context through `wrapHandler`/`traceLambda`/`tracingMiddleware`
 * without narrowing or casting.
 */
export type LambdaContext = Context;

/**
 * AWS SDK v3 command metadata
 */
export interface AWSCommandMetadata {
  clientName: string;
  commandName: string;
  requestId?: string;
  httpStatusCode?: number;
  extendedRequestId?: string;
  cfId?: string;
}

/**
 * AWS service configuration
 */
export interface AWSServiceConfig {
  region?: string;
  endpoint?: string;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- passed through to the AWS SDK client config, whose options autotel does not own
  [key: string]: unknown;
}

/**
 * X-Ray annotation entry
 */
export interface XRayAnnotation {
  key: string;
  value: string | number | boolean;
}

/**
 * Trace context extraction result
 */
export interface ExtractedTraceContext {
  spanContext: SpanContext;
  traceState?: string;
}
