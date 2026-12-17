// Lambda-delivered message events: the trace they join and the span they get.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EventBridgeEvent, SNSEvent, SQSEvent } from 'aws-lambda';
import { context, propagation, SpanKind, trace } from '@opentelemetry/api';
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from '@opentelemetry/core';
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';
import {
  extractEventBridgeContext,
  injectEventBridgeContext,
} from '../eventbridge';
import { createMockLambdaContext } from '../testing/lambda-harness';
import type { LambdaEvent } from '../types';
import { detectTriggerType, extractTraceContext } from './context-extractor';
import { traceLambda, wrapHandler } from './handler';
import { getContextFromRequest, tracingMiddleware } from './middleware';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const PRODUCER_SPAN_ID = '00f067aa0ba902b7';
const carrier = {
  traceparent: `00-${TRACE_ID}-${PRODUCER_SPAN_ID}-01`,
  baggage: 'tenant=acme',
};

const sqsEvent: SQSEvent = {
  Records: [
    {
      messageId: 'm-1',
      receiptHandle: 'handle',
      body: '{"id":"one"}',
      attributes: {
        ApproximateReceiveCount: '1',
        SentTimestamp: '1',
        SenderId: 'sender',
        ApproximateFirstReceiveTimestamp: '1',
      },
      messageAttributes: {
        traceparent: { stringValue: carrier.traceparent, dataType: 'String' },
        baggage: { stringValue: carrier.baggage, dataType: 'String' },
      },
      md5OfBody: 'md5',
      eventSource: 'aws:sqs',
      eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:orders',
      awsRegion: 'us-east-1',
    },
  ],
};

const snsEvent: SNSEvent = {
  Records: [
    {
      EventVersion: '1.0',
      EventSubscriptionArn: 'arn:aws:sns:us-east-1:123456789012:orders:sub',
      EventSource: 'aws:sns',
      Sns: {
        SignatureVersion: '1',
        Timestamp: '2026-12-17T00:00:00.000Z',
        Signature: 'signature',
        SigningCertUrl: 'https://example.com/cert',
        MessageId: 'm-1',
        Message: '{"id":"one"}',
        MessageAttributes: {
          traceparent: { Type: 'String', Value: carrier.traceparent },
          baggage: { Type: 'String', Value: carrier.baggage },
        },
        Type: 'Notification',
        UnsubscribeUrl: 'https://example.com/unsubscribe',
        TopicArn: 'arn:aws:sns:us-east-1:123456789012:orders',
        Subject: '',
      },
    },
  ],
};

const eventBridgeEvent: EventBridgeEvent<
  'OrderCreated',
  { id: string; _traceContext: typeof carrier }
> = {
  id: 'm-1',
  version: '0',
  account: '123456789012',
  time: '2026-12-17T00:00:00Z',
  region: 'us-east-1',
  resources: [],
  source: 'com.myapp.orders',
  'detail-type': 'OrderCreated',
  detail: { id: 'one', _traceContext: carrier },
};

const sources = [
  {
    name: 'SQS',
    event: { ...sqsEvent },
    attributes: {
      'messaging.system': 'aws_sqs',
      'messaging.destination.name': 'orders',
    },
  },
  {
    name: 'SNS',
    event: { ...snsEvent },
    attributes: {
      'messaging.system': 'aws_sns',
      'messaging.destination.name': 'orders',
    },
  },
  {
    name: 'EventBridge',
    event: { ...eventBridgeEvent },
    attributes: {
      'messaging.system': 'aws_eventbridge',
      'aws.eventbridge.source': 'com.myapp.orders',
      'aws.eventbridge.detail_type': 'OrderCreated',
    },
  },
] satisfies Array<{
  name: string;
  event: LambdaEvent;
  attributes: Record<string, string>;
}>;

describe('Lambda message events', () => {
  const exporter = new InMemorySpanExporter();
  beforeAll(() => {
    init({
      service: 'test',
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    });
    propagation.disable();
    propagation.setGlobalPropagator(
      new CompositePropagator({
        propagators: [
          new W3CTraceContextPropagator(),
          new W3CBaggagePropagator(),
        ],
      }),
    );
  });
  beforeEach(() => exporter.reset());

  const tenant = () =>
    propagation.getBaggage(context.active())?.getEntry('tenant')?.value;

  async function invoke(wrapper: string, event: LambdaEvent) {
    const lambdaContext = createMockLambdaContext({ functionName: 'fn' });
    let seenTenant: string | undefined;
    if (wrapper === 'tracingMiddleware') {
      const middleware = tracingMiddleware();
      const request = {
        event,
        context: lambdaContext,
        response: undefined,
        error: undefined,
        internal: {},
      };
      await middleware.before!(request);
      seenTenant = context.with(getContextFromRequest(request)!, tenant);
      await middleware.after!(request);
    } else {
      const handler = async () => {
        seenTenant = tenant();
      };
      const wrapped =
        wrapper === 'wrapHandler'
          ? wrapHandler(handler)
          : traceLambda(() => handler);
      await wrapped(event, lambdaContext);
    }
    const span = exporter
      .getFinishedSpans()
      .find((s) => s.name === 'lambda.fn');
    return { span: span!, tenant: seenTenant };
  }

  describe.each(['wrapHandler', 'traceLambda', 'tracingMiddleware'])(
    '%s',
    (wrapper) => {
      it.each(sources)(
        'joins the producer trace as a consumer: $name',
        async ({ event, attributes }) => {
          const { span, tenant: seen } = await invoke(wrapper, event);

          expect(span.spanContext().traceId).toBe(TRACE_ID);
          expect(span.parentSpanContext?.spanId).toBe(PRODUCER_SPAN_ID);
          expect(seen).toBe('acme');
          expect(span.kind).toBe(SpanKind.CONSUMER);
          expect(span.attributes).toMatchObject({
            'faas.trigger': 'pubsub',
            'messaging.operation.name': 'process',
            'messaging.operation.type': 'process',
            'messaging.message.id': 'm-1',
            ...attributes,
          });
          expect(span.attributes).not.toHaveProperty(
            'messaging.batch.message_count',
          );
        },
      );

      it('leaves other invocations as they were', async () => {
        const { span } = await invoke(wrapper, { headers: {} });
        expect(span.kind).toBe(SpanKind.INTERNAL);
        expect(span.attributes).not.toHaveProperty('messaging.system');
      });
    },
  );

  it('reports a batch by its size, not by one message id', async () => {
    const [record] = sqsEvent.Records;
    const { span } = await invoke('wrapHandler', {
      Records: [record!, { ...record!, messageId: 'm-2' }],
    });
    expect(span.attributes['messaging.batch.message_count']).toBe(2);
    expect(span.attributes).not.toHaveProperty('messaging.message.id');
  });

  it('handles an EventBridge event whose detail carries no context', async () => {
    const { span } = await invoke('wrapHandler', {
      ...eventBridgeEvent,
      id: undefined,
      detail: null,
    });
    expect(span.parentSpanContext).toBeUndefined();
    expect(span.kind).toBe(SpanKind.CONSUMER);
    expect(span.attributes).not.toHaveProperty('messaging.message.id');
  });

  it('reads back the context EventBridgePublisher injects', () => {
    const producer = { traceId: TRACE_ID, spanId: PRODUCER_SPAN_ID };
    const detail = context.with(
      trace.setSpanContext(context.active(), { ...producer, traceFlags: 1 }),
      () => injectEventBridgeContext({ id: 'one' }),
    );
    expect(extractEventBridgeContext({ detail })).toMatchObject(producer);
    expect(extractEventBridgeContext({ detail: { id: 'one' } })).toBe(
      undefined,
    );
  });

  it('reads an X-Ray header', () => {
    const header =
      'Root=1-5759e988-bd862e3fe1be46a994272793;Parent=53995c3f42cd8ad8;Sampled=1';
    expect(
      extractTraceContext({ headers: { 'x-amzn-trace-id': header } }),
    ).toMatchObject({
      traceId: '5759e988bd862e3fe1be46a994272793',
      spanId: '53995c3f42cd8ad8',
    });
  });

  it('keeps a schedule a timer, not a message', async () => {
    const schedule = {
      ...eventBridgeEvent,
      source: 'aws.events',
      'detail-type': 'Scheduled Event',
      detail: {},
    };
    expect(detectTriggerType(schedule)).toBe('timer');
    const { span } = await invoke('wrapHandler', schedule);
    expect(span.kind).toBe(SpanKind.INTERNAL);
    expect(span.attributes).not.toHaveProperty('messaging.system');
  });
});
