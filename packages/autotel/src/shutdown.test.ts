/**
 * Tests for graceful shutdown
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { logs, metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { flush, shutdown } from './shutdown';
import {
  init,
  _getEmbeddedDevtoolsCloseForTesting,
  _resetOptionalRequireForTesting,
  _setOptionalRequireForTesting,
} from './init';
import { track, getEventQueue } from './track';
import type { EventAttributes, EventSubscriber } from './event-subscriber';
import { moduleDouble, sdkDouble } from './testing/doubles';

// Mock adapter for testing
class MockAdapter implements EventSubscriber {
  name = 'mock-adapter';
  public events: Array<{ name: string; attributes?: EventAttributes }> = [];
  public shutdownCalled = false;

  async trackEvent(name: string, attributes?: EventAttributes): Promise<void> {
    this.events.push({ name, attributes });
  }

  async trackFunnelStep(): Promise<void> {}
  async trackOutcome(): Promise<void> {}
  async trackValue(): Promise<void> {}

  async shutdown(): Promise<void> {
    this.shutdownCalled = true;
  }
}

describe('shutdown module', () => {
  let mockAdapter: MockAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAdapter = new MockAdapter();
    _resetOptionalRequireForTesting();
  });

  afterEach(async () => {
    // Clean up after each test
    const queue = getEventQueue();
    if (queue) {
      await queue.flush();
    }
    _resetOptionalRequireForTesting();
  });

  describe('flush()', () => {
    it('ends when a processor and a subscriber both ask for one', async () => {
      const subscriber = new MockAdapter();
      subscriber.trackEvent = () => flush();
      init({
        service: 'nested',
        subscribers: [subscriber],
        spanProcessors: [
          {
            onStart: () => {},
            onEnd: () => {},
            forceFlush: () => flush(),
            shutdown: async () => {},
          },
        ],
      });
      track('order.placed');
      await expect(flush({ timeout: 250 })).resolves.toBeUndefined();
      await shutdown();
    });

    it('should flush events queue', async () => {
      // Initialize with adapter
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      // Track events
      track('test.event1', { foo: 'bar' });
      track('test.event2', { baz: 'qux' });

      // Events should be in queue
      const queue = getEventQueue();
      expect(queue?.size()).toBeGreaterThan(0);

      // Flush
      await flush();

      // Queue should be empty (all events sent)
      expect(queue?.size()).toBe(0);
    });

    it('should be safe to call multiple times', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      track('test.event', { data: 'value' });

      await flush();
      await flush();
      await flush();

      // Should not throw
      expect(getEventQueue()?.size()).toBe(0);
    });

    it('should be no-op if no events queue initialized', async () => {
      init({ service: 'test-service' }); // No adapters

      await expect(flush()).resolves.toBeUndefined();
    });

    it('should flush OpenTelemetry spans', async () => {
      // Mock tracer provider with forceFlush
      const mockForceFlush = vi.fn();
      const mockTracerProvider = {
        forceFlush: mockForceFlush,
      };
      const mockSdk = {
        getTracerProvider: () => mockTracerProvider,
        shutdown: vi.fn(),
        start: vi.fn(),
      };

      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble(mockSdk),
        subscribers: [mockAdapter],
      });

      // Flush should call tracer provider's forceFlush
      await flush();

      expect(mockForceFlush).toHaveBeenCalled();
    });

    it('flushes spans once when no event is left to deliver', async () => {
      await shutdown();
      const forceFlush = vi.fn(async () => {});
      init({
        service: 'test-service',
        sdkFactory: () =>
          sdkDouble({
            getTracerProvider: () => ({ forceFlush }),
            shutdown: vi.fn(),
            start: vi.fn(),
          }),
        subscribers: [mockAdapter],
      });
      track('test.event');
      await flush();
      forceFlush.mockClear();
      await flush();
      expect(forceFlush).toHaveBeenCalledOnce();
      await shutdown();
    });

    it('flushes spans once in a shutdown with no event left', async () => {
      await shutdown();
      const forceFlush = vi.fn(async () => {});
      init({
        service: 'test-service',
        sdkFactory: () =>
          sdkDouble({
            getTracerProvider: () => ({ forceFlush }),
            shutdown: vi.fn(),
            start: vi.fn(),
          }),
        subscribers: [new MockAdapter()],
      });
      track('test.event');
      await flush();
      expect(getEventQueue()?.isIdle()).toBe(true);
      forceFlush.mockClear();
      await shutdown();
      expect(forceFlush).toHaveBeenCalledOnce();
    });

    it('exports spans while a subscriber stalls', async () => {
      const forceFlush = vi.fn(async () => {});
      let release = () => {};
      const stalled = new Promise<void>((resolve) => {
        release = resolve;
      });
      mockAdapter.trackEvent = () => stalled;
      init({
        service: 'test-service',
        sdkFactory: () =>
          sdkDouble({
            getTracerProvider: () => ({ forceFlush }),
            shutdown: vi.fn(),
            start: vi.fn(),
          }),
        subscribers: [mockAdapter],
      });
      track('test.event');
      const flushed = flush();
      try {
        await vi.waitFor(() => expect(forceFlush).toHaveBeenCalled());
      } finally {
        release();
        await flushed;
      }
    });

    it('exports logs and metrics while a subscriber stalls', async () => {
      // The queue of the test before this one has its subscriber.
      await shutdown();
      const forceFlush = vi.fn(async () => {});
      const oldLogs = logs.getLoggerProvider();
      const oldMetrics = metrics.getMeterProvider();
      const oldLogger = oldLogs.getLogger.bind(oldLogs);
      const loggerProvider = { getLogger: oldLogger, forceFlush };
      const oldMeter = oldMetrics.getMeter.bind(oldMetrics);
      const meterProvider = { getMeter: oldMeter, forceFlush };
      let release = () => {};
      const stalled = new Promise<void>((resolve) => {
        release = resolve;
      });
      mockAdapter.trackEvent = () => stalled;
      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble({ shutdown: vi.fn(), start: vi.fn() }),
        subscribers: [mockAdapter],
      });
      logs.disable();
      metrics.disable();
      logs.setGlobalLoggerProvider(loggerProvider);
      metrics.setGlobalMeterProvider(meterProvider);
      try {
        track('test.event');
        const flushed = flush({ timeout: 600 }).catch(() => 'late');
        expect(await flushed).toBe('late');
        expect(forceFlush).toHaveBeenCalledTimes(2);
      } finally {
        release();
        logs.disable();
        metrics.disable();
        logs.setGlobalLoggerProvider(oldLogs);
        metrics.setGlobalMeterProvider(oldMetrics);
      }
    });

    it('delivers what a span processor tracks while it is flushed', async () => {
      await shutdown();
      const processor = {
        onStart: () => {},
        onEnd: () => {},
        forceFlush: async () => {
          if (mockAdapter.events.length === 0 && !getEventQueue())
            track('flushed');
          await flush();
        },
        shutdown: async () => {},
      };
      init({
        service: 'tracking',
        subscribers: [mockAdapter],
        spanProcessors: [processor],
      });
      await flush();
      expect(mockAdapter.events).toMatchObject([{ name: 'flushed' }]);
      await shutdown();
    });

    it.each([
      ['still queued', false],
      ['already on its way', true],
    ])(
      'exports what a subscriber logs for a late event %s',
      async (_, isTaken) => {
        await shutdown();
        const buffered: string[] = [];
        const exported: string[] = [];
        const oldLogs = logs.getLoggerProvider();
        const getLogger = oldLogs.getLogger.bind(oldLogs);
        const loggerProvider = {
          getLogger,
          forceFlush: async () => {
            exported.push(...buffered.splice(0));
          },
        };
        const provider = vi
          .spyOn(logs, 'getLoggerProvider')
          .mockReturnValue(loggerProvider);
        mockAdapter.trackEvent = async (name) => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          buffered.push(name);
        };
        let isTracked = false;
        init({
          service: 'late-log',
          subscribers: [mockAdapter],
          spanProcessors: [
            {
              onStart: () => {},
              onEnd: () => {},
              forceFlush: async () => {
                if (isTracked) return;
                isTracked = true;
                // After the queue of this flush was drained.
                await new Promise((resolve) => setTimeout(resolve, 20));
                track('late.event');
                // As the queue's own timer or another request would.
                if (isTaken) void getEventQueue()?.flushWithinRateLimit();
              },
              shutdown: async () => {},
            },
          ],
        });
        try {
          await flush();
          expect(exported).toEqual(['late.event']);
        } finally {
          provider.mockRestore();
          await shutdown();
        }
      },
    );

    it('runs one span flush at a time', async () => {
      let running = 0;
      let most = 0;
      const forceFlush = vi.fn(async () => {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        running--;
      });
      const provider = { forceFlush };
      init({
        service: 'test-service',
        sdkFactory: () =>
          sdkDouble({
            getTracerProvider: () => provider,
            shutdown: vi.fn(),
            start: vi.fn(),
          }),
        subscribers: [mockAdapter],
      });
      track('test.event');
      await Promise.all([flush(), flush()]);
      expect(forceFlush).toHaveBeenCalled();
      expect(most).toBe(1);
    });

    it('exports metrics a periodic reader is still holding', async () => {
      const exporter = new InMemoryMetricExporter(
        AggregationTemporality.CUMULATIVE,
      );
      init({
        service: 'test-service',
        metricReaders: [
          // An interval no serverless invocation lives to see.
          new PeriodicExportingMetricReader({
            exporter,
            exportIntervalMillis: 600_000,
          }),
        ],
      });
      try {
        metrics.getMeter('m').createCounter('orders.placed').add(1);
        expect(exporter.getMetrics()).toEqual([]);

        await flush();

        const names = exporter
          .getMetrics()
          .flatMap((m) => m.scopeMetrics.flatMap((s) => s.metrics))
          .map((m) => m.descriptor.name);
        expect(names).toContain('orders.placed');
      } finally {
        await shutdown();
      }
    });

    it('bounds a hanging meter provider with the same flush timeout', async () => {
      const forceFlush = vi.fn(() => new Promise<void>(() => {}));
      const provider = vi
        .spyOn(metrics, 'getMeterProvider')
        .mockReturnValue(sdkDouble({ forceFlush }));
      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble({ start: vi.fn(), shutdown: vi.fn() }),
      });
      vi.useFakeTimers();
      try {
        const flushed = expect(flush({ timeout: 100 })).rejects.toThrow(
          'Flush timeout after 100ms',
        );
        await vi.advanceTimersByTimeAsync(100);
        await flushed;
        expect(forceFlush).toHaveBeenCalledOnce();
      } finally {
        provider.mockRestore();
        vi.useRealTimers();
      }
    });

    it('bounds a hanging log provider with the same flush timeout', async () => {
      let finish: (() => void) | undefined;
      const pending = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const forceFlush = vi.fn(() => pending);
      const provider = vi
        .spyOn(logs, 'getLoggerProvider')
        .mockReturnValue(sdkDouble({ forceFlush }));
      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble({ start: vi.fn(), shutdown: vi.fn() }),
      });
      vi.useFakeTimers();
      try {
        const flushed = expect(flush({ timeout: 100 })).rejects.toThrow(
          'Flush timeout after 100ms',
        );
        await vi.advanceTimersByTimeAsync(100);
        await flushed;
        expect(forceFlush).toHaveBeenCalledOnce();
      } finally {
        finish?.();
        provider.mockRestore();
        vi.useRealTimers();
      }
    });

    it('should handle flush timeout', async () => {
      // Mock tracer provider that hangs
      const mockForceFlush = vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            // Never resolves (simulates hanging)
            setTimeout(resolve, 10_000);
          }),
      );
      const mockTracerProvider = {
        forceFlush: mockForceFlush,
      };
      const mockSdk = {
        getTracerProvider: () => mockTracerProvider,
        shutdown: vi.fn(),
        start: vi.fn(),
      };

      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble(mockSdk),
        subscribers: [mockAdapter],
      });

      // Flush should timeout and throw
      await expect(flush({ timeout: 100 })).rejects.toThrow('Flush timeout');
    });

    it('says how long it waited and where it was sending when flush times out', async () => {
      const mockForceFlush = vi
        .fn()
        .mockImplementation(
          () => new Promise((resolve) => setTimeout(resolve, 10_000)),
        );
      const mockSdk = {
        getTracerProvider: () => ({ forceFlush: mockForceFlush }),
        shutdown: vi.fn(),
        start: vi.fn(),
      };

      init({
        service: 'test-service',
        endpoint: 'http://127.0.0.1:4318',
        sdkFactory: () => sdkDouble(mockSdk),
        subscribers: [mockAdapter],
      });

      const error: unknown = await flush({ timeout: 100 }).catch(
        (error) => error,
      );

      expect(error).toBeInstanceOf(Error);
      // SAFETY: flush() rejects with an Error, asserted by the message above or here.
      const message = (error as Error).message;
      // The bare "Flush timeout" gave no clue what to do next.
      expect(message).toContain('100ms');
      expect(message).toContain('http://127.0.0.1:4318');
    });

    it('should respect custom timeout', async () => {
      const mockForceFlush = vi.fn();
      const mockTracerProvider = {
        forceFlush: mockForceFlush,
      };
      const mockSdk = {
        getTracerProvider: () => mockTracerProvider,
        shutdown: vi.fn(),
        start: vi.fn(),
      };

      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble(mockSdk),
      });

      // Flush with custom timeout should work
      await flush({ timeout: 5000 });

      expect(mockForceFlush).toHaveBeenCalledOnce();
    });

    it('should handle SDK without forceFlush gracefully', async () => {
      // Mock SDK without forceFlush method
      const mockTracerProvider = {};
      const mockSdk = {
        getTracerProvider: () => mockTracerProvider,
        shutdown: vi.fn(),
        start: vi.fn(),
      };

      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble(mockSdk),
      });

      // Should not throw even if forceFlush doesn't exist
      await expect(flush()).resolves.toBeUndefined();
    });

    it('should handle missing tracer provider gracefully', async () => {
      // Mock SDK that returns null tracer provider
      const mockSdk = {
        getTracerProvider: () => null,
        shutdown: vi.fn(),
        start: vi.fn(),
      };

      init({
        service: 'test-service',
        sdkFactory: () => sdkDouble(mockSdk),
      });

      // Should not throw
      await expect(flush()).resolves.toBeUndefined();
    });
  });

  describe('shutdown()', () => {
    it('resolves when the final flush times out because no collector answers', async () => {
      const forceFlush = vi.fn(() => new Promise<void>(() => {}));
      const sdkShutdown = vi.fn();
      init({
        service: 'test-service',
        sdkFactory: () =>
          sdkDouble({
            getTracerProvider: () => ({ forceFlush }),
            shutdown: sdkShutdown,
            start: vi.fn(),
          }),
      });
      vi.useFakeTimers();
      try {
        const done = expect(shutdown()).resolves.toBeUndefined();
        await vi.advanceTimersByTimeAsync(2000);
        await done;
        expect(sdkShutdown).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it('should flush and shutdown SDK', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      track('test.event', { foo: 'bar' });

      // Shutdown should flush queue and shutdown SDK
      await shutdown();

      // After shutdown, queue should be null (cleaned up to prevent memory leaks)
      const queue = getEventQueue();
      expect(queue).toBeNull();
    });

    it('should be safe to call multiple times', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      await shutdown();
      await shutdown(); // Should not throw
      await shutdown();

      expect(true).toBe(true); // Test passes if no errors
    });

    it('should flush before SDK shutdown', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      track('test.event', { foo: 'bar' });

      const queue = getEventQueue();
      const queueSizeBefore = queue?.size() || 0;
      expect(queueSizeBefore).toBeGreaterThan(0);

      await shutdown();

      // Queue should be empty after shutdown
      const queueSizeAfter = queue?.size() || 0;
      expect(queueSizeAfter).toBe(0);
    });

    it('should clean up event queue observables on shutdown', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      track('test.event', { foo: 'bar' });

      const queue = getEventQueue();
      expect(queue).not.toBeNull();
      if (!queue) return;

      const cleanupSpy = vi.spyOn(queue, 'cleanup');

      await shutdown();

      expect(cleanupSpy).toHaveBeenCalledOnce();
    });

    it('should handle errors during shutdown gracefully', async () => {
      const failingAdapter: EventSubscriber = {
        name: 'failing-adapter',
        trackEvent: vi.fn(),
        trackFunnelStep: vi.fn(),
        trackOutcome: vi.fn(),
        trackValue: vi.fn(),
        shutdown: vi.fn().mockRejectedValue(new Error('Shutdown failed')),
      };

      init({
        service: 'test-service',
        subscribers: [failingAdapter],
      });

      // Should not throw even if adapter shutdown fails
      await expect(shutdown()).resolves.toBeUndefined();
    });

    it('stops waiting for an SDK shutdown that hangs, and still cleans up', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const sdkShutdown = vi.fn(() => new Promise<void>(() => {}));
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
        sdkFactory: () =>
          sdkDouble({
            start: vi.fn(),
            shutdown: sdkShutdown,
            getTracerProvider: () => {},
          }),
      });

      const started = Date.now();
      await expect(shutdown({ timeout: 50 })).resolves.toBeUndefined();
      expect(Date.now() - started).toBeLessThan(1000);
      expect(sdkShutdown).toHaveBeenCalledOnce();
      expect(getEventQueue()).toBeNull();
      warn.mockRestore();
    });

    it('takes its time limit from init({ shutdownTimeoutMs })', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      init({
        service: 'test-service',
        shutdownTimeoutMs: 50,
        sdkFactory: () =>
          sdkDouble({
            start: vi.fn(),
            shutdown: () => new Promise<void>(() => {}),
            getTracerProvider: () => {},
          }),
      });

      const started = Date.now();
      await expect(shutdown()).resolves.toBeUndefined();
      expect(Date.now() - started).toBeLessThan(1000);
      warn.mockRestore();
    });

    it('should close embedded devtools during shutdown', async () => {
      const close = vi.fn().mockResolvedValue(undefined);
      _setOptionalRequireForTesting((id: string) => {
        if (id === 'autotel-devtools') {
          return moduleDouble({
            createDevtools: () => ({
              port: 4318,
              close,
            }),
          });
        }
        return;
      });

      init({
        service: 'test-service',
        devtools: { embedded: true },
      });

      expect(_getEmbeddedDevtoolsCloseForTesting()).not.toBeNull();

      await shutdown();

      expect(close).toHaveBeenCalledOnce();
      expect(_getEmbeddedDevtoolsCloseForTesting()).toBeNull();
    });
  });

  describe('Integration', () => {
    it('should properly shutdown in correct order', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      track('user.signup', { userId: '123' });
      track('order.completed', { orderId: '456' });

      const queue = getEventQueue();
      expect(queue?.size()).toBeGreaterThan(0);

      // Shutdown should flush all pending events
      await shutdown();

      // Queue should be empty (all events flushed)
      expect(queue?.size()).toBe(0);
    });

    it('should work with no events to flush', async () => {
      init({
        service: 'test-service',
        subscribers: [mockAdapter],
      });

      // No events tracked
      const queue = getEventQueue();
      const queueSize = queue?.size() || 0;
      expect(queueSize).toBe(0);

      await shutdown();

      // Should complete without error
      expect(mockAdapter.events).toHaveLength(0);
    });
  });
});
