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
   * @default true
   */
  flush?: boolean;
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
