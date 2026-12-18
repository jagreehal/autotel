import { inject } from 'vitest';
import { expect, test } from 'autotel-vitest';
import { createServerlessSpyListener } from 'serverless-spy';

import type { ServerlessSpyEvents } from '../../infra/spy-events';
import type { Order } from '../../src/order';
import { flow, ms, placeOrder } from '../flow';

// serverless-spy sees the payload at each hop, and the trace sees which
// service handled it and how many times.
test('the payloads and the path of one order', async () => {
  const spy = await createServerlessSpyListener<ServerlessSpyEvents>({
    serverlessSpyWsUrl: inject('spyUrl'),
  });
  try {
    const id = crypto.randomUUID();
    const traceId = await placeOrder(undefined, id);

    const message = await spy.waitForSqsOrders<Order>({
      condition: ({ body }) => body.id === id,
      timoutMs: ms(10_000),
    });
    expect(message.getData().body).toEqual({ id });
    const settled = await spy.waitForEventBridgeRuleDefaultOrderSettled<Order>({
      condition: ({ detail }) => detail.id === id,
      timoutMs: ms(10_000),
    });
    expect(settled.getData().detailType).toBe('OrderSettled');

    const trace = await flow(traceId);
    expect(trace).toHaveConsumed(inject('queue'), {
      service: 'billing',
      times: 1,
    });
  } finally {
    await spy.stop();
  }
});
