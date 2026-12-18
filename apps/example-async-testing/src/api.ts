import { SQSClient } from '@aws-sdk/client-sqs';
import { serve } from '@hono/node-server';
import { init } from 'autotel';
import { SQSProducer } from 'autotel-aws/sqs';
import { otel } from 'autotel-hono';
import { Hono } from 'hono';

import { env, type Order } from './order';

init({ service: 'api', endpoint: env('OTLP_ENDPOINT') });

const orders = { queueUrl: env('ORDERS_QUEUE_URL') };
const sqs = new SQSClient({});
const producer = new SQSProducer(sqs, orders);
const forgetful = new SQSProducer(sqs, {
  ...orders,
  injectTraceContext: false,
});

const app = new Hono();
app.use(otel({ serviceName: 'api' }));
app.post('/orders', async (c) => {
  const order = await c.req.json<Order>();
  const message = { body: JSON.stringify(order) };
  if (order.fault === 'drops-context') await forgetful.send(message);
  else if (order.fault !== 'lost') await producer.send(message);
  if (order.fault === 'duplicate') await producer.send(message);
  // 202 either way: the caller cannot tell a lost order from a slow one.
  return c.json({ id: order.id }, 202);
});

serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) =>
  process.send?.({ port: info.port }),
);
