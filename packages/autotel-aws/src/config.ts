/**
 * AWS configuration types and utilities
 */

import type { AWSServiceConfig } from './types';

/**
 * AWS resource detector configuration
 */
export interface AWSResourceDetectorConfig {
  /**
   * Auto-detect EC2 instance metadata
   * @default true
   */
  ec2?: boolean;

  /**
   * Auto-detect ECS task metadata
   * @default true
   */
  ecs?: boolean;

  /**
   * Auto-detect EKS cluster metadata
   * @default true
   */
  eks?: boolean;

  /**
   * Auto-detect Lambda function metadata
   * @default true
   */
  lambda?: boolean;
}

/**
 * AWS initialization configuration
 */
export interface AWSInitConfig {
  /**
   * Service name
   */
  service: string;

  /**
   * OTLP endpoint
   */
  endpoint?: string;

  /**
   * OTLP headers (e.g., authentication tokens)
   */
  headers?: Record<string, string>;

  /**
   * Auto-detect AWS resources
   * @default false
   */
  autoDetectResources?: boolean | AWSResourceDetectorConfig;

  /**
   * AWS region
   */
  region?: string;

  /**
   * Additional resource attributes
   */
  resourceAttributes?: Record<string, string>;
}

/** W3C Trace Context fields, as found in headers or any other carrier. */
export type TraceCarrier = {
  traceparent?: string;
  tracestate?: string;
  baggage?: string;
};

/**
 * Lambda instrumentation configuration
 */
export interface LambdaInstrumentationConfig<TEvent = unknown> {
  /**
   * Capture response in span attributes
   * @default false
   */
  captureResponse?: boolean;

  /**
   * Extract trace context from the event.
   *
   * `true` reads the places AWS puts it: API Gateway headers (any case),
   * SQS/SNS message attributes, the SNS envelope SQS delivers without raw
   * message delivery, EventBridge `detail._traceContext`, and X-Ray from the
   * `X-Amzn-Trace-Id` header or SQS's `AWSTraceHeader`. W3C wins over X-Ray. Pass a function when
   * the protocol carries it somewhere else, e.g. MCP's W3C context in the JSON
   * body's `params._meta`: return a W3C carrier (`traceparent`, and
   * `tracestate`/`baggage` if present), or `undefined` to fall back to the
   * built-in extraction.
   * @default true
   */
  extractTraceContext?: boolean | ((event: TEvent) => TraceCarrier | undefined);

  /**
   * Service name override
   */
  service?: string;

  /**
   * Flush pending telemetry before the handler returns.
   *
   * Lambda freezes the execution environment the moment the handler resolves,
   * so spans still sitting in the batch exporter are not sent until the next
   * invocation — or never, if the sandbox is recycled first. Leave this on
   * unless you flush yourself (an extension or an OTel Collector sidecar).
   * An invocation about to time out is flushed all the same: nobody else can.
   * @default true
   */
  flush?: boolean;

  /**
   * Milliseconds before Lambda's timeout at which a handler that is still
   * running has its span ended as an error (`lambda.near_timeout: true`) and
   * exported. Lambda runs no code once it times out, so without this a timed-out
   * invocation leaves no span. The handler is not interrupted: if it finishes in
   * the time left, its result is returned as usual. One that blocks the event
   * loop past that point and then finishes has a normal span: it is no longer
   * running when that is noticed, and did not time out. With less than twice this left
   * at the start, the span ends halfway through that time instead. An
   * invocation a head sampler dropped gets its span at that point, unless
   * sampling is off. `false` turns this off; 0 means the default.
   * @default 500
   */
  timeoutMargin?: number | false;
}

/**
 * SDK instrumentation configuration
 */
export interface SDKInstrumentationConfig {
  /**
   * Capture request payload
   * @default false
   */
  captureRequest?: boolean;

  /**
   * Capture response payload
   * @default false
   */
  captureResponse?: boolean;

  /**
   * Service name override
   */
  service?: string;
}

/**
 * X-Ray configuration
 */
export interface XRayConfig {
  /**
   * Enable X-Ray propagator
   * @default false
   */
  propagator?: boolean;

  /**
   * Enable X-Ray remote sampling
   * @default false
   */
  remoteSampling?: boolean;

  /**
   * Use X-Ray trace ID format
   * @default false
   */
  idGenerator?: boolean;
}

/**
 * Merge AWS service config with defaults
 */
export function mergeServiceConfig(
  config?: AWSServiceConfig,
  defaults?: AWSServiceConfig,
): AWSServiceConfig {
  return {
    ...defaults,
    ...config,
  };
}
