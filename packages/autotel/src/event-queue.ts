/**
 * Events event queue with batching, backpressure, retry logic, rate limiting, and OTel metrics
 *
 * Exposes delivery pipeline metrics for observability:
 * - autotel.event_delivery.queue.size - Current queue size
 * - autotel.event_delivery.queue.oldest_age_ms - Age of oldest event in queue
 * - autotel.event_delivery.queue.delivered - Successfully delivered events
 * - autotel.event_delivery.queue.failed - Failed event deliveries
 * - autotel.event_delivery.queue.dropped - Dropped events with reason
 * - autotel.event_delivery.queue.latency_ms - Delivery latency histogram
 * - autotel.event_delivery.subscriber.health - Subscriber health (1=healthy, 0=unhealthy)
 */

import type { Attributes } from '@opentelemetry/api';
import type {
  EventSubscriber,
  EventAttributes,
  AutotelEventContext,
  EventSchemaMetadata,
} from './event-subscriber';
import { context, createContextKey } from '@opentelemetry/api';
import { getLogger } from './init';
import { getConfig as getRuntimeConfig } from './config';
import { TokenBucketRateLimiter, type RateLimiterConfig } from './rate-limiter';
import { getOrCreateCorrelationId } from './correlation-id';
import { isWithinFlush } from './tracer-provider';
import {
  createEventQueueMetrics,
  type EventQueueMetrics,
} from './event-queue-metrics';

export interface EventData {
  name: string;
  attributes?: EventAttributes;
  timestamp: number;
  /** Internal: correlation ID for debug breadcrumbs */
  _correlationId?: string;
  /** Internal: trace ID for debug breadcrumbs */
  _traceId?: string;
  /** Autotel context for trace correlation (passed to subscribers) */
  autotel?: AutotelEventContext;
  /** Optional schema metadata for contract-aware subscribers. */
  schema?: EventSchemaMetadata;
}

/**
 * Drop reasons for event delivery queue metrics
 * LOW CARDINALITY: Only these 4 values allowed in metric labels
 */
export type EventDropReason =
  'rate_limit' | 'circuit_open' | 'payload_invalid' | 'shutdown';

export interface QueueConfig {
  maxSize: number; // Max events in queue (default: 50,000)
  batchSize: number; // Events per batch (default: 100)
  flushInterval: number; // Flush interval in ms (default: 10,000)
  maxRetries: number; // Max retry attempts (default: 3)
  rateLimit?: RateLimiterConfig; // Optional rate limiting (default: 100 events/sec)
}

const DEFAULT_CONFIG: QueueConfig = {
  maxSize: 50_000,
  batchSize: 100,
  flushInterval: 10_000,
  maxRetries: 3,
  rateLimit: {
    maxEventsPerSecond: 100,
    burstCapacity: 200,
  },
};

/**
 * Get subscriber name for metrics (stable, low-cardinality)
 *
 * Priority:
 * 1. Explicit config: subscriber.name
 * 2. Class static property (if available)
 * 3. Fallback: lowercase class name without "Subscriber" suffix
 */
function getSubscriberName(subscriber: EventSubscriber): string {
  // Use explicit name if provided
  if (subscriber.name) {
    return subscriber.name.toLowerCase();
  }

  // Fallback: derive from class name
  const className = subscriber.constructor?.name || 'unknown';
  return className.replace(/Subscriber$/i, '').toLowerCase();
}

/**
 * Subscribers whose `shutdown()` has run. Terminal for the client they wrap, so
 * a queue rebuilt from the same config must not reuse them.
 */
const shutDownSubscribers = new WeakSet<EventSubscriber>();

/**
 * How long shutdown() waits for a delivery someone else started, within the 2 s
 * its caller (`flush()` in shutdown.ts) allows for everything.
 */
const SHUTDOWN_DELIVERY_MS = 1500;
/**
 * How many batches may be on their way before the timer starts no more: one to a
 * subscriber that never answers is held for good, and the queue has a limit.
 */
const MAX_SENDING = 100;
/** How long a subscriber may take for one event before it counts as hung. */
const HUNG_MS = 1000;
/**
 * How long a flush() still waits for what others started before it, once its own
 * events have arrived.
 */
const FLUSH_PATIENCE_MS = 1000;

interface Delivery {
  isOver?: true;
}

/** Holds the delivery the code runs in. */
const DELIVERING = createContextKey('autotel.delivering');

function isWithinDelivery(): boolean {
  // SAFETY: only `send` writes the key. What outlives a delivery, such as a
  // timer it started, still has its context: hence `isOver`.
  const delivery = context.active().getValue(DELIVERING) as
    Delivery | undefined;
  return delivery !== undefined && !delivery.isOver;
}

/** Resolves once `work` has settled, or after `ms`: whether it has. */
async function settledWithin(
  work: Promise<unknown>,
  ms: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const isSettled = await Promise.race([
    Promise.allSettled([work]).then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(resolve, ms, false);
    }),
  ]);
  clearTimeout(timer);
  return isSettled;
}

/** What all pauses may take together once shutdown() began. */
const SHUTDOWN_PAUSE_MS = 1000;

/**
 * Events queue with batching and backpressure
 *
 * Features:
 * - Batches events for efficient sending
 * - Bounded queue with drop-oldest policy (prod) or blocking (dev)
 * - Exponential backoff retry
 * - Rate limiting to prevent overwhelming subscribers
 * - Graceful flush on shutdown
 */
export class EventQueue {
  private queue: EventData[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private readonly config: QueueConfig;
  private readonly subscribers: EventSubscriber[];
  private readonly rateLimiter: TokenBucketRateLimiter | null;
  private flushPromise: Promise<boolean> | null = null;
  /** Tells when the latest flush or shutdown has sent all it had, or a subscriber hung. */
  private flushing: Promise<boolean> | null = null;
  /** Called each time a delivery settles. */
  private readonly onSettled = new Set<() => void>();
  /** Batches taken off the queue and not yet delivered or given up on. */
  private readonly sending = new Set<Promise<void>>();
  /** Ends each pause, before a retry or for the rate limit, early. */
  private readonly pauses = new Set<() => void>();
  private shutDownAt?: number;
  /** How many events have come in so far. */
  tracked = 0;
  private isShuttingDown = false;

  private readonly metrics: EventQueueMetrics;

  // Subscriber health tracking (for observable gauges)
  private subscriberHealthy: Map<string, boolean> = new Map();

  constructor(subscribers: EventSubscriber[], config?: Partial<QueueConfig>) {
    // `shutdown()` is terminal for a subscriber (PostHog, Mixpanel and Loki
    // close their client), but the queue is not: shutdown() calls
    // resetEventQueue() and the next track() rebuilds a queue from the same
    // config objects. Keeping a spent subscriber means accepting events and
    // dropping them with no error at all, so drop it here and say why.
    const live = subscribers.filter((s) => !shutDownSubscribers.has(s));
    if (live.length < subscribers.length) {
      getLogger().warn(
        {
          subscribers: subscribers
            .filter((s) => shutDownSubscribers.has(s))
            .map((s) => getSubscriberName(s)),
        },
        '[autotel] Subscriber already shut down, events will not be delivered; pass new subscriber instances to init()',
      );
    }
    this.subscribers = live;
    this.config = { ...DEFAULT_CONFIG, ...config };

    // Initialize rate limiter if configured
    this.rateLimiter = this.config.rateLimit
      ? new TokenBucketRateLimiter(this.config.rateLimit)
      : null;

    // Initialize subscriber health tracking
    for (const subscriber of this.subscribers) {
      const name = getSubscriberName(subscriber);
      this.subscriberHealthy.set(name, true);
    }

    this.metrics = createEventQueueMetrics(getRuntimeConfig().meter, {
      size: () => this.queue.length,
      oldestTimestamp: () => this.queue[0]?.timestamp,
      subscriberHealth: () => this.subscriberHealthy,
    });
  }

  /**
   * Record a dropped event with reason and emit debug breadcrumb
   */
  private recordDropped(
    reason: EventDropReason,
    event?: EventData,
    subscriberName?: string,
  ): void {
    // Increment metric
    const attrs: Attributes = { reason };
    if (subscriberName) {
      attrs.subscriber = subscriberName;
    }
    this.metrics.dropped.add(1, attrs);

    // Debug breadcrumb log (rate-limited via existing logger)
    const logLevel = reason === 'payload_invalid' ? 'error' : 'warn';
    const logger = getLogger();

    if (logLevel === 'error') {
      logger.error(
        {
          eventName: event?.name,
          subscriber: subscriberName,
          reason,
          correlationId: event?._correlationId,
          traceId: event?._traceId,
        },
        `[autotel] Event dropped: ${reason}`,
      );
    } else {
      logger.warn(
        {
          eventName: event?.name,
          subscriber: subscriberName,
          reason,
          correlationId: event?._correlationId,
          traceId: event?._traceId,
        },
        `[autotel] Event dropped: ${reason}`,
      );
    }
  }

  /**
   * Record permanent delivery failure (after all retries exhausted)
   * Increments failed counter and logs error
   */
  private recordFailed(
    event: EventData,
    subscriberName: string,
    error?: Error,
  ): void {
    this.metrics.failed.add(1, { subscriber: subscriberName });

    // Mark subscriber as unhealthy
    this.subscriberHealthy.set(subscriberName, false);

    // Debug breadcrumb log
    getLogger().error(
      {
        eventName: event.name,
        subscriber: subscriberName,
        correlationId: event._correlationId,
        traceId: event._traceId,
        err: error,
      },
      `[autotel] Event delivery failed after all retries`,
    );
  }

  /**
   * Mark subscriber as unhealthy on transient failure (without incrementing failed counter)
   * Used during retry attempts - only recordFailed should increment the counter
   */
  private markSubscriberUnhealthy(subscriberName: string): void {
    this.subscriberHealthy.set(subscriberName, false);
  }

  /**
   * Record successful delivery
   */
  private recordDelivered(
    event: EventData,
    subscriberName: string,
    startTime: number,
  ): void {
    const latencyMs = Date.now() - startTime;

    this.metrics.delivered.add(1, { subscriber: subscriberName });
    this.metrics.latency.record(latencyMs, { subscriber: subscriberName });

    // Mark subscriber as healthy
    this.subscriberHealthy.set(subscriberName, true);
  }

  /**
   * Enqueue an event for sending
   *
   * Backpressure policy:
   * - Drops oldest event and logs warning if queue is full (same behavior in all environments)
   */
  enqueue(event: EventData): void {
    // Reject events during shutdown
    if (this.isShuttingDown) {
      this.recordDropped('shutdown', event);
      return;
    }

    // Check queue size
    if (this.queue.length >= this.config.maxSize) {
      // Drop oldest event and log warning (same behavior in all environments)
      const droppedEvent = this.queue.shift();
      this.recordDropped('rate_limit', droppedEvent);
      getLogger().warn(
        {
          droppedEvent: droppedEvent?.name,
        },
        `[autotel] Events queue full (${this.config.maxSize} events). ` +
          'Dropping oldest event. Events are being produced faster than they can be sent. ' +
          'Check your subscribers or reduce tracking frequency.',
      );
    }

    // Enrich event with correlation context for debug breadcrumbs
    const enrichedEvent: EventData = {
      ...event,
      _correlationId: event._correlationId || getOrCreateCorrelationId(),
    };

    this.queue.push(enrichedEvent);
    this.tracked += 1;
    this.scheduleBatchFlush();
  }

  /**
   * Schedule a batch flush if not already scheduled
   */
  private scheduleBatchFlush(): void {
    if (this.flushTimer || this.flushPromise) return;
    if (this.sending.size >= MAX_SENDING) return;

    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushBatch();
    }, this.config.flushInterval);
  }

  /**
   * Flush a batch of events
   * Uses promise-based concurrency control to prevent race conditions
   */
  private async flushBatch(): Promise<void> {
    // What a flush() is sending was tracked first.
    await this.flushing;
    if (this.queue.length === 0) return;

    // If already flushing, wait for existing flush
    if (this.flushPromise) {
      await this.flushPromise;
      return;
    }

    const batch = this.takeAllowed(this.config.batchSize);
    this.flushPromise = this.startBatch(batch, null).hasHung;

    try {
      await this.flushPromise;
    } finally {
      this.flushPromise = null;

      // Schedule next flush if more events
      if (this.queue.length > 0) {
        this.scheduleBatchFlush();
      }
    }
  }

  /** Take up to `max` events, as many as the rate limit allows now. */
  private takeAllowed(max: number): EventData[] {
    const size = Math.min(
      max,
      this.queue.length,
      this.rateLimiter?.getAvailableTokens() ?? max,
    );
    // Paid for at once: concurrent callers must not count the same tokens.
    if (size > 0) this.rateLimiter?.tryConsume(size);
    return this.queue.splice(0, size);
  }

  /** Send a batch, and tell once it has settled or a subscriber hung on it. */
  private startBatch(
    events: EventData[],
    limiter: TokenBucketRateLimiter | null,
  ) {
    let tell = (_hasHung: boolean) => {};
    const hasHung = new Promise<boolean>((resolve) => {
      tell = resolve;
    });
    const sent = this.send(events, limiter, () => tell(true));
    void Promise.allSettled([sent]).then(() => tell(false));
    return { sent, hasHung };
  }

  /** How much of `allowance`, counted from shutdown(), is left. */
  private shutdownTimeLeft(allowance: number): number {
    if (this.shutDownAt === undefined) return Infinity;
    return Math.max(0, this.shutDownAt + allowance - performance.now());
  }

  private async pause(delay: number): Promise<void> {
    const ms = Math.min(delay, this.shutdownTimeLeft(SHUTDOWN_PAUSE_MS));
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.pauses.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.pauses.add(done);
    });
  }

  /** Once shutdown() has used its pauses up: over the limit rather than lost. */
  private async waitForToken(limiter: TokenBucketRateLimiter): Promise<void> {
    while (
      !limiter.tryConsume() &&
      this.shutdownTimeLeft(SHUTDOWN_PAUSE_MS) > 0
    )
      await this.pause(limiter.msUntilToken());
  }

  /** Every send starts here, so that shutdown() can wait for it. */
  private async send(
    events: EventData[],
    limiter: TokenBucketRateLimiter | null,
    onHung?: () => void,
  ): Promise<void> {
    const delivery: Delivery = {};
    const sent = context.with(
      context.active().setValue(DELIVERING, delivery),
      () => this.sendWithRetry(events, this.config.maxRetries, limiter, onHung),
    );
    this.sending.add(sent);
    try {
      await sent;
    } finally {
      delivery.isOver = true;
      const isFull = this.sending.size >= MAX_SENDING;
      this.sending.delete(sent);
      for (const check of this.onSettled) check();
      if (isFull && this.queue.length > 0) this.scheduleBatchFlush();
    }
  }

  /**
   * Send events with exponential backoff retry
   * Tracks per-event, per-subscriber failures so failed counter reflects actual failed deliveries.
   * On retry, only failed (event, subscriber) pairs are re-sent to avoid double-counting delivered.
   */
  private async sendWithRetry(
    events: EventData[],
    retriesLeft: number,
    limiter: TokenBucketRateLimiter | null,
    onHung?: () => void,
    subscribersByEventIndex?: Map<number, Set<string>>,
  ): Promise<void> {
    const failedDeliveries = await this.sendToSubscribers(
      events,
      subscribersByEventIndex,
      limiter,
      onHung,
    );

    if (failedDeliveries.length > 0) {
      if (retriesLeft > 0) {
        // Retry only events that had at least one failure, and only to subscribers that failed (avoid re-sending to healthy subscribers and double-counting delivered)
        const failedEventIndices = new Set(
          failedDeliveries.map((f) => f.eventIndex),
        );
        const failedEventIndicesOrdered = [...failedEventIndices].toSorted(
          (a, b) => a - b,
        );
        const eventsToRetry = failedEventIndicesOrdered.flatMap(
          (i) => events[i] ?? [],
        );
        const failedSubscribersByRetryIndex = new Map<number, Set<string>>();
        for (const [j, origIndex] of failedEventIndicesOrdered.entries()) {
          const set = new Set<string>();
          for (const { eventIndex, subscriberName } of failedDeliveries) {
            if (eventIndex === origIndex) set.add(subscriberName);
          }
          failedSubscribersByRetryIndex.set(j, set);
        }
        const delay = Math.pow(2, this.config.maxRetries - retriesLeft) * 1000;
        // Down for more than a moment is the same to what comes after it.
        if (retriesLeft < this.config.maxRetries) onHung?.();
        await this.pause(delay);
        return this.sendWithRetry(
          eventsToRetry,
          retriesLeft - 1,
          limiter,
          onHung,
          failedSubscribersByRetryIndex,
        );
      } else {
        // Give up after max retries - record one failure per (event, subscriber) pair
        for (const { eventIndex, subscriberName, error } of failedDeliveries) {
          const event = events[eventIndex];
          if (event) this.recordFailed(event, subscriberName, error);
        }

        const failedSubscriberNames = [
          ...new Set(failedDeliveries.map((f) => f.subscriberName)),
        ];
        getLogger().error(
          {
            failedSubscribers: failedSubscriberNames,
            retriesAttempted: this.config.maxRetries,
          },
          '[autotel] Failed to send events after retries',
        );
      }
    }
  }

  /**
   * Send events to configured subscribers with rate limiting and metrics.
   * When subscribersByEventIndex is provided (retry path), only those subscribers are tried per event.
   * Returns per-event, per-subscriber failures (empty if all succeeded).
   */
  private async sendToSubscribers(
    events: EventData[],
    subscribersByEventIndex: Map<number, Set<string>> | undefined,
    limiter: TokenBucketRateLimiter | null,
    onHung?: () => void,
  ): Promise<
    Array<{ eventIndex: number; subscriberName: string; error?: Error }>
  > {
    const failedDeliveries: Array<{
      eventIndex: number;
      subscriberName: string;
      error?: Error;
    }> = [];

    const sendOne = async (event: EventData, eventIndex: number) => {
      // On retry, only try subscribers that failed for this event (never re-send to healthy subscribers)
      const subscriberNames = subscribersByEventIndex?.get(eventIndex);
      const failures = await this.sendEventToSubscribers(
        event,
        subscriberNames ?? undefined,
      );
      for (const failure of failures) {
        failedDeliveries.push({
          eventIndex,
          subscriberName: failure.subscriberName,
          error: failure.error,
        });
      }
    };

    // One after another, until a subscriber hangs on one: the rest then go out
    // at once, for there may be no later flush.
    const deliveries: Array<Promise<void>> = [];
    let hasHung = false;
    for (const [i, event] of events.entries()) {
      if (limiter) await this.waitForToken(limiter);
      if (!event) continue;
      const delivery = sendOne(event, i);
      deliveries.push(delivery);
      hasHung ||= !(await settledWithin(delivery, HUNG_MS));
      if (hasHung) onHung?.();
    }
    await Promise.all(deliveries);

    return failedDeliveries;
  }

  /**
   * Send a single event to subscribers.
   * - When subscriberNames is undefined (initial attempt): send to all subscribers.
   * - When subscriberNames is provided (retry): send only to those subscribers (never re-send to healthy ones).
   * Returns list of subscribers that failed (empty if all succeeded).
   */
  private async sendEventToSubscribers(
    event: EventData,
    subscriberNames?: Set<string>,
  ): Promise<Array<{ subscriberName: string; error?: Error }>> {
    const startTime = event.timestamp;
    const failures: Array<{ subscriberName: string; error?: Error }> = [];

    const subscribersToTry =
      subscriberNames === undefined
        ? this.subscribers
        : this.subscribers.filter((s) =>
            subscriberNames.has(getSubscriberName(s)),
          );

    const results = await Promise.allSettled(
      subscribersToTry.map(async (subscriber) => {
        const subscriberName = getSubscriberName(subscriber);

        try {
          await subscriber.trackEvent(event.name, event.attributes, {
            autotel: event.autotel,
            schema: event.schema,
          });
          this.recordDelivered(event, subscriberName, startTime);
          return { subscriberName, success: true };
        } catch (error) {
          this.markSubscriberUnhealthy(subscriberName);
          return {
            subscriberName,
            success: false,
            error: error instanceof Error ? error : undefined,
          };
        }
      }),
    );

    for (const result of results) {
      if (result.status === 'fulfilled' && !result.value.success) {
        failures.push({
          subscriberName: result.value.subscriberName,
          error: result.value.error,
        });
      }
    }

    return failures;
  }

  /**
   * Flush all remaining events. Queue remains usable after flush (e.g. for
   * auto-flush at root span end). Use shutdown() when tearing down the queue.
   */
  async flush(): Promise<void> {
    await this.flushTracked();
  }

  /** `flush()`, and what `tracked` was when the last of them was sent. */
  async flushTracked(): Promise<number> {
    // A subscriber that asks for one would wait for its own delivery.
    // So would, in a circle, a span processor and a subscriber that both do.
    if (isWithinDelivery() || isWithinFlush()) return this.tracked;
    const { earlier, upTo } = await this.inTurn(async (onHung) => {
      const earlier = [...this.sending];
      const { batches, upTo } = await this.drain(onHung);
      await Promise.all(batches);
      return { earlier, upTo };
    });
    // Overtaken or not, what was tracked before this call should arrive, but a
    // subscriber that hung once must not hold every later operation.
    await this.settledWithin(earlier, FLUSH_PATIENCE_MS);
    return upTo;
  }

  /** Run `work` once the one before it has sent all it had, or hung. */
  private async inTurn<T>(
    work: (onHung: () => void) => Promise<T>,
  ): Promise<T> {
    const before = this.flushing;
    let tell = (_hasHung: boolean) => {};
    const hasHung = new Promise<boolean>((resolve) => {
      tell = resolve;
    });
    this.flushing = hasHung;
    try {
      // Order matters less than not standing behind a hung subscriber.
      await before;
      return await work(() => tell(true));
    } finally {
      tell(false);
      if (this.flushing === hasHung) this.flushing = null;
    }
  }

  /**
   * Resolves once these have settled, or after `ms`. It leaves nothing behind on
   * one that never does, which every later flush() would add to.
   */
  private async settledWithin(
    deliveries: Array<Promise<void>>,
    ms: number,
  ): Promise<void> {
    const isUnderWay = () =>
      deliveries.some((delivery) => this.sending.has(delivery));
    if (!isUnderWay()) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.onSettled.delete(check);
        resolve();
      };
      const check = () => {
        if (!isUnderWay()) done();
      };
      const timer = setTimeout(done, ms);
      this.onSettled.add(check);
    });
  }

  /** Send all that is queued, batch by batch. One that hangs may be left over. */
  private async drain(onHung?: () => void) {
    // Cancel any pending timer
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    // The timer's batch goes first, unless its subscriber hangs.
    await this.flushPromise;

    // One after another as well, however long the rate limit makes one take.
    const batches: Array<Promise<void>> = [];
    let isStuck = false;
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.config.batchSize);
      const { sent, hasHung } = this.startBatch(batch, this.rateLimiter);
      batches.push(sent);
      isStuck ||= await hasHung;
      if (isStuck) onHung?.();
    }
    return { batches, upTo: this.tracked };
  }

  /**
   * Flush what the rate limit allows now and leave the rest to the timer, so a
   * caller about to answer a request waits for delivery but never for the limit.
   * Sent together, and not behind a background batch: a subscriber that waits
   * for its backend then holds the caller once, not once per queued event.
   */
  async flushWithinRateLimit(): Promise<void> {
    await Promise.all(
      this.takeAllowed(this.queue.length).map((event) =>
        this.send([event], null),
      ),
    );
    if (this.queue.length > 0) {
      this.scheduleBatchFlush();
    } else if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /**
   * Flush remaining events and permanently disable the queue (reject new events).
   * Use for process/SDK shutdown; use flush() for periodic or span-end drain.
   */
  async shutdown(): Promise<void> {
    this.isShuttingDown = true;
    this.shutDownAt = performance.now();
    // From here all pauses share one allowance, which leaves
    // every subscriber time to drain below.
    const wakePauses = setTimeout(() => {
      for (const wake of this.pauses) wake();
    }, SHUTDOWN_PAUSE_MS);
    await this.inTurn((onHung) => this.drain(onHung));

    // What others took off the queue and are still delivering. Bounded: one
    // that never answers must not keep the rest from draining.
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.allSettled(this.sending),
      new Promise((resolve) => {
        timer = setTimeout(
          resolve,
          this.shutdownTimeLeft(SHUTDOWN_DELIVERY_MS),
        );
      }),
    ]);
    clearTimeout(timer);
    clearTimeout(wakePauses);

    // Draining our queue into a subscriber is not delivery. Subscribers batch
    // too, so one that holds a buffer (Loki, PostHog, Mixpanel) loses whatever
    // is in it when a short-lived process exits: a Lambda, a CLI, a cron job.
    // `shutdown()` is the documented place for them to drain, so call it.
    const drains = await Promise.allSettled(
      this.subscribers.map(async (subscriber) => {
        if (!subscriber.shutdown) return;
        // Marked before awaiting, not after: a shutdown that throws may have
        // closed the client anyway, and a subscriber with no `shutdown()` was
        // never closed at all, so it stays reusable.
        shutDownSubscribers.add(subscriber);
        return subscriber.shutdown();
      }),
    );

    // A subscriber that cannot drain is losing the events it still holds, which
    // is the failure this call exists to prevent. Say so rather than settling
    // quietly, and mark it unhealthy so `getSubscriberHealth()` agrees.
    for (const [index, drain] of drains.entries()) {
      if (drain.status !== 'rejected') continue;

      const subscriberName = getSubscriberName(this.subscribers[index]!);
      this.subscriberHealthy.set(subscriberName, false);
      getLogger().error(
        { subscriber: subscriberName, err: drain.reason },
        '[autotel] Subscriber shutdown failed, buffered events may be lost',
      );
    }
  }

  /**
   * Cleanup observable metric callbacks to prevent memory leaks
   * Call this when destroying the EventQueue instance
   */
  cleanup(): void {
    this.metrics.stopObserving();
  }

  /** Whether no event is queued or on its way. */
  isIdle(): boolean {
    return this.queue.length === 0 && this.sending.size === 0;
  }

  /**
   * Get queue size (for testing/debugging)
   */
  size(): number {
    return this.queue.length;
  }

  /**
   * Get subscriber health status (for testing/debugging)
   */
  getSubscriberHealth(): Map<string, boolean> {
    return new Map(this.subscriberHealthy);
  }

  /**
   * Check if a specific subscriber is healthy
   */
  isSubscriberHealthy(subscriberName: string): boolean {
    return this.subscriberHealthy.get(subscriberName.toLowerCase()) ?? true;
  }

  /**
   * Manually mark a subscriber as healthy or unhealthy
   * (used for circuit breaker integration)
   */
  setSubscriberHealth(subscriberName: string, healthy: boolean): void {
    this.subscriberHealthy.set(subscriberName.toLowerCase(), healthy);
  }
}
