import { expect, it } from 'vitest';
import { createTraceCollector } from 'autotel/testing';

import { EventBridgePublisher } from './index';

const client = {
  send: async () => ({ Entries: [{ EventId: '1' }, { EventId: '2' }] }),
};

it.each(['orders-bus', 'arn:aws:events:eu-west-1:1:event-bus/orders-bus'])(
  'records a publish as a message sent to the bus %s',
  async (eventBusName) => {
    const collector = createTraceCollector();
    const publisher = new EventBridgePublisher(client, {
      source: 'shop',
      eventBusName,
    });
    await publisher.putEvent({ detailType: 'OrderPlaced', detail: {} });

    const [span] = collector.getSpansByName('eventbridge.PutEvents');
    expect(span?.attributes).toMatchObject({
      'messaging.system': 'aws_eventbridge',
      'messaging.operation.type': 'send',
      'messaging.destination.name': 'orders-bus',
      'aws.eventbridge.detail_type': 'OrderPlaced',
    });
  },
);

it.each([
  [['OrderPlaced', 'OrderPlaced'], 'OrderPlaced'],
  [['OrderPlaced', 'OrderPaid'], 'batch'],
])('names a batch of %j by the type its events share', async (types, name) => {
  const collector = createTraceCollector();
  const publisher = new EventBridgePublisher(client, { source: 'shop' });
  await publisher.putEvents(
    types.map((detailType) => ({ detailType, detail: {} })),
  );

  const [span] = collector.getSpansByName('eventbridge.PutEvents.batch');
  expect(span?.attributes['aws.eventbridge.detail_type']).toBe(name);
});
