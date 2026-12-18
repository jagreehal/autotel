import { EventBridgeClient } from '@aws-sdk/client-eventbridge';
import { trace } from 'autotel';
import { EventBridgePublisher } from 'autotel-aws/eventbridge';

import { env, type Order } from './order';

const events = new EventBridgePublisher(new EventBridgeClient({}), {
  source: env('EVENT_SOURCE'),
});

/** Bill the order in an SQS message body, and announce it. */
export async function settle(body: string, receiveCount: string | undefined) {
  // SAFETY: the API is the only writer to this queue, and it sends an Order.
  const order = JSON.parse(body) as Order;
  if (order.fault === 'fails-once' && receiveCount === '1') {
    throw new Error('card processor unavailable');
  }
  if (order.fault === 'slow') {
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  await trace.run('order.settle', () =>
    events.putEvent({ detailType: 'OrderSettled', detail: { id: order.id } }),
  );
}
