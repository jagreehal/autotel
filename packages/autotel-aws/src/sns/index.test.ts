import { expect, it } from 'vitest';
import { createTraceCollector } from 'autotel/testing';

import { SNSPublisher } from './index';

const client = { send: async () => ({ MessageId: '1' }) };
const topicArn = 'arn:aws:sns:eu-west-1:1:orders';

it('records the topic a message is published to', async () => {
  const collector = createTraceCollector();
  await new SNSPublisher(client, { topicArn }).publish({ message: 'hi' });

  const [span] = collector.getSpansByName('sns.publish');
  expect(span?.attributes['messaging.destination.name']).toBe('orders');
});

it('records the target of a message sent elsewhere, without the topic', async () => {
  const collector = createTraceCollector();
  const targetArn = 'arn:aws:sns:eu-west-1:1:priority-orders';
  await new SNSPublisher(client, { topicArn }).publish({
    message: 'hi',
    targetArn,
  });

  const [span] = collector.getSpansByName('sns.publish');
  expect(span?.attributes).toMatchObject({
    'messaging.operation.type': 'publish',
    'aws.sns.target_arn': targetArn,
  });
  expect(span?.attributes).not.toHaveProperty('messaging.destination.name');
});
