import { init } from 'autotel';
import { SimpleSpanProcessor } from 'autotel/processors';
import { otelTestCollector } from 'autotel-vitest';
import 'autotel-vitest/matchers';

init({
  service: 'order-flow-tests',
  spanProcessors: [new SimpleSpanProcessor({ exporter: otelTestCollector })],
});
