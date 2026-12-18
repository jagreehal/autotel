import { expect, it } from 'vitest';
import { createTraceCollector } from 'autotel/testing';

import { buildKinesisAttributes } from '../attributes';
import { KinesisConsumer } from './index';

it.each([
  ['put', 'send'],
  ['get', 'receive'],
  ['process', 'process'],
] as const)('records a Kinesis %s as a %s operation', (operation, type) => {
  expect(
    buildKinesisAttributes({ streamName: 'orders', operation }),
  ).toMatchObject({
    'messaging.destination.name': 'orders',
    'messaging.operation.name': operation,
    'messaging.operation.type': type,
  });
});

it('records each record handler as processing, and the read as receiving', async () => {
  const collector = createTraceCollector();
  const client = {
    send: async () => ({
      Records: [{ SequenceNumber: '1', PartitionKey: 'a', Data: '{}' }],
    }),
  };
  const consumer = new KinesisConsumer(client, { streamName: 'orders' });
  await consumer.processRecords('iterator', async () => {});

  const [read] = collector.getSpansByName('kinesis.get');
  const [handled] = collector.getSpansByName('kinesis.process');
  expect(read?.attributes['messaging.operation.type']).toBe('receive');
  expect(handled?.attributes).toMatchObject({
    'messaging.destination.name': 'orders',
    'messaging.operation.type': 'process',
  });
});
