import {
  init,
  flush,
  type EventAttributes,
  type EventSubscriber,
} from 'autotel';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';

interface RecordedEvent {
  name: string;
  attributes: EventAttributes;
}

/**
 * A real `init()` whose spans and events stay in memory. Call it once per test
 * file: `init()` registers globals.
 */
export function recordTelemetry() {
  const exporter = new InMemorySpanExporter();
  const events: RecordedEvent[] = [];
  const subscriber: EventSubscriber = {
    name: 'recording',
    trackEvent: async (name, attributes = {}) => {
      events.push({ name, attributes });
    },
    trackFunnelStep: async () => {},
    trackOutcome: async () => {},
    trackValue: async () => {},
  };
  init({
    service: 'test',
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
    subscribers: [subscriber],
    metrics: false,
  });
  return {
    async spans() {
      await flush();
      return exporter.getFinishedSpans();
    },
    async events(name: string) {
      await flush();
      return events
        .filter((event) => event.name === name)
        .map(({ attributes }) => attributes);
    },
    reset() {
      exporter.reset();
      events.length = 0;
    },
  };
}
