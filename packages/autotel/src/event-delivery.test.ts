/** What is delivered, and who waits for it, when events outrun the rate limit. */
import { afterEach, describe, expect, it } from 'vitest';
import { EventQueue } from './event-queue';
import type { EventSubscriber } from './event-subscriber';
import { withTracing } from './functional';
import { flushRootTelemetry } from './functional-wrapper';
import { init } from './init';
import { shutdown } from './shutdown';
import { track } from './track';

function subscriber() {
  const names: string[] = [];
  const sink: EventSubscriber = {
    name: 'test',
    trackEvent: async (name) => {
      names.push(name);
    },
    trackFunnelStep: async () => {},
    trackOutcome: async () => {},
    trackValue: async () => {},
  };
  return { names, sink };
}

afterEach(async () => {
  await shutdown();
});

describe('delivery past the rate limit', () => {
  it('never waits for a background batch that is waiting for the rate limit', async () => {
    const queue = new EventQueue([subscriber().sink], {
      flushInterval: 20,
      rateLimit: { maxEventsPerSecond: 20, burstCapacity: 1 },
    });
    const enqueue = () => queue.enqueue({ name: 'e', timestamp: Date.now() });
    for (let i = 0; i < 20; i++) enqueue();

    // Requests keep ending while the timer works through the backlog.
    let slowest = 0;
    const flushes: Promise<void>[] = [];
    const until = performance.now() + 600;
    while (performance.now() < until) {
      enqueue();
      const startedAt = performance.now();
      flushes.push(
        queue.flushWithinRateLimit().then(() => {
          slowest = Math.max(slowest, performance.now() - startedAt);
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await Promise.all(flushes);
    expect(slowest).toBeLessThan(500);
  });

  it('delivers everything one traced job tracked before it returns', async () => {
    const { names, sink } = subscriber();
    init({ service: 'job', subscribers: [sink], spanProcessors: [] });
    await withTracing({ name: 'import' })(() => async () => {
      for (let i = 0; i < 300; i++) track('row.imported', { i });
    })();
    expect(names).toHaveLength(300);
  }, 10_000);

  it('does not queue a retry for the rate limit either', async () => {
    let failed = false;
    const { sink } = subscriber();
    sink.trackEvent = async () => {
      if (failed) return;
      failed = true;
      throw new Error('blip');
    };
    const queue = new EventQueue([sink], {
      flushInterval: 60_000,
      rateLimit: { maxEventsPerSecond: 0.2, burstCapacity: 1 },
    });
    queue.enqueue({ name: 'a', timestamp: Date.now() });
    const startedAt = performance.now();
    await queue.flushWithinRateLimit();
    // One backoff (1 s) and no wait for a token (5 s).
    expect(performance.now() - startedAt).toBeLessThan(3000);
  }, 20_000);

  // SIGTERM, or a stdio client that closes, while a request delivers its event.
  it.each([
    ['delivering', false],
    ['retrying', true],
  ])(
    'shutdown waits for an event a request is still %s',
    async (_, fails) => {
      const { names, sink } = subscriber();
      let failNext = fails;
      const deliver = sink.trackEvent;
      sink.trackEvent = async (name) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (failNext) {
          failNext = false;
          throw new Error('blip');
        }
        await deliver(name);
      };
      init({ service: 'test', subscribers: [sink], spanProcessors: [] });
      track('order.saved', {});
      const request = flushRootTelemetry({ withinRateLimit: true });
      await shutdown();
      expect(names).toEqual(['order.saved']);
      await request;
    },
    10_000,
  );

  // Like PostHog, the healthy one holds a buffer that only its shutdown() sends.
  it.each([
    ['still queued', false],
    ['being retried', true],
  ])(
    'shutdown drains a healthy subscriber when another is down and events are %s',
    async (_, flushing) => {
      const { names, sink } = subscriber();
      const buffer: string[] = [];
      const healthy: EventSubscriber = {
        ...sink,
        name: 'buffered',
        trackEvent: async (name) => {
          buffer.push(name);
        },
        shutdown: async () => {
          names.push(...buffer.splice(0));
        },
      };
      const down: EventSubscriber = {
        ...sink,
        name: 'down',
        trackEvent: async () => {
          throw new Error('down');
        },
      };
      init({
        service: 'test',
        subscribers: [down, healthy],
        spanProcessors: [],
      });
      track('order.saved', {});
      const request = flushing && flushRootTelemetry({ withinRateLimit: true });
      await shutdown();
      expect(names).toEqual(['order.saved']);
      await request;
    },
    20_000,
  );

  it('shutdown delivers the whole backlog before it closes a subscriber', async () => {
    const { names, sink } = subscriber();
    let closed = false;
    const deliver = sink.trackEvent;
    sink.trackEvent = async (name) => {
      if (!closed) await deliver(name);
    };
    sink.shutdown = async () => {
      closed = true;
    };
    const queue = new EventQueue([sink], {
      rateLimit: { maxEventsPerSecond: 50, burstCapacity: 1 },
    });
    for (let i = 0; i < 100; i++)
      queue.enqueue({ name: 'e', timestamp: Date.now() });
    await queue.shutdown();
    expect(names).toHaveLength(100);
  }, 10_000);

  it('shutdown drains a healthy subscriber when another never answers', async () => {
    const { names, sink } = subscriber();
    const queue = new EventQueue([
      { ...sink, name: 'hung', trackEvent: () => new Promise(() => {}) },
      {
        ...sink,
        name: 'buffered',
        shutdown: async () => {
          names.push('drained');
        },
      },
    ]);
    queue.enqueue({ name: 'e', timestamp: Date.now() });
    void queue.flushWithinRateLimit();
    const startedAt = performance.now();
    await queue.shutdown();
    expect(names).toContain('drained');
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });

  it('shutdown delivers an event whose subscriber fails for a moment', async () => {
    const { names, sink } = subscriber();
    const recoversAt = performance.now() + 300;
    const deliver = sink.trackEvent;
    sink.trackEvent = async (name) => {
      if (performance.now() < recoversAt) throw new Error('503');
      await deliver(name);
    };
    const queue = new EventQueue([sink]);
    queue.enqueue({ name: 'e', timestamp: Date.now() });
    const startedAt = performance.now();
    await queue.shutdown();
    expect(names).toEqual(['e']);
    expect(performance.now() - startedAt).toBeLessThan(1500);
  });
});
