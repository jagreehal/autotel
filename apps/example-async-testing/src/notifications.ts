import type { EventBridgeEvent } from 'aws-lambda';
import { init, trace } from 'autotel';
import { wrapHandler } from 'autotel-aws/lambda';

import { StdoutSpanExporter } from './stdout-exporter';

init({ service: 'notifications', spanExporters: [new StdoutSpanExporter()] });

export const handler = wrapHandler(
  async (event: EventBridgeEvent<'OrderSettled', { id: string }>) => {
    await trace.run('receipt.send', async (span) => {
      span.setAttribute('order.id', event.detail.id);
    });
  },
);
