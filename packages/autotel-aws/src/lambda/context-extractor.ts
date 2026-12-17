/**
 * Extract trace context from Lambda events
 */

import {
  context,
  defaultTextMapGetter,
  propagation,
  trace,
} from '@opentelemetry/api';
import type { Attributes, Context, SpanContext } from '@opentelemetry/api';
import type { LambdaEvent } from '../types';
import type { LambdaInstrumentationConfig, TraceCarrier } from '../config';
import { AWS_ATTRS } from '../attributes';
import { AWSXRayPropagator } from '@opentelemetry/propagator-aws-xray';

/**
 * Extract trace context from Lambda event
 *
 * Supports:
 * - API Gateway (W3C Trace Context headers)
 * - SQS (message attributes, the SNS envelope in the body, `AWSTraceHeader`)
 * - SNS (message attributes)
 * - EventBridge (`detail._traceContext`, as `EventBridgePublisher` injects it)
 * - X-Ray header (Lambda integration)
 * - Step Functions (payload context)
 */
export function extractTraceContext(
  event: LambdaEvent,
): SpanContext | undefined {
  const extracted = extractEventContext(event);
  return extracted ? trace.getSpanContext(extracted) : undefined;
}

const XRAY_HEADER = 'x-amzn-trace-id';

type TraceField = keyof TraceCarrier;

/** A W3C carrier read through `get`, or `undefined` without a traceparent. */
function w3cCarrier(
  get: (field: TraceField) => string | undefined,
): TraceCarrier | undefined {
  const traceparent = get('traceparent');
  if (!traceparent) return undefined;
  return {
    traceparent,
    tracestate: get('tracestate'),
    baggage: get('baggage'),
  };
}

/**
 * A header whatever its case: REST API Gateway passes the client's casing
 * through (`X-Amzn-Trace-Id`), while HTTP APIs and ALB lower-case it.
 */
function header(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return value;
  }
  return undefined;
}

/** The parts of an SNS notification envelope read here. */
interface SnsEnvelope {
  Type?: string;
  MessageAttributes?: Record<string, { Value?: string }>;
}

/**
 * SNS to SQS without raw message delivery (the default) hands the consumer
 * the whole SNS notification as the SQS body, with the producer's message
 * attributes inside it and none on the SQS record.
 */
function snsEnvelopeCarrier(
  body: string | undefined,
): TraceCarrier | undefined {
  if (!body?.includes('"MessageAttributes"')) return undefined;
  let envelope: SnsEnvelope;
  try {
    // SAFETY: only optional string fields are read, after the Type check;
    // the propagator ignores a traceparent that is not a valid string.
    envelope = JSON.parse(body) as SnsEnvelope;
  } catch {
    return undefined;
  }
  if (envelope?.Type !== 'Notification') return undefined;
  return w3cCarrier((field) => envelope.MessageAttributes?.[field]?.Value);
}

function fromW3C(carrier: TraceCarrier): Context {
  return propagation.extract(context.active(), carrier);
}

function fromXRay(value: string): Context {
  return new AWSXRayPropagator().extract(
    context.active(),
    { [XRAY_HEADER]: value },
    defaultTextMapGetter,
  );
}

/**
 * Keep the full context internally so baggage survives extraction. W3C
 * context wins over X-Ray wherever both are present.
 */
function extractEventContext(event: LambdaEvent): Context | undefined {
  // API Gateway / ALB
  const headers = w3cCarrier((field) => header(event.headers, field));
  if (headers) return fromW3C(headers);

  // SQS (message attributes, or an SNS envelope in the body) and SNS. A batch
  // joins its first message's trace.
  const record = event.Records?.[0];
  if (record) {
    const carrier =
      w3cCarrier((field) => record.messageAttributes?.[field]?.stringValue) ??
      w3cCarrier((field) => record.Sns?.MessageAttributes?.[field]?.Value) ??
      snsEnvelopeCarrier(record.body);
    if (carrier) return fromW3C(carrier);
    // SQS carries X-Ray as a system attribute, not a message attribute.
    const awsTraceHeader = record.attributes?.AWSTraceHeader;
    if (awsTraceHeader) return fromXRay(awsTraceHeader);
  }

  // EventBridge: the publisher's context in the detail
  if (event['detail-type']) {
    // SAFETY: detail is the publisher's own JSON. Only an optional field is
    // read, and the propagator ignores a traceparent that is not a valid string.
    const detail = event.detail as
      { _traceContext?: TraceCarrier } | null | undefined;
    if (detail?._traceContext?.traceparent) {
      return fromW3C(detail._traceContext);
    }
  }

  // X-Ray header (Lambda integration)
  const xray = header(event.headers, XRAY_HEADER);
  if (xray) return fromXRay(xray);

  // Step Functions: the context in the payload
  if (event._autotel_trace_context) {
    return trace.setSpanContext(context.active(), event._autotel_trace_context);
  }

  return undefined;
}

/**
 * Detect Lambda trigger type from event
 */
export function detectTriggerType(
  event: LambdaEvent,
): 'http' | 'pubsub' | 'datasource' | 'timer' | 'other' {
  // API Gateway / ALB
  if (event.headers || event.requestContext || event.httpMethod) {
    return 'http';
  }

  // SQS
  if (event.Records?.some((r) => r.messageAttributes || 'messageId' in r)) {
    return 'pubsub';
  }

  // SNS
  if (event.Records?.some((r) => r.Sns)) {
    return 'pubsub';
  }

  // Kinesis
  if (event.Records?.some((r) => r.kinesis)) {
    return 'datasource';
  }

  // EventBridge schedule
  if (event.source === 'aws.events') {
    return 'timer';
  }

  // EventBridge event
  if (event['detail-type']) {
    return 'pubsub';
  }

  return 'other';
}

/**
 * Messaging attributes for an invocation that delivers messages (SQS, SNS,
 * EventBridge), or `undefined` for any other. Their presence is what makes the
 * invocation span a CONSUMER span.
 */
export function messageConsumerAttributes(
  event: LambdaEvent,
): Attributes | undefined {
  const process = {
    'messaging.operation.name': 'process',
    'messaging.operation.type': 'process',
  };

  const records = event.Records;
  const first = records?.[0];
  if (records && (first?.eventSource === 'aws:sqs' || first?.Sns)) {
    const arn = first.Sns ? first.Sns.TopicArn : first.eventSourceARN;
    return {
      ...process,
      'messaging.system': first.Sns ? 'aws_sns' : 'aws_sqs',
      'messaging.destination.name': arn?.split(':').pop(),
      ...(records.length === 1
        ? { 'messaging.message.id': first.Sns?.MessageId ?? first.messageId }
        : { 'messaging.batch.message_count': records.length }),
    };
  }

  if (event['detail-type'] && event.source !== 'aws.events') {
    // No destination: the event does not say which bus it came through.
    return {
      ...process,
      'messaging.system': 'aws_eventbridge',
      'messaging.message.id': event.id,
      [AWS_ATTRS.EVENTBRIDGE_SOURCE]: event.source,
      [AWS_ATTRS.EVENTBRIDGE_DETAIL_TYPE]: event['detail-type'],
    };
  }

  return undefined;
}

/**
 * The invocation's parent: from a caller-supplied carrier when one is configured
 * and yields a valid span context, else from wherever AWS put it.
 */
export function parentContextOf<TEvent>(
  event: TEvent,
  option?: LambdaInstrumentationConfig<TEvent>['extractTraceContext'],
): Context | undefined {
  if (option === false) return undefined;

  if (option !== undefined && option !== true) {
    const carrier = option(event);
    // Drop only the active span so the carrier alone decides the parent;
    // baggage, suppression and app context stay.
    const fromCarrier = carrier
      ? propagation.extract(trace.deleteSpan(context.active()), carrier)
      : undefined;

    const spanContext = fromCarrier
      ? trace.getSpanContext(fromCarrier)
      : undefined;
    if (spanContext && trace.isSpanContextValid(spanContext))
      return fromCarrier;
  }

  // SAFETY: extractEventContext only probes optional fields (headers, Records,
  // X-Ray) and returns undefined for an event that has none of them.
  return extractEventContext(event as LambdaEvent);
}
