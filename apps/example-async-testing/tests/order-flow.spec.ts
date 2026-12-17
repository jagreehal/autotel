import { inject } from 'vitest';
import { describe, expect, test } from 'autotel-vitest';
import type { ScenarioSpec } from 'autotel-schema';

import { flow, ms, placeOrder } from './flow';

const orders = inject('queue');
const settled = { 'aws.eventbridge.detail_type': 'OrderSettled' };

const orderPlaced: ScenarioSpec = {
  description: 'order.placed',
  completion: {
    mode: 'terminal-event',
    event: 'receipt.send',
    observationBudgetMs: 20_000,
  },
  events: {
    'sqs.send': { cardinality: 'exactly 1' },
    'order.settle': { cardinality: 'exactly 1' },
    'receipt.send': { cardinality: 'exactly 1' },
  },
  edges: [
    ['sqs.send', 'order.settle'],
    ['order.settle', 'receipt.send'],
  ],
};

describe.concurrent('order flow', () => {
  test('an order is billed once and gets one receipt', async () => {
    const trace = await flow(await placeOrder());
    expect(trace).toHaveReceivedRequest({ route: '/orders', status: 202 });
    expect(trace).toHavePublished(orders, { service: 'api', times: 1 });
    expect(trace).toHaveConsumed(orders, { service: 'billing', times: 1 });
    expect(trace).toHavePublished(settled, { service: 'billing', times: 1 });
    expect(trace).toHaveConsumed(settled, {
      service: 'notifications',
      times: 1,
    });
    expect(trace).toConformTo(orderPlaced);
  });

  test('a lost message: the API said 202 and nothing followed', async () => {
    const traceId = await placeOrder('lost');
    await expect(flow(traceId, { timeoutMs: ms(3000) })).rejects.toThrow(
      /is incomplete after \d+ms[^]*received 1 span\(s\):\n  api: /,
    );
    const trace = await flow(traceId, { until: undefined });
    expect(trace).not.toHavePublished(orders);
  });

  test('a slow worker is late, not missing', async () => {
    const trace = await flow(await placeOrder('slow'));
    expect(trace).toHaveConsumed(orders, { times: 1 });
  });

  test('a failed attempt is redelivered, and both attempts show', async () => {
    const trace = await flow(await placeOrder('fails-once'));
    expect(trace).toHavePublished(orders, { times: 1 });
    expect(trace).toHaveConsumed(orders, { times: 2 });
    expect(trace).toHaveConsumed(settled, { times: 1 });
    expect(trace).not.toConformTo(orderPlaced);
  });

  test('a duplicate send settles the order twice', async () => {
    const trace = await flow(await placeOrder('duplicate'));
    expect(trace).toHavePublished(orders, { times: 2 });
    expect(trace).toHaveConsumed(settled, { times: 2 });
    expect(() => expect(trace).toConformTo(orderPlaced)).toThrow(
      /"receipt.send" observed 2×, contract allows at most 1/,
    );
  });

  test('a hop that drops traceparent is named as the likely cause', async () => {
    const traceId = await placeOrder('drops-context');
    await expect(flow(traceId, { timeoutMs: ms(8000) })).rejects.toThrow(
      /did a hop drop traceparent\?/,
    );
  });
});
