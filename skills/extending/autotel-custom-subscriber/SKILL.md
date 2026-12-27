---
name: autotel-custom-subscriber
description: >
  Routes autotel product events (track(), Event) to a destination with no built-in
  subscriber by implementing the EventSubscriber interface or extending its base
  class for retry and graceful shutdown, plus defineEnricher for computed fields.
  Use this skill when sending events to a warehouse, internal queue, or custom HTTP
  sink. Do not use for the shipped PostHog, Mixpanel, Amplitude, Segment, Slack, or
  webhook sinks — use skill autotel-subscribers — or for exporting spans, which
  skill autotel-custom-exporter covers.
---

# autotel-custom-subscriber

`autotel-subscribers` ships PostHog, Mixpanel, Amplitude, Segment, Slack, and webhook sinks. When your destination isn't one of those, write your own subscriber. Autotel fans every `track()` / `Event` call out to each registered subscriber, so your code stays the same and the new sink just receives the events.

## When to use

- Send events to a warehouse, queue, or internal API with no packaged subscriber.
- Add a side-channel (audit log, real-time dashboard) that consumes the same events.
- Attach computed fields to every event before it leaves the process.

## Option A: implement the interface (zero dependencies)

`EventSubscriber` from `autotel/event-subscriber` is types only. Implement the four track methods and register the instance.

```ts
import type {
  EventSubscriber,
  EventAttributes,
  EventTrackingOptions,
  FunnelStatus,
  OutcomeStatus,
} from 'autotel/event-subscriber';

export class WarehouseSubscriber implements EventSubscriber {
  readonly name = 'WarehouseSubscriber';

  async trackEvent(
    name: string,
    attributes?: EventAttributes,
    options?: EventTrackingOptions,
  ) {
    await this.write({
      type: 'event',
      name,
      attributes,
      autotel: options?.autotel,
    });
  }
  async trackFunnelStep(
    funnel: string,
    step: FunnelStatus,
    attributes?: EventAttributes,
    options?: EventTrackingOptions,
  ) {
    await this.write({
      type: 'funnel',
      funnel,
      step,
      attributes,
      autotel: options?.autotel,
    });
  }
  async trackOutcome(
    operation: string,
    outcome: OutcomeStatus,
    attributes?: EventAttributes,
    options?: EventTrackingOptions,
  ) {
    await this.write({
      type: 'outcome',
      operation,
      outcome,
      attributes,
      autotel: options?.autotel,
    });
  }
  async trackValue(
    name: string,
    value: number,
    attributes?: EventAttributes,
    options?: EventTrackingOptions,
  ) {
    await this.write({
      type: 'value',
      name,
      value,
      attributes,
      autotel: options?.autotel,
    });
  }

  private async write(payload: unknown) {
    // your sink: warehouse insert, queue publish, fetch()
  }
}
```

```ts
import { init } from 'autotel';

init({
  service: 'my-app',
  subscribers: [new WarehouseSubscriber()],
});
```

`options.autotel` carries the trace context (trace id, span id) so events correlate with spans. Include it in your payload.

## Option B: extend the base class (retry + graceful shutdown)

`autotel-subscribers` exports an abstract `EventSubscriber` base that tracks pending requests, retries, and drains on shutdown. Subclass it and implement one method.

```ts
import { EventSubscriber, type EventPayload } from 'autotel-subscribers';

export class WarehouseSubscriber extends EventSubscriber {
  readonly name = 'WarehouseSubscriber';

  constructor(private readonly url: string) {
    super();
  }

  protected async sendToDestination(payload: EventPayload): Promise<void> {
    await fetch(this.url, { method: 'POST', body: JSON.stringify(payload) });
  }
}
```

The base normalizes every track call into one `EventPayload`, so you write one `sendToDestination` instead of four track methods.

When you build the sink yourself with `createDrainPipeline` from `autotel/drain-pipeline`, classify failures so permanent ones are not retried:

```ts
retry: {
  maxAttempts: 3,
  backoff: 'exponential',
  shouldRetry: (error) => !isClientError(error), // 4xx will fail again
}
```

`shouldRetry(error, attempt, batch)` defaults to retrying everything except a `DrainDeliveryError` (from `autotel/drain-pipeline`) with `retryable: false`. A drain from `defineHttpDrain` throws those by itself for statuses that would fail again, and honours `Retry-After`. Returning `false` drops the batch after the current attempt. A classifier that throws stops the retries and surfaces its own error.

`onDropped(events, error, reason)` receives what was given up, with the reason `buffer-full`, `rejected`, `retries-exhausted`, `rate-limited` or `shutdown`, and `stats()` counts delivered, skipped and dropped events. A `Retry-After` longer than `maxDelayMs` pauses the pipeline with its events buffered. Await `flush()` per request and `shutdown()` before exit.

## Enrich every event

`defineEnricher` merges computed fields into a chosen top-level field of each event, before subscribers see it.

```ts
import { defineEnricher } from 'autotel';

const withPlan = defineEnricher({
  name: 'plan-enricher',
  field: 'user',
  compute: (ctx) => ({ plan: lookupPlan(ctx.event.user?.id) }),
});
```

`compute` returning `undefined` skips enrichment. A throw is caught and logged, so a broken enricher never drops the event.

## Common mistakes

### HIGH: Throwing from `sendToDestination` / a track method

A throw can break the emit path for other subscribers. Catch and log inside your sink; the base class already does this if you extend it.

### MEDIUM: Dropping `options.autotel`

Without it, your events lose the trace/span ids and can't be correlated with spans in your backend. Forward it in the payload.

## Related

- `autotel-subscribers` — the built-in sinks; check there before writing your own.
- `autotel-custom-exporter` — the equivalent extension point for spans rather than events.
