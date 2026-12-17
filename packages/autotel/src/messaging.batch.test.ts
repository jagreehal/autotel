import { expect, it } from 'vitest';
import { traceConsumer } from './messaging';
import { createTraceCollector } from './testing';

it('records a batch handler as processing its messages', async () => {
  const collector = createTraceCollector();
  const handle = traceConsumer({
    system: 'kafka',
    destination: 'orders',
    batchMode: true,
  })(() => async (_messages: Array<{ value: string }>) => {});
  await handle([{ value: 'a' }, { value: 'b' }]);

  const [span] = collector.getSpans();
  expect(span?.attributes).toMatchObject({
    'messaging.operation.type': 'process',
    'messaging.destination.name': 'orders',
  });
});
