import { SQSClient } from '@aws-sdk/client-sqs';
import { init } from 'autotel';
import { SQSConsumer } from 'autotel-aws/sqs';

import { env } from './order';
import { settle } from './settle';

init({ service: 'billing', endpoint: env('OTLP_ENDPOINT') });

const consumer = new SQSConsumer(new SQSClient({}), {
  queueUrl: env('ORDERS_QUEUE_URL'),
  // One at a time, so a message never waits out its visibility timeout.
  maxMessages: 1,
  visibilityTimeout: 5,
  waitTimeSeconds: 1,
});

void consumer.poll((message) =>
  settle(message.body, message.systemAttributes.ApproximateReceiveCount),
);
process.send?.({ ready: true });
