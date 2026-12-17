/**
 * Extraction against how Lambda actually delivers events: header casing from
 * REST API Gateway, and SNS→SQS without raw message delivery (the default).
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SQSEvent } from 'aws-lambda';
import { propagation } from '@opentelemetry/api';
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from '@opentelemetry/core';
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';
import { createMockLambdaContext } from '../testing/lambda-harness';
import { extractTraceContext } from './context-extractor';
import { wrapHandler } from './handler';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const PARENT_SPAN_ID = '00f067aa0ba902b7';
const TRACEPARENT = `00-${TRACE_ID}-${PARENT_SPAN_ID}-01`;

describe('Lambda event delivery shapes', () => {
  const exporter = new InMemorySpanExporter();

  beforeAll(() => {
    init({
      service: 'delivery-test',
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

  it('reads X-Amzn-Trace-Id when REST API Gateway preserves header case', () => {
    // REST API proxy integration keeps the client's header casing; HTTP API
    // lowercases. X-Ray SDKs and some gateways send the canonical mixed case.
    const header =
      'Root=1-5759e988-bd862e3fe1be46a994272793;Parent=53995c3f42cd8ad8;Sampled=1';

    expect(
      extractTraceContext({
        headers: { 'X-Amzn-Trace-Id': header },
      }),
    ).toMatchObject({
      traceId: '5759e988bd862e3fe1be46a994272793',
      spanId: '53995c3f42cd8ad8',
    });
  });

  it('joins the SNSPublisher trace when SNS→SQS uses the default (non-raw) envelope', async () => {
    // Without RawMessageDelivery, SNS puts MessageAttributes inside the SQS
    // body JSON; the SQS record's own messageAttributes stay empty.
    const event: SQSEvent = {
      Records: [
        {
          messageId: 'sqs-1',
          receiptHandle: 'handle',
          body: JSON.stringify({
            Type: 'Notification',
            MessageId: 'sns-1',
            TopicArn: 'arn:aws:sns:us-east-1:123456789012:orders',
            Message: '{"id":"one"}',
            Timestamp: '2026-12-17T00:00:00.000Z',
            SignatureVersion: '1',
            Signature: 'sig',
            SigningCertUrl: 'https://example.com/cert',
            UnsubscribeUrl: 'https://example.com/unsub',
            MessageAttributes: {
              traceparent: { Type: 'String', Value: TRACEPARENT },
              baggage: { Type: 'String', Value: 'tenant=acme' },
            },
          }),
          attributes: {
            ApproximateReceiveCount: '1',
            SentTimestamp: '1',
            SenderId: 'sender',
            ApproximateFirstReceiveTimestamp: '1',
          },
          messageAttributes: {},
          md5OfBody: 'md5',
          eventSource: 'aws:sqs',
          eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:orders',
          awsRegion: 'us-east-1',
        },
      ],
    };

    await wrapHandler(async (_event: SQSEvent) => {})(
      event,
      createMockLambdaContext({ functionName: 'fn' }),
    );

    const span = exporter
      .getFinishedSpans()
      .find((s) => s.name === 'lambda.fn');
    expect(span?.spanContext().traceId).toBe(TRACE_ID);
    expect(span?.parentSpanContext?.spanId).toBe(PARENT_SPAN_ID);
  });

  it('reads AWSTraceHeader from SQS system attributes (where X-Ray puts it)', () => {
    // SQS does not put X-Ray on messageAttributes or headers; active tracing
    // and the X-Ray SDK set attributes.AWSTraceHeader on the record.
    expect(
      extractTraceContext({
        Records: [
          {
            messageId: 'm-1',
            eventSource: 'aws:sqs',
            eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:orders',
            messageAttributes: {},
            attributes: {
              AWSTraceHeader:
                'Root=1-5759e988-bd862e3fe1be46a994272793;Parent=53995c3f42cd8ad8;Sampled=1',
            },
          },
        ],
      }),
    ).toMatchObject({
      traceId: '5759e988bd862e3fe1be46a994272793',
      spanId: '53995c3f42cd8ad8',
    });
  });
});
