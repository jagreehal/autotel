import type { SQSEvent } from 'aws-lambda';
import { init } from 'autotel';
import { wrapHandler } from 'autotel-aws/lambda';

import { settle } from './settle';
import { StdoutSpanExporter } from './stdout-exporter';

init({ service: 'billing', spanExporters: [new StdoutSpanExporter()] });

/** The billing worker as a Lambda, for the AWS run. */
export const handler = wrapHandler(async (event: SQSEvent) => {
  for (const record of event.Records) {
    await settle(record.body, record.attributes.ApproximateReceiveCount);
  }
});
