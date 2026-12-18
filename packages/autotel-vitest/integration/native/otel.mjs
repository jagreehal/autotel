import { init, shutdown } from 'autotel';
import { SimpleSpanProcessor } from 'autotel/processors';
import { otelTestCollector } from 'autotel-vitest/collector';

init({
  service: 'native-vitest',
  spanProcessors: [new SimpleSpanProcessor({ exporter: otelTestCollector })],
});

export default { shutdown };
