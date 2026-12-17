import { inject } from 'vitest';
import { getTraceContext } from 'autotel';
import { injectTraceContext } from 'autotel/http';
import {
  waitForDistributedTrace,
  type WaitForDistributedTraceOptions,
} from 'autotel-devtools/testing';
import { expect } from 'autotel-vitest';

import type { Fault } from '../src/order';

/** Milliseconds on the emulator, longer on a target that is slower. */
export const ms = (value: number) => value * inject('slack');

/** Place an order under this test's trace, and return the trace id. */
export async function placeOrder(
  fault?: Fault,
  id: string = crypto.randomUUID(),
): Promise<string> {
  const res = await fetch(`${inject('apiUrl')}/orders`, {
    method: 'POST',
    headers: injectTraceContext({ 'content-type': 'application/json' }),
    body: JSON.stringify({ id, fault }),
  });
  expect(res.status).toBe(202);
  return getTraceContext()?.traceId ?? '';
}

export const flow = (
  traceId: string,
  options?: WaitForDistributedTraceOptions,
) =>
  waitForDistributedTrace(traceId, {
    endpoint: inject('receiverUrl'),
    until: 'receipt.send',
    timeoutMs: ms(20_000),
    settleMs: inject('settleMs'),
    ...options,
  });
