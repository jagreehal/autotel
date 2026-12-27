import type {
  Counter,
  Histogram,
  Meter,
  ObservableResult,
} from '@opentelemetry/api';

/** What the delivery queue reports of itself, with low-cardinality labels only. */
export interface EventQueueMetrics {
  /** Successfully delivered events. */
  delivered: Counter;
  /** Event deliveries that failed after all retries. */
  failed: Counter;
  /** Dropped events, with an `EventDropReason`. */
  dropped: Counter;
  /** Time from enqueue to delivery in ms. */
  latency: Histogram;
  /** Stops observing the queue. */
  stopObserving: () => void;
}

/** The state of the queue that the gauges read. */
export interface ObservedQueue {
  size: () => number;
  /** When the oldest event in the queue was tracked, if there is one. */
  oldestTimestamp: () => number | undefined;
  subscriberHealth: () => Iterable<[subscriber: string, isHealthy: boolean]>;
}

export function createEventQueueMetrics(
  meter: Meter,
  queue: ObservedQueue,
): EventQueueMetrics {
  const observed: Array<() => void> = [];
  const observe = (
    name: string,
    options: { description: string; unit: string },
    callback: (result: ObservableResult) => void,
  ) => {
    const gauge = meter.createObservableGauge(name, options);
    gauge.addCallback(callback);
    observed.push(() => gauge.removeCallback(callback));
  };

  observe(
    'autotel.event_delivery.queue.size',
    {
      description: 'Current number of events in the delivery queue',
      unit: 'count',
    },
    (result) => result.observe(queue.size()),
  );
  observe(
    'autotel.event_delivery.queue.oldest_age_ms',
    {
      description: 'Age of the oldest event in the queue in milliseconds',
      unit: 'ms',
    },
    (result) => {
      const oldest = queue.oldestTimestamp();
      result.observe(oldest === undefined ? 0 : Date.now() - oldest);
    },
  );
  observe(
    'autotel.event_delivery.subscriber.health',
    {
      description: 'Subscriber health status (1=healthy, 0=unhealthy)',
      unit: '1',
    },
    (result) => {
      for (const [subscriber, isHealthy] of queue.subscriberHealth())
        result.observe(isHealthy ? 1 : 0, { subscriber });
    },
  );

  return {
    delivered: meter.createCounter('autotel.event_delivery.queue.delivered', {
      description: 'Number of events successfully delivered to subscribers',
      unit: 'count',
    }),
    failed: meter.createCounter('autotel.event_delivery.queue.failed', {
      description:
        'Number of events that failed delivery after all retry attempts',
      unit: 'count',
    }),
    dropped: meter.createCounter('autotel.event_delivery.queue.dropped', {
      description: 'Number of events dropped from the queue',
      unit: 'count',
    }),
    latency: meter.createHistogram('autotel.event_delivery.queue.latency_ms', {
      description: 'Event delivery latency from enqueue to successful send',
      unit: 'ms',
    }),
    stopObserving: () => {
      for (const stop of observed.splice(0)) {
        try {
          stop();
        } catch {
          // A meter that is gone observes nothing either.
        }
      }
    },
  };
}
