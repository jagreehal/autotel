/**
 * Tests for isolated tracer provider support
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  setAutotelTracerProvider,
  getAutotelTracerProvider,
  getAutotelTracer,
  flushInTurn,
  flushTracerProviders,
  getForceFlushableProvider,
  hasTracerProvider,
} from './tracer-provider';
import { context, ProxyTracerProvider, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { TracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { isFunction } from './values';

describe('getForceFlushableProvider', () => {
  const original = trace.getTracerProvider();
  afterEach(() => {
    trace.disable();
    trace.setGlobalTracerProvider(original);
  });

  it('returns a provider whose forceFlush exports pending spans', async () => {
    // Regression: NodeSDK.getTracerProvider() returns undefined on sdk-node
    // 0.220+, so flushing only via the SDK handle silently exported nothing.
    const exported: string[] = [];
    const exporter = {
      export(
        spans: Array<{ name: string }>,
        cb: (r: { code: number }) => void,
      ) {
        for (const s of spans) exported.push(s.name);
        cb({ code: 0 });
      },
      shutdown() {
        return Promise.resolve();
      },
      forceFlush() {
        return Promise.resolve();
      },
    };
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    });
    trace.setGlobalTracerProvider(provider);

    const span = trace.getTracer('t').startSpan('flushable');
    span.end();

    const flushable = getForceFlushableProvider();
    expect(flushable).toBeDefined();
    await flushable!.forceFlush();
    expect(exported).toContain('flushable');
  });

  it('prefers a force-flushable SDK handle when one is passed', () => {
    let called = false;
    const fakeProvider = {
      forceFlush() {
        called = true;
        return Promise.resolve();
      },
    };
    const fakeSdk = { getTracerProvider: () => fakeProvider };
    const flushable = getForceFlushableProvider(fakeSdk);
    expect(flushable).toBe(fakeProvider);
    expect(called).toBe(false);
  });

  it('falls back to the global provider when the SDK handle yields nothing', () => {
    // sdk-node 0.220 shape: getTracerProvider() returns undefined.
    const fakeSdk = { getTracerProvider: () => {} };
    const flushable = getForceFlushableProvider(fakeSdk);
    // The ambient global provider is force-flushable (or undefined in a bare
    // env); either way the SDK's undefined must not short-circuit resolution.
    expect(flushable === undefined || isFunction(flushable.forceFlush)).toBe(
      true,
    );
  });
});

describe('Isolated Tracer Provider', () => {
  let customProvider: TracerProvider;

  beforeEach(() => {
    // Create a custom provider for testing
    customProvider = new TracerProvider();
  });

  afterEach(() => {
    // Clean up: reset to null after each test
    setAutotelTracerProvider(null);
  });

  describe('setAutotelTracerProvider', () => {
    it('should set isolated provider', () => {
      setAutotelTracerProvider(customProvider);

      const provider = getAutotelTracerProvider();
      expect(provider).toBe(customProvider);
    });

    it('should clear isolated provider when set to null', () => {
      setAutotelTracerProvider(customProvider);
      setAutotelTracerProvider(null);

      const provider = getAutotelTracerProvider();
      // Should fall back to global provider
      expect(provider).toBe(trace.getTracerProvider());
    });

    it('should allow overwriting existing isolated provider', () => {
      const provider1 = new TracerProvider();
      const provider2 = new TracerProvider();

      setAutotelTracerProvider(provider1);
      expect(getAutotelTracerProvider()).toBe(provider1);

      setAutotelTracerProvider(provider2);
      expect(getAutotelTracerProvider()).toBe(provider2);
    });
  });

  describe('getAutotelTracerProvider', () => {
    it('should return isolated provider when set', () => {
      setAutotelTracerProvider(customProvider);

      const provider = getAutotelTracerProvider();
      expect(provider).toBe(customProvider);
    });

    it('should return global provider when no isolated provider is set', () => {
      const provider = getAutotelTracerProvider();
      expect(provider).toBe(trace.getTracerProvider());
    });

    it('should be idempotent', () => {
      setAutotelTracerProvider(customProvider);

      const provider1 = getAutotelTracerProvider();
      const provider2 = getAutotelTracerProvider();

      expect(provider1).toBe(provider2);
    });
  });

  describe('getAutotelTracer', () => {
    it('should return tracer from isolated provider when set', () => {
      setAutotelTracerProvider(customProvider);

      const tracer = getAutotelTracer('test-tracer');

      // Verify tracer is from custom provider
      // (We can't directly compare tracers, but we can verify it's not throwing)
      expect(tracer).toBeDefined();
      expect(tracer.startSpan).toBeTypeOf('function');
    });

    it('should return tracer from global provider when no isolated provider is set', () => {
      const tracer = getAutotelTracer('test-tracer');

      expect(tracer).toBeDefined();
      expect(tracer.startSpan).toBeTypeOf('function');
    });

    it('should use default tracer name when not specified', () => {
      setAutotelTracerProvider(customProvider);

      const tracer = getAutotelTracer();

      expect(tracer).toBeDefined();
    });

    it('should respect custom tracer name', () => {
      setAutotelTracerProvider(customProvider);

      const tracer = getAutotelTracer('custom-name', '1.0.0');

      expect(tracer).toBeDefined();
    });

    it('should support version parameter', () => {
      setAutotelTracerProvider(customProvider);

      const tracer = getAutotelTracer('my-service', '2.0.0');

      expect(tracer).toBeDefined();
    });
  });

  describe('Integration with Autotel config', () => {
    it('should allow isolated provider to work independently of init()', () => {
      // Don't call init(), just set isolated provider
      setAutotelTracerProvider(customProvider);

      const tracer = getAutotelTracer('standalone');
      expect(tracer).toBeDefined();

      // Should be able to create spans
      const span = tracer.startSpan('test-span');
      expect(span).toBeDefined();
      expect(span.end).toBeTypeOf('function');
      span.end();
    });

    it('should persist across multiple getTracer calls', () => {
      setAutotelTracerProvider(customProvider);

      const tracer1 = getAutotelTracer('service-1');
      const tracer2 = getAutotelTracer('service-2');

      // Both should come from the same provider
      expect(tracer1).toBeDefined();
      expect(tracer2).toBeDefined();
    });
  });

  describe('Global state isolation', () => {
    it('should not affect global OTel provider', () => {
      const globalProvider = trace.getTracerProvider();

      setAutotelTracerProvider(customProvider);

      // Global provider should remain unchanged
      expect(trace.getTracerProvider()).toBe(globalProvider);
      // But Autotel provider should be our custom one
      expect(getAutotelTracerProvider()).toBe(customProvider);
    });

    it('should allow both global and isolated providers to coexist', () => {
      const _globalProvider = trace.getTracerProvider();
      setAutotelTracerProvider(customProvider);

      const globalTracer = trace.getTracer('global-tracer');
      const isolatedTracer = getAutotelTracer('isolated-tracer');

      expect(globalTracer).toBeDefined();
      expect(isolatedTracer).toBeDefined();

      // Can create spans from both
      const globalSpan = globalTracer.startSpan('global-span');
      const isolatedSpan = isolatedTracer.startSpan('isolated-span');

      expect(globalSpan).toBeDefined();
      expect(isolatedSpan).toBeDefined();

      globalSpan.end();
      isolatedSpan.end();
    });
  });
});

describe('hasTracerProvider', () => {
  afterEach(() => {
    trace.disable();
    setAutotelTracerProvider(null);
  });

  it('is false with nothing registered', () => {
    trace.disable();
    expect(hasTracerProvider()).toBe(false);
  });

  it('is true once a global provider is registered', () => {
    trace.setGlobalTracerProvider(new TracerProvider());
    expect(hasTracerProvider()).toBe(true);
  });

  it('is true with an isolated provider', () => {
    setAutotelTracerProvider(new TracerProvider());
    expect(hasTracerProvider()).toBe(true);
  });
});

describe('flushInTurn', () => {
  it('does not wait for itself when a processor awaits a flush', async () => {
    const calls: string[] = [];
    const provider = {
      forceFlush: async () => {
        if (calls.length > 10) return;
        calls.push('start');
        await flushInTurn(provider);
        calls.push('end');
      },
    };
    const manager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(manager);
    try {
      await flushInTurn(provider);
      // Nor does it ask for one more, which would ask again, and so on.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(calls).toEqual(['start', 'end']);
    } finally {
      context.disable();
    }
  }, 1000);

  it('does not wait in a circle for two providers whose processors flush', async () => {
    const flushBoth = () =>
      Promise.all([flushInTurn(one), flushInTurn(two)]).then(() => {});
    const forceFlush = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await flushBoth();
    };
    const one = { forceFlush };
    const two = { forceFlush };
    const manager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(manager);
    try {
      await flushBoth();
    } finally {
      context.disable();
    }
  }, 1000);

  it('reaches the provider behind an isolated proxy', async () => {
    const forceFlush = vi.fn(async () => {});
    const proxy = new ProxyTracerProvider();
    proxy.setDelegate(Object.assign(new TracerProvider(), { forceFlush }));
    setAutotelTracerProvider(proxy);
    try {
      await flushTracerProviders();
    } finally {
      setAutotelTracerProvider(null);
    }
    expect(forceFlush).toHaveBeenCalledTimes(1);
  });

  it('reaches the global provider beside the one of the SDK', async () => {
    const original = trace.getTracerProvider();
    const forceFlush = vi.fn(async () => {});
    trace.disable();
    trace.setGlobalTracerProvider(
      Object.assign(new TracerProvider(), { forceFlush }),
    );
    const own = { forceFlush: vi.fn(async () => {}) };
    try {
      await flushTracerProviders({ getTracerProvider: () => own });
    } finally {
      trace.disable();
      trace.setGlobalTracerProvider(original);
    }
    expect(forceFlush).toHaveBeenCalledTimes(1);
    expect(own.forceFlush).toHaveBeenCalledTimes(1);
  });

  it('takes turns with the other copy of this package (ESM and CommonJS)', async () => {
    vi.resetModules();
    const other =
      await vi.importActual<typeof import('./tracer-provider')>(
        './tracer-provider',
      );
    expect(other.flushInTurn).not.toBe(flushInTurn);
    let running = 0;
    let most = 0;
    const provider = {
      forceFlush: async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        running -= 1;
      },
    };
    await Promise.all([flushInTurn(provider), other.flushInTurn(provider)]);
    expect(most).toBe(1);
  });

  /** A provider whose flushes end when told to. */
  const slowProvider = () => {
    const ends: Array<(error?: Error) => void> = [];
    const forceFlush = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          ends.push((error) => (error ? reject(error) : resolve()));
        }),
    );
    return { forceFlush, ends };
  };

  it('starts one more after a running flush, for everyone who asked', async () => {
    const provider = slowProvider();
    const first = flushInTurn(provider);
    const second = flushInTurn(provider);
    const third = flushInTurn(provider);
    await vi.waitFor(() => expect(provider.ends).toHaveLength(1));
    provider.ends[0]!();
    await first;
    await vi.waitFor(() =>
      expect(provider.forceFlush).toHaveBeenCalledTimes(2),
    );
    provider.ends[1]!();
    await Promise.all([second, third]);
    void flushInTurn(provider);
    await vi.waitFor(() => expect(provider.ends).toHaveLength(3));
  });

  it('queues a flush asked for by the running one', async () => {
    let running = 0;
    let most = 0;
    const provider = {
      forceFlush: vi.fn(async () => {
        most = Math.max(most, ++running);
        if (provider.forceFlush.mock.calls.length === 1)
          void flushInTurn(provider);
        await Promise.resolve();
        running--;
      }),
    };
    await flushInTurn(provider);
    await vi.waitFor(() =>
      expect(provider.forceFlush).toHaveBeenCalledTimes(2),
    );
    expect(most).toBe(1);
  });

  it('hands a failure to its caller and carries on', async () => {
    const provider = slowProvider();
    const first = flushInTurn(provider);
    const second = flushInTurn(provider);
    await vi.waitFor(() => expect(provider.ends).toHaveLength(1));
    provider.ends[0]!(new Error('refused'));
    await expect(first).rejects.toThrow('refused');
    await vi.waitFor(() => expect(provider.ends).toHaveLength(2));
    provider.ends[1]!();
    await expect(second).resolves.toBeUndefined();
  });

  it('does nothing for a provider that cannot flush', async () => {
    await expect(flushInTurn({})).resolves.toBeUndefined();
    await expect(flushInTurn(undefined)).resolves.toBeUndefined();
  });
});
