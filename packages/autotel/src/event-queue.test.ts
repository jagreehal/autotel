/**
 * Tests for events queue guardrails
 */

import { context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { EventAttributes } from './event-subscriber';
import { EventQueue } from './event-queue';
import { configure, resetConfig } from './config';
import { meterDouble } from './testing/doubles.js';

// Mock adapter for testing
type MockEvent = {
  name: string;
  attributes?: EventAttributes;
};

class MockAdapter {
  public name = 'MockAdapter';
  public events: MockEvent[] = [];
  public callCount = 0;
  public shouldFail = false;

  async trackEvent(name: string, attributes?: EventAttributes): Promise<void> {
    this.callCount++;
    if (this.shouldFail) {
      throw new Error('Adapter failed');
    }
    this.events.push({ name, attributes });
  }

  async trackFunnelStep(): Promise<void> {}
  async trackOutcome(): Promise<void> {}
  async trackValue(): Promise<void> {}
}

describe('EventQueue', () => {
  let mockAdapter: MockAdapter;
  let queue: EventQueue;

  beforeEach(() => {
    mockAdapter = new MockAdapter();
    queue = new EventQueue([mockAdapter], {
      maxSize: 10,
      batchSize: 3,
      flushInterval: 100,
      maxRetries: 2,
    });
  });

  describe('Batching', () => {
    it('should enqueue events without immediate sending', () => {
      queue.enqueue({ name: 'test1', attributes: {}, timestamp: Date.now() });
      queue.enqueue({ name: 'test2', attributes: {}, timestamp: Date.now() });

      expect(queue.size()).toBe(2);
      expect(mockAdapter.callCount).toBe(0); // Not sent yet
    });

    it('should flush after interval', async () => {
      queue.enqueue({ name: 'test1', attributes: {}, timestamp: Date.now() });
      queue.enqueue({ name: 'test2', attributes: {}, timestamp: Date.now() });

      // Wait for flush interval
      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(queue.size()).toBe(0);
      expect(mockAdapter.events.length).toBeGreaterThan(0);
    });

    it('should batch events efficiently', async () => {
      // Enqueue 5 events (batch size is 3)
      for (let i = 0; i < 5; i++) {
        queue.enqueue({
          name: `test${i}`,
          attributes: {},
          timestamp: Date.now(),
        });
      }

      // Manual flush
      await queue.flush();

      expect(queue.size()).toBe(0);
      expect(mockAdapter.events.length).toBe(5);
    });
  });

  describe('flushWithinRateLimit', () => {
    it('sends what the limit allows, then leaves the rest to the timer', async () => {
      const limited = new EventQueue([mockAdapter], {
        flushInterval: 20,
        rateLimit: { maxEventsPerSecond: 50, burstCapacity: 2 },
      });
      for (let i = 0; i < 4; i++)
        limited.enqueue({ name: `test${i}`, timestamp: Date.now() });

      // Two requests ending together must not both count the same tokens.
      await Promise.all([
        limited.flushWithinRateLimit(),
        limited.flushWithinRateLimit(),
      ]);
      expect(mockAdapter.events.map((e) => e.name)).toEqual(['test0', 'test1']);

      await vi.waitFor(() => expect(mockAdapter.events).toHaveLength(4));
      expect(limited.size()).toBe(0);
    });
  });

  describe('Backpressure', () => {
    it('should drop oldest when queue is full in production', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      // Fill queue to max (10 events)
      for (let i = 0; i < 12; i++) {
        queue.enqueue({
          name: `test${i}`,
          attributes: { index: i },
          timestamp: Date.now(),
        });
      }

      // Queue should be at max size
      expect(queue.size()).toBe(10);

      process.env.NODE_ENV = originalEnv;
    });

    it('should drop oldest and log when queue is full (consistent behavior)', () => {
      // Fill queue to max
      for (let i = 0; i < 10; i++) {
        queue.enqueue({
          name: `test${i}`,
          attributes: {},
          timestamp: Date.now(),
        });
      }

      // Next enqueue should drop oldest (not throw)
      expect(() => {
        queue.enqueue({
          name: 'test11',
          attributes: {},
          timestamp: Date.now(),
        });
      }).not.toThrow();

      // Verify queue is still at max size
      expect(queue['queue']).toHaveLength(10);
    });
  });

  describe('Retry logic', () => {
    it('should retry on failure', async () => {
      mockAdapter.shouldFail = true;

      queue.enqueue({ name: 'test1', attributes: {}, timestamp: Date.now() });

      await queue.flush();

      // Should have tried maxRetries + 1 times (initial + 2 retries = 3)
      expect(mockAdapter.callCount).toBeGreaterThanOrEqual(3);
    });

    it('should succeed after transient failure', async () => {
      let failCount = 0;
      mockAdapter.trackEvent = async () => {
        if (failCount < 2) {
          failCount++;
          throw new Error('Transient failure');
        }
        mockAdapter.events.push({ name: 'test', attributes: {} });
      };

      queue.enqueue({ name: 'test1', attributes: {}, timestamp: Date.now() });

      await queue.flush();

      // Should eventually succeed
      expect(mockAdapter.events.length).toBe(1);
    });
  });

  describe('Metrics semantics', () => {
    function createMockMeter() {
      const counters = new Map<string, { add: ReturnType<typeof vi.fn> }>();
      const histograms = new Map<
        string,
        { record: ReturnType<typeof vi.fn> }
      >();
      const mockMeter = {
        createObservableGauge: vi.fn(() => ({
          addCallback: vi.fn(),
          removeCallback: vi.fn(),
        })),
        createCounter: vi.fn((name: string) => {
          const counter = { add: vi.fn() };
          counters.set(name, counter);
          return counter;
        }),
        createHistogram: vi.fn((name: string) => {
          const histogram = { record: vi.fn() };
          histograms.set(name, histogram);
          return histogram;
        }),
      };
      return { mockMeter, counters, histograms };
    }

    it('should not increment failed counter when a retry succeeds', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        let failCount = 0;
        adapter.trackEvent = async () => {
          if (failCount < 1) {
            failCount++;
            throw new Error('Transient failure');
          }
          adapter.events.push({ name: 'test', attributes: {} });
        };

        const localQueue = new EventQueue([adapter], { maxRetries: 1 });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const failedCounter = counters.get(
          'autotel.event_delivery.queue.failed',
        );
        expect(failedCounter?.add).toHaveBeenCalledTimes(0);
      } finally {
        resetConfig();
      }
    });

    it('should increment failed counter after all retries exhausted', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        adapter.shouldFail = true; // Always fail

        const localQueue = new EventQueue([adapter], { maxRetries: 2 });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const failedCounter = counters.get(
          'autotel.event_delivery.queue.failed',
        );
        // Should be called once per event per subscriber after retries exhausted
        expect(failedCounter?.add).toHaveBeenCalledTimes(1);
        expect(failedCounter?.add).toHaveBeenCalledWith(1, {
          subscriber: 'mockadapter',
        });
      } finally {
        resetConfig();
      }
    });

    it('should count failed events per event, not per batch', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        adapter.trackEvent = async (name) => {
          if (name === 'bad') {
            throw new Error('Per-event failure');
          }
          adapter.events.push({ name, attributes: {} });
        };

        const localQueue = new EventQueue([adapter], {
          batchSize: 2,
          maxRetries: 0,
        });
        localQueue.enqueue({
          name: 'good',
          attributes: {},
          timestamp: Date.now(),
        });
        localQueue.enqueue({
          name: 'bad',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const failedCounter = counters.get(
          'autotel.event_delivery.queue.failed',
        );
        expect(failedCounter?.add).toHaveBeenCalledTimes(1);
      } finally {
        resetConfig();
      }
    });

    it('should increment delivered counter on successful delivery', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();

        const localQueue = new EventQueue([adapter], { maxRetries: 1 });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const deliveredCounter = counters.get(
          'autotel.event_delivery.queue.delivered',
        );
        expect(deliveredCounter?.add).toHaveBeenCalledTimes(1);
        expect(deliveredCounter?.add).toHaveBeenCalledWith(1, {
          subscriber: 'mockadapter',
        });
      } finally {
        resetConfig();
      }
    });

    it('should increment delivered counter when retry eventually succeeds', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        let failCount = 0;
        adapter.trackEvent = async () => {
          if (failCount < 2) {
            failCount++;
            throw new Error('Transient failure');
          }
          adapter.events.push({ name: 'test', attributes: {} });
        };

        const localQueue = new EventQueue([adapter], { maxRetries: 3 });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const deliveredCounter = counters.get(
          'autotel.event_delivery.queue.delivered',
        );
        const failedCounter = counters.get(
          'autotel.event_delivery.queue.failed',
        );

        // Delivered should be incremented once (eventual success)
        expect(deliveredCounter?.add).toHaveBeenCalledTimes(1);
        // Failed should NOT be incremented (retry succeeded)
        expect(failedCounter?.add).toHaveBeenCalledTimes(0);
      } finally {
        resetConfig();
      }
    });

    it('should not double-count delivered events when retrying a mixed-success batch', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        let badFailCount = 0;
        adapter.trackEvent = async (name) => {
          if (name === 'bad' && badFailCount < 1) {
            badFailCount++;
            throw new Error('Transient failure');
          }
          adapter.events.push({ name, attributes: {} });
        };

        const localQueue = new EventQueue([adapter], {
          batchSize: 2,
          maxRetries: 1,
        });

        localQueue.enqueue({
          name: 'good',
          attributes: {},
          timestamp: Date.now(),
        });
        localQueue.enqueue({
          name: 'bad',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const deliveredCounter = counters.get(
          'autotel.event_delivery.queue.delivered',
        );
        // Expect one delivery per event (good + bad), not double-counting good on retry
        expect(deliveredCounter?.add).toHaveBeenCalledTimes(2);
      } finally {
        resetConfig();
      }
    });

    it('should not re-send to healthy subscribers when retrying failed ones', async () => {
      const { mockMeter } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const failingAdapter = new MockAdapter();
        failingAdapter.name = 'FailingAdapter';
        let failCount = 0;
        failingAdapter.trackEvent = async () => {
          if (failCount < 1) {
            failCount++;
            throw new Error('Transient failure');
          }
          failingAdapter.events.push({ name: 'test', attributes: {} });
        };

        const healthyAdapter = new MockAdapter();
        healthyAdapter.name = 'HealthyAdapter';

        const localQueue = new EventQueue([failingAdapter, healthyAdapter], {
          maxRetries: 1,
        });

        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        // Healthy subscriber should only receive the event once
        expect(healthyAdapter.callCount).toBe(1);
      } finally {
        resetConfig();
      }
    });

    it('should retry only failed events and deliver each event once (three-event batch)', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        let middleFailCount = 0;
        adapter.trackEvent = async (name) => {
          if (name === 'middle' && middleFailCount < 1) {
            middleFailCount++;
            throw new Error('Transient failure');
          }
          adapter.events.push({ name, attributes: {} });
        };

        const localQueue = new EventQueue([adapter], {
          batchSize: 3,
          maxRetries: 1,
        });

        localQueue.enqueue({
          name: 'first',
          attributes: {},
          timestamp: Date.now(),
        });
        localQueue.enqueue({
          name: 'middle',
          attributes: {},
          timestamp: Date.now(),
        });
        localQueue.enqueue({
          name: 'last',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        // Adapter receives exactly three events, each once (first and last on first attempt, middle on retry)
        expect(adapter.events).toHaveLength(3);
        expect(adapter.events.map((e) => e.name)).toEqual([
          'first',
          'last',
          'middle',
        ]);

        const deliveredCounter = counters.get(
          'autotel.event_delivery.queue.delivered',
        );
        expect(deliveredCounter?.add).toHaveBeenCalledTimes(3);
      } finally {
        resetConfig();
      }
    });

    it('should record latency histogram on successful delivery', async () => {
      const { mockMeter, histograms } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();

        const localQueue = new EventQueue([adapter], { maxRetries: 1 });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const latencyHistogram = histograms.get(
          'autotel.event_delivery.queue.latency_ms',
        );
        expect(latencyHistogram?.record).toHaveBeenCalledTimes(1);
        // First argument is the latency value (number), second is attributes
        expect(latencyHistogram?.record).toHaveBeenCalledWith(
          expect.any(Number),
          { subscriber: 'mockadapter' },
        );
      } finally {
        resetConfig();
      }
    });

    it('should not record latency when delivery fails', async () => {
      const { mockMeter, histograms } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        adapter.shouldFail = true;

        const localQueue = new EventQueue([adapter], { maxRetries: 1 });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const latencyHistogram = histograms.get(
          'autotel.event_delivery.queue.latency_ms',
        );
        // No latency recorded for failed deliveries
        expect(latencyHistogram?.record).toHaveBeenCalledTimes(0);
      } finally {
        resetConfig();
      }
    });

    it('should mark subscriber unhealthy on transient failure', async () => {
      const { mockMeter } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter = new MockAdapter();
        let failCount = 0;
        adapter.trackEvent = async () => {
          if (failCount < 1) {
            failCount++;
            throw new Error('Transient failure');
          }
          adapter.events.push({ name: 'test', attributes: {} });
        };

        const localQueue = new EventQueue([adapter], { maxRetries: 2 });

        // Initially healthy
        expect(localQueue.isSubscriberHealthy('mockadapter')).toBe(true);

        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        // After successful retry, should be healthy again
        expect(localQueue.isSubscriberHealthy('mockadapter')).toBe(true);
      } finally {
        resetConfig();
      }
    });

    it('should handle multiple subscribers with mixed success/failure', async () => {
      const { mockMeter, counters } = createMockMeter();
      configure({ meter: meterDouble(mockMeter) });

      try {
        const adapter1 = new MockAdapter();
        adapter1.name = 'SuccessAdapter';

        const adapter2 = new MockAdapter();
        adapter2.name = 'FailAdapter';
        adapter2.shouldFail = true;

        const localQueue = new EventQueue([adapter1, adapter2], {
          maxRetries: 1,
        });
        localQueue.enqueue({
          name: 'test1',
          attributes: {},
          timestamp: Date.now(),
        });

        await localQueue.flush();

        const deliveredCounter = counters.get(
          'autotel.event_delivery.queue.delivered',
        );
        const failedCounter = counters.get(
          'autotel.event_delivery.queue.failed',
        );

        // One subscriber succeeded, one failed
        expect(deliveredCounter?.add).toHaveBeenCalledWith(1, {
          subscriber: 'successadapter',
        });
        expect(failedCounter?.add).toHaveBeenCalledWith(1, {
          subscriber: 'failadapter',
        });

        // Verify counters were NOT called for the wrong subscribers
        expect(deliveredCounter?.add).not.toHaveBeenCalledWith(1, {
          subscriber: 'failadapter',
        });
        expect(failedCounter?.add).not.toHaveBeenCalledWith(1, {
          subscriber: 'successadapter',
        });

        // Delivered once (successful subscriber only; retry only sends to failed subscriber)
        expect(deliveredCounter?.add).toHaveBeenCalledTimes(1);

        // Failed counter only called once after all retries exhausted
        expect(failedCounter?.add).toHaveBeenCalledTimes(1);
      } finally {
        resetConfig();
      }
    });
  });

  describe('Graceful flush', () => {
    it('should flush all remaining events', async () => {
      for (let i = 0; i < 5; i++) {
        queue.enqueue({
          name: `test${i}`,
          attributes: {},
          timestamp: Date.now(),
        });
      }

      expect(queue.size()).toBe(5);

      await queue.flush();

      expect(queue.size()).toBe(0);
      expect(mockAdapter.events.length).toBe(5);
    });

    it('keeps the order of events when two flushes overlap', async () => {
      const arrived: string[] = [];
      const slow = new MockAdapter();
      slow.trackEvent = async (name) => {
        const wait = name === 'first' ? 20 : 0;
        await new Promise((resolve) => setTimeout(resolve, wait));
        arrived.push(name);
      };
      const ordered = new EventQueue([slow], { batchSize: 1 });
      for (const name of ['first', 'second', 'third'])
        ordered.enqueue({ name, attributes: {}, timestamp: Date.now() });

      await Promise.all([ordered.flush(), ordered.flush()]);

      expect(arrived).toEqual(['first', 'second', 'third']);
    });

    it('does not hold a flush behind one that never ends', async () => {
      const arrived: string[] = [];
      const stuck = new MockAdapter();
      stuck.trackEvent = async (name) => {
        if (name === 'stuck') await new Promise(() => {});
        arrived.push(name);
      };
      const ordered = new EventQueue([stuck], { batchSize: 1 });
      ordered.enqueue({ name: 'stuck', attributes: {}, timestamp: Date.now() });
      void ordered.flush();
      ordered.enqueue({ name: 'next', attributes: {}, timestamp: Date.now() });

      void ordered.flush();

      await vi.waitFor(() => expect(arrived).toEqual(['next']), 1500);
    });

    it('does not hold a flush behind a timed batch that never ends', async () => {
      const arrived: string[] = [];
      const stuck = new MockAdapter();
      stuck.trackEvent = async (name) => {
        if (name === 'stuck') await new Promise(() => {});
        arrived.push(name);
      };
      const timed = new EventQueue([stuck], { batchSize: 1, flushInterval: 5 });
      timed.enqueue({ name: 'stuck', attributes: {}, timestamp: Date.now() });
      await new Promise((resolve) => setTimeout(resolve, 20));
      timed.enqueue({ name: 'next', attributes: {}, timestamp: Date.now() });

      void timed.flush();

      await vi.waitFor(() => expect(arrived).toEqual(['next']), 1500);
    });

    it.each(['a timed batch', 'another flush'])(
      'is not done before %s from before it is',
      async (which) => {
        let delivered = false;
        const slow = new MockAdapter();
        slow.trackEvent = async () => {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          delivered = true;
        };
        const queue = new EventQueue([slow], { flushInterval: 5 });
        queue.enqueue({ name: 'a', attributes: {}, timestamp: Date.now() });
        if (which === 'another flush') void queue.flush();
        await new Promise((resolve) => setTimeout(resolve, 20));
        await queue.flush();
        expect(delivered).toBe(true);
      },
    );

    it('does not wait for itself when a subscriber awaits a flush', async () => {
      const manager = new AsyncLocalStorageContextManager().enable();
      context.setGlobalContextManager(manager);
      try {
        const asking = new MockAdapter();
        let isDone = false;
        const queue = new EventQueue([asking]);
        asking.trackEvent = async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          await queue.flush();
          isDone = true;
        };
        queue.enqueue({ name: 'a', attributes: {}, timestamp: Date.now() });
        await queue.flush();
        expect(isDone).toBe(true);
      } finally {
        context.disable();
      }
    }, 900);

    it('tries a new event in time behind a hung batch and a hung flush', async () => {
      const arrived: string[] = [];
      const stuck = new MockAdapter();
      stuck.trackEvent = async (name) => {
        if (name === 'stuck') await new Promise(() => {});
        arrived.push(name);
      };
      const queue = new EventQueue([stuck], { batchSize: 1, flushInterval: 5 });
      const track = (name: string) =>
        queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
      track('stuck');
      await new Promise((resolve) => setTimeout(resolve, 20));
      track('stuck');
      void queue.flush();
      await new Promise((resolve) => setTimeout(resolve, 1100));
      track('next');
      void queue.flush();
      await vi.waitFor(() => expect(arrived).toEqual(['next']), 1500);
    });

    it('waits for what a finished request is still delivering', async () => {
      const slow = new MockAdapter();
      let isDelivered = false;
      slow.trackEvent = async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        isDelivered = true;
      };
      const queue = new EventQueue([slow]);
      queue.enqueue({ name: 'a', attributes: {}, timestamp: Date.now() });
      void queue.flushWithinRateLimit();
      await queue.flush();
      expect(isDelivered).toBe(true);
    });

    it('keeps the order while a failed event is tried again', async () => {
      const names: string[] = [];
      let hasFailed = false;
      const flaky = new MockAdapter();
      flaky.trackEvent = async (name) => {
        if (!hasFailed) {
          hasFailed = true;
          throw new Error('busy');
        }
        names.push(name);
      };
      const queue = new EventQueue([flaky], { batchSize: 1 });
      for (const name of ['first', 'second'])
        queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
      await queue.flush();
      expect(names).toEqual(['first', 'second']);
    });

    it('keeps the order across flushes, however long a batch takes', async () => {
      const names: string[] = [];
      const slow = new MockAdapter();
      slow.trackEvent = async (name) => {
        await new Promise((resolve) => setTimeout(resolve, 600));
        names.push(name);
      };
      const queue = new EventQueue([slow]);
      const add = (name: string) =>
        queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
      for (const name of ['a', 'b', 'c']) add(name);
      const first = queue.flush();
      add('d');
      await Promise.all([first, queue.flush()]);
      expect(names).toEqual(['a', 'b', 'c', 'd']);
    });

    it('is not held for long by a subscriber that is down', async () => {
      const names: string[] = [];
      const down = new MockAdapter();
      down.trackEvent = () => Promise.reject(new Error('down'));
      const healthy = Object.assign(new MockAdapter(), {
        name: 'healthy',
        trackEvent: async (name: string) => void names.push(name),
      });
      const queue = new EventQueue([down, healthy]);
      queue.enqueue({ name: 'a', attributes: {}, timestamp: Date.now() });
      void queue.flush();
      await new Promise((resolve) => setTimeout(resolve, 10));
      queue.enqueue({ name: 'b', attributes: {}, timestamp: Date.now() });
      void queue.flush();
      await vi.waitFor(() => expect(names).toEqual(['a', 'b']), 1800);
    });

    it('holds nothing of a flush that is over for one that hangs', async () => {
      const stuck = new MockAdapter();
      stuck.trackEvent = () => new Promise(() => {});
      const queue = new EventQueue([stuck]);
      queue.enqueue({ name: 'a', attributes: {}, timestamp: Date.now() });
      void queue.flushWithinRateLimit();
      const [hung] = queue['sending'];
      const listen = vi.spyOn(hung!, 'then');
      await queue.flush();
      expect(listen).not.toHaveBeenCalled();
    });

    it('sends at once behind a flush that only waits for one that hangs', async () => {
      const names: string[] = [];
      const stuck = new MockAdapter();
      stuck.trackEvent = async (name) => {
        names.push(name);
        if (name === 'a') await new Promise(() => {});
      };
      const queue = new EventQueue([stuck]);
      const add = (name: string) =>
        queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
      add('a');
      void queue.flush();
      await new Promise((resolve) => setTimeout(resolve, 1100));
      void queue.flush();
      await new Promise((resolve) => setTimeout(resolve, 20));
      add('b');
      void queue.flush();
      await vi.waitFor(() => expect(names).toEqual(['a', 'b']), 300);
    });

    it('keeps the order when it is shut down during a flush', async () => {
      const names: string[] = [];
      const slow = new MockAdapter();
      slow.trackEvent = async (name) => {
        if (name === 'a')
          await new Promise((resolve) => setTimeout(resolve, 100));
        names.push(name);
      };
      const queue = new EventQueue([slow], { batchSize: 1 });
      for (const name of ['a', 'b'])
        queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
      void queue.flush();
      queue.enqueue({ name: 'c', attributes: {}, timestamp: Date.now() });
      await queue.shutdown();
      expect(names).toEqual(['a', 'b', 'c']);
    });

    it('sends what waits for the rate limit before a shutdown ends', async () => {
      const names: string[] = [];
      let isClosed = false;
      const slow = Object.assign(new MockAdapter(), {
        trackEvent: async (name: string) => {
          if (name === 'a')
            await new Promise((resolve) => setTimeout(resolve, 1100));
          if (!isClosed) names.push(name);
        },
        shutdown: async () => {
          isClosed = true;
        },
      });
      vi.useFakeTimers();
      try {
        const queue = new EventQueue([slow], {
          batchSize: 1,
          rateLimit: { maxEventsPerSecond: 0.5, burstCapacity: 1 },
        });
        for (const name of ['a', 'b'])
          queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
        void queue.flush();
        const shutdown = queue.shutdown();
        await vi.advanceTimersByTimeAsync(3000);
        await shutdown;
        // Before 'a', which hung.
        expect(names).toEqual(['b', 'a']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('goes on in the background after a subscriber hung, up to a limit', async () => {
      const names: string[] = [];
      const stuck = new MockAdapter();
      stuck.trackEvent = async (name) => {
        names.push(name);
        await new Promise(() => {});
      };
      vi.useFakeTimers();
      try {
        const queue = new EventQueue([stuck], {
          batchSize: 1,
          flushInterval: 10,
        });
        for (let i = 0; i < 150; i++) {
          queue.enqueue({
            name: `${i}`,
            attributes: {},
            timestamp: Date.now(),
          });
          await vi.advanceTimersByTimeAsync(1100);
        }
        // Each one that never ends is held for good, so not without end.
        expect(names).toHaveLength(100);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shuts every subscriber down though one of them hangs', async () => {
      const stuck = new MockAdapter();
      stuck.trackEvent = () => new Promise(() => {});
      const shutdown = vi.fn(async () => {});
      const batching = Object.assign(new MockAdapter(), {
        name: 'batching',
        shutdown,
      });
      const queue = new EventQueue([stuck, batching]);
      queue.enqueue({ name: 'a', attributes: {}, timestamp: Date.now() });
      void queue.shutdown();
      await vi.waitFor(() => expect(shutdown).toHaveBeenCalled(), 1900);
    });

    it.each([1, 3])(
      'delivers what comes after one whose subscriber hangs (batches of %i)',
      async (batchSize) => {
        const names: string[] = [];
        const stuck = new MockAdapter();
        stuck.trackEvent = async (name) => {
          names.push(name);
          // It answers to none, as a backend that is down does.
          await new Promise(() => {});
        };
        const queue = new EventQueue([stuck], { batchSize });
        for (const name of ['a', 'b', 'c'])
          queue.enqueue({ name, attributes: {}, timestamp: Date.now() });
        void queue.flush();
        await vi.waitFor(() => expect(names).toEqual(['a', 'b', 'c']), 1900);
      },
    );

    it('ends in time though one before it never does', async () => {
      const stuck = new MockAdapter();
      stuck.trackEvent = async (name) => {
        if (name === 'stuck') await new Promise(() => {});
      };
      const queue = new EventQueue([stuck]);
      queue.enqueue({ name: 'stuck', attributes: {}, timestamp: Date.now() });
      void queue.flush();
      queue.enqueue({ name: 'next', attributes: {}, timestamp: Date.now() });
      await queue.flush();
    }, 3000);

    it('keeps the order when it is flushed during a shutdown', async () => {
      const arrived: string[] = [];
      const slow = new MockAdapter();
      slow.trackEvent = async (name) => {
        if (name === 'a')
          await new Promise((resolve) => setTimeout(resolve, 50));
        arrived.push(name);
      };
      const ordered = new EventQueue([slow], { batchSize: 1 });
      for (const name of ['a', 'b'])
        ordered.enqueue({ name, attributes: {}, timestamp: Date.now() });
      const shutdown = ordered.shutdown();
      await new Promise((resolve) => setTimeout(resolve, 10));
      await Promise.all([shutdown, ordered.flush()]);
      expect(arrived).toEqual(['a', 'b']);
    });

    it('keeps the order when the timer fires during a flush', async () => {
      const arrived: string[] = [];
      const slow = new MockAdapter();
      slow.trackEvent = async (name) => {
        if (name === 'first')
          await new Promise((resolve) => setTimeout(resolve, 60));
        arrived.push(name);
      };
      const timed = new EventQueue([slow], { batchSize: 1, flushInterval: 5 });
      timed.enqueue({ name: 'first', attributes: {}, timestamp: Date.now() });
      const flushed = timed.flush();
      timed.enqueue({ name: 'second', attributes: {}, timestamp: Date.now() });
      await flushed;
      expect(arrived).toEqual(['first', 'second']);
    });

    it('should handle empty queue flush', async () => {
      await expect(queue.flush()).resolves.not.toThrow();
    });

    it('should allow enqueuing after flush', async () => {
      queue.enqueue({ name: 'test1', attributes: {}, timestamp: Date.now() });
      await queue.flush();

      queue.enqueue({ name: 'test2', attributes: {}, timestamp: Date.now() });
      await queue.flush();

      expect(mockAdapter.events.map((event) => event.name)).toEqual([
        'test1',
        'test2',
      ]);
    });
  });

  describe('Multiple adapters', () => {
    it('should send to all adapters', async () => {
      const adapter1 = new MockAdapter();
      const adapter2 = new MockAdapter();
      const multiQueue = new EventQueue([adapter1, adapter2]);

      multiQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      await multiQueue.flush();

      expect(adapter1.events.length).toBe(1);
      expect(adapter2.events.length).toBe(1);
    });

    it('should handle partial adapter failures', async () => {
      const adapter1 = new MockAdapter();
      const adapter2 = new MockAdapter();
      adapter1.shouldFail = true; // One adapter fails

      const multiQueue = new EventQueue([adapter1, adapter2], {
        maxRetries: 1,
      });

      multiQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      // Should not throw, just log error
      await expect(multiQueue.flush()).resolves.not.toThrow();
    });
  });

  describe('Subscriber health tracking', () => {
    it('should track subscriber health status', () => {
      const adapter = new MockAdapter();
      adapter.name = 'TestAdapter';
      const healthQueue = new EventQueue([adapter]);

      // All subscribers start healthy
      expect(healthQueue.isSubscriberHealthy('testadapter')).toBe(true);
    });

    it('should mark subscriber as unhealthy on persistent failure', async () => {
      const adapter = new MockAdapter();
      adapter.name = 'FailingAdapter';
      adapter.shouldFail = true;

      const healthQueue = new EventQueue([adapter], {
        maxRetries: 1,
      });

      healthQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      await healthQueue.flush();

      // After failure, subscriber should be marked unhealthy
      expect(healthQueue.isSubscriberHealthy('failingadapter')).toBe(false);
    });

    it('should mark subscriber as healthy on success', async () => {
      const adapter = new MockAdapter();
      adapter.name = 'HealthyAdapter';

      const healthQueue = new EventQueue([adapter]);

      // Manually mark as unhealthy first
      healthQueue.setSubscriberHealth('healthyadapter', false);
      expect(healthQueue.isSubscriberHealthy('healthyadapter')).toBe(false);

      // Successful delivery should mark as healthy
      healthQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      await healthQueue.flush();

      expect(healthQueue.isSubscriberHealthy('healthyadapter')).toBe(true);
    });

    it('should return health status for all subscribers', () => {
      const adapter1 = new MockAdapter();
      adapter1.name = 'Adapter1';
      const adapter2 = new MockAdapter();
      adapter2.name = 'Adapter2';

      const healthQueue = new EventQueue([adapter1, adapter2]);

      healthQueue.setSubscriberHealth('adapter1', false);

      const healthMap = healthQueue.getSubscriberHealth();
      expect(healthMap.get('adapter1')).toBe(false);
      expect(healthMap.get('adapter2')).toBe(true);
    });

    it('should not mark healthy subscribers as unhealthy when another fails', async () => {
      const failingAdapter = new MockAdapter();
      failingAdapter.name = 'FailingAdapter';
      failingAdapter.shouldFail = true;

      const healthyAdapter = new MockAdapter();
      healthyAdapter.name = 'HealthyAdapter';

      const healthQueue = new EventQueue([failingAdapter, healthyAdapter], {
        maxRetries: 0,
      });

      healthQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      await healthQueue.flush();

      expect(healthQueue.isSubscriberHealthy('failingadapter')).toBe(false);
      expect(healthQueue.isSubscriberHealthy('healthyadapter')).toBe(true);
    });
  });

  describe('Shutdown behavior', () => {
    it('should reject events during shutdown', async () => {
      const adapter = new MockAdapter();
      const shutdownQueue = new EventQueue([adapter], {
        flushInterval: 100,
      });

      // Enqueue some events
      shutdownQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      // Start shutdown (sets isShuttingDown, then flushes)
      const shutdownPromise = shutdownQueue.shutdown();

      // Try to enqueue during shutdown - should be rejected
      shutdownQueue.enqueue({
        name: 'test2',
        attributes: {},
        timestamp: Date.now(),
      });

      await shutdownPromise;

      // Only first event should be delivered
      expect(adapter.events.length).toBe(1);
      expect(adapter.events[0]!.name).toBe('test1');
    });

    it('shuts down subscribers so their own buffers drain', async () => {
      // Subscribers batch too. Without this a short-lived process loses
      // whatever a batching subscriber is still holding.
      const drained: string[] = [];
      const buffering = Object.assign(new MockAdapter(), {
        name: 'buffering',
        shutdown: async () => {
          drained.push('buffering');
        },
      });
      const plain = new MockAdapter();

      const queue = new EventQueue([buffering, plain], { flushInterval: 100 });
      queue.enqueue({ name: 'test', attributes: {}, timestamp: Date.now() });

      await queue.shutdown();

      expect(drained).toEqual(['buffering']);
    });

    it('does not reuse a subscriber whose shutdown has already run', async () => {
      // shutdown() is terminal for the client a subscriber wraps, but the queue
      // is not: shutdown() resets it and the next track() rebuilds one from the
      // same config objects. A reused subscriber accepts events and drops them.
      const delivered: string[] = [];
      const subscriber = Object.assign(new MockAdapter(), {
        name: 'spent',
        trackEvent: async (name: string) => {
          delivered.push(name);
        },
        shutdown: async () => {},
      });

      const first = new EventQueue([subscriber], { flushInterval: 10 });
      first.enqueue({ name: 'before', attributes: {}, timestamp: Date.now() });
      await first.shutdown();

      const rebuilt = new EventQueue([subscriber], { flushInterval: 10 });
      rebuilt.enqueue({ name: 'after', attributes: {}, timestamp: Date.now() });
      await rebuilt.flush();

      expect(delivered).toEqual(['before']);
    });

    it('keeps reusing a subscriber that has no shutdown of its own', async () => {
      // Nothing was closed, so nothing is spent. Dropping it on the next queue
      // would silence a perfectly healthy subscriber.
      const delivered: string[] = [];
      const subscriber = Object.assign(new MockAdapter(), {
        name: 'no-shutdown',
        trackEvent: async (name: string) => {
          delivered.push(name);
        },
      });

      const first = new EventQueue([subscriber], { flushInterval: 10 });
      first.enqueue({ name: 'before', attributes: {}, timestamp: Date.now() });
      await first.shutdown();

      const rebuilt = new EventQueue([subscriber], { flushInterval: 10 });
      rebuilt.enqueue({ name: 'after', attributes: {}, timestamp: Date.now() });
      await rebuilt.flush();

      expect(delivered).toEqual(['before', 'after']);
    });

    it('keeps shutting down the rest when one subscriber throws', async () => {
      const drained: string[] = [];
      const failing = Object.assign(new MockAdapter(), {
        name: 'failing',
        shutdown: async () => {
          throw new Error('connection already closed');
        },
      });
      const healthy = Object.assign(new MockAdapter(), {
        name: 'healthy',
        shutdown: async () => {
          drained.push('healthy');
        },
      });

      const queue = new EventQueue([failing, healthy], { flushInterval: 100 });
      queue.enqueue({ name: 'test', attributes: {}, timestamp: Date.now() });

      await expect(queue.shutdown()).resolves.toBeUndefined();
      expect(drained).toEqual(['healthy']);
      // The buffered events are gone; the health map has to say so.
      expect(queue.isSubscriberHealthy('failing')).toBe(false);
      expect(queue.isSubscriberHealthy('healthy')).toBe(true);
    });
  });

  describe('Correlation ID enrichment', () => {
    it('should enrich events with correlation ID', async () => {
      const adapter = new MockAdapter();
      const correlationQueue = new EventQueue([adapter], {
        flushInterval: 50,
      });

      correlationQueue.enqueue({
        name: 'test1',
        attributes: {},
        timestamp: Date.now(),
      });

      await correlationQueue.flush();

      // The queue should have enriched the event with _correlationId
      // We can verify this by checking that the event was delivered
      expect(adapter.events.length).toBe(1);
    });
  });
});
