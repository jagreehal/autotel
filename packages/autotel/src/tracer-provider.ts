/**
 * Isolated tracer provider support for Autotel
 *
 * Allows Autotel to use a separate TracerProvider instance, avoiding conflicts
 * with other OpenTelemetry instrumentation in the application.
 *
 * **Use Case:** Library authors who want to use Autotel without interfering
 * with the application's global OpenTelemetry setup.
 *
 * **Limitation:** While this isolates span processing and export, OpenTelemetry
 * context (trace IDs, parent spans) is still shared globally. Spans created with
 * the isolated provider may inherit trace context from global spans.
 */

import {
  context,
  createContextKey,
  ProxyTracerProvider,
  trace,
} from '@opentelemetry/api';
import type { TracerProvider } from '@opentelemetry/api';
import { asFunction, isFunction, readProperty } from './values';
import { PreciseStartTracer } from './precise-start';

/**
 * Symbol for storing isolated tracer provider in global scope
 * Using Symbol.for() ensures the same symbol across module boundaries
 */
const AUTOTEL_GLOBAL_SYMBOL = Symbol.for('autotel');

/**
 * Global state for Autotel
 */
type AutotelGlobalState = {
  isolatedTracerProvider: TracerProvider | null;
};

/**
 * Create initial state
 */
function createState(): AutotelGlobalState {
  return {
    isolatedTracerProvider: null,
  };
}

/**
 * Extend globalThis to include our symbol
 */
interface GlobalThis {
  [AUTOTEL_GLOBAL_SYMBOL]?: AutotelGlobalState;
}

/**
 * Get the global state, creating it if it doesn't exist
 * Handles edge cases like missing globalThis
 */
function getGlobalState(): AutotelGlobalState {
  const initialState = createState();

  try {
    // SAFETY: the symbol slot is this module's own, defined below on whatever
    // globalThis a runtime provides. A runtime without one throws on the read,
    // which the catch below turns into the fallback state.
    const g = globalThis as typeof globalThis & GlobalThis;

    if (!g[AUTOTEL_GLOBAL_SYMBOL]) {
      Object.defineProperty(g, AUTOTEL_GLOBAL_SYMBOL, {
        value: initialState,
        writable: false, // Lock the slot (not the contents)
        configurable: false,
        enumerable: false,
      });
    }

    return g[AUTOTEL_GLOBAL_SYMBOL]!;
  } catch (error) {
    if (error instanceof Error) {
      console.error(
        `[autotel] Failed to access global state: ${error.message}`,
      );
    } else {
      console.error(
        `[autotel] Failed to access global state: ${String(error)}`,
      );
    }

    return initialState;
  }
}

/**
 * Sets an isolated TracerProvider for Autotel tracing operations.
 *
 * This allows Autotel to use its own TracerProvider instance, separate from
 * the global OpenTelemetry TracerProvider. This is useful for avoiding conflicts
 * with other OpenTelemetry instrumentation in the application.
 *
 * **Limitation: Span Context Sharing**
 *
 * While this function isolates span processing and export, it does NOT provide
 * complete trace isolation. OpenTelemetry context (trace IDs, parent spans) is
 * still shared between the global and isolated providers. This means:
 *
 * - Spans created with the isolated provider inherit trace IDs from global spans
 * - Spans created with the isolated provider inherit parent relationships from global spans
 * - This can result in spans from different providers being part of the same logical trace
 *
 * **Why this happens:**
 * OpenTelemetry uses a global context propagation mechanism that operates at the
 * JavaScript runtime level, independent of individual TracerProvider instances.
 * The context (containing trace ID, span ID) flows through async boundaries and
 * is inherited by all spans created within that context, regardless of which
 * TracerProvider creates them.
 *
 * **When to use this:**
 * - Library code that ships with embedded Autotel
 * - SDKs that want observability without requiring users to set up OpenTelemetry
 * - Applications that need separate span processing for different subsystems
 * - Testing scenarios where you want to isolate trace collection
 *
 * @param provider - The TracerProvider instance to use, or null to clear the isolated provider
 *
 * @example Library with embedded Autotel
 * ```typescript
 * import { TracerProvider as SdkTracerProvider } from '@opentelemetry/sdk-trace'
 * import { BatchSpanProcessor } from '@opentelemetry/sdk-trace'
 * import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
 * import { setAutolem

etryTracerProvider } from 'autotel/tracer-provider'
 *
 * // Create provider with span processors in constructor
 * const exporter = new OTLPTraceExporter({
 *   url: 'https://your-backend.com/v1/traces'
 * })
 *
 * const provider = new SdkTracerProvider({
 *   spanProcessors: [new BatchSpanProcessor({ exporter })],
 * })
 *
 * // Set as Autotel's isolated provider (doesn't call provider.register())
 * setAutotelTracerProvider(provider)
 *
 * // Now all Autotel trace() calls use this provider
 * // But won't interfere with the application's global OpenTelemetry setup
 * ```
 *
 * @example Testing with isolated provider
 * ```typescript
 * import { TracerProvider as SdkTracerProvider } from '@opentelemetry/sdk-trace'
 * import { InMemorySpanExporter } from '@opentelemetry/sdk-trace'
 * import { setAutotelTracerProvider } from 'autotel/tracer-provider'
 *
 * // Test setup
 * const exporter = new InMemorySpanExporter()
 * const provider = new SdkTracerProvider({
 *   spanProcessors: [new SimpleSpanProcessor({ exporter })],
 * })
 *
 * setAutotelTracerProvider(provider)
 *
 * // Run tests...
 * const spans = exporter.getFinishedSpans()
 *
 * // Cleanup
 * setAutotelTracerProvider(null)
 * ```
 *
 * @example Multiple subsystems with different exporters
 * ```typescript
 * import { TracerProvider as SdkTracerProvider } from '@opentelemetry/sdk-trace'
 * import { setAutotelTracerProvider } from 'autotel/tracer-provider'
 *
 * // Payment subsystem - send to payment team's backend
 * const paymentProvider = new SdkTracerProvider({
 *   spanProcessors: [
 *     new BatchSpanProcessor({
 *       exporter: new OTLPTraceExporter({ url: 'https://payment-team-backend.com/v1/traces' }),
 *     }),
 *   ],
 * })
 *
 * // In payment module initialization
 * setAutotelTracerProvider(paymentProvider)
 * ```
 *
 * @public
 */
export function setAutotelTracerProvider(
  provider: TracerProvider | null,
): void {
  getGlobalState().isolatedTracerProvider = provider;
}

/**
 * Gets the TracerProvider for Autotel tracing operations.
 *
 * Returns the isolated TracerProvider if one has been set via setAutotelTracerProvider(),
 * otherwise falls back to the global OpenTelemetry TracerProvider.
 *
 * This function is used internally by Autotel's trace functions. Most users
 * will not need to call this directly.
 *
 * @returns The TracerProvider instance to use for Autotel tracing
 *
 * @example Getting the current provider
 * ```typescript
 * import { getAutotelTracerProvider } from 'autotel/tracer-provider'
 *
 * const provider = getAutotelTracerProvider()
 * const tracer = provider.getTracer('my-service', '1.0.0')
 * ```
 *
 * @example Checking if isolated provider is active
 * ```typescript
 * import { getAutotelTracerProvider, setAutotelTracerProvider } from 'autotel/tracer-provider'
 * import { trace } from '@opentelemetry/api'
 *
 * const currentProvider = getAutotelTracerProvider()
 * const globalProvider = trace.getTracerProvider()
 *
 * if (currentProvider === globalProvider) {
 *   console.log('Using global provider')
 * } else {
 *   console.log('Using isolated provider')
 * }
 * ```
 *
 * @public
 */
export function getAutotelTracerProvider(): TracerProvider {
  const { isolatedTracerProvider } = getGlobalState();

  if (isolatedTracerProvider) return isolatedTracerProvider;

  return trace.getTracerProvider();
}

/** The API's no-op provider: what an empty proxy delegates to. */
const NOOP_TRACER_PROVIDER = new ProxyTracerProvider().getDelegate();

/**
 * True when something could record a span: an isolated provider set via
 * setAutotelTracerProvider(), or a real provider registered globally (by
 * autotel's init() or plain OpenTelemetry).
 *
 * The global provider is always a ProxyTracerProvider; it delegates to the
 * API's no-op singleton until a provider is registered, so compare by identity
 * (minifier-safe, unlike constructor names). A proxy from another copy of
 * @opentelemetry/api only appears once something registered, so it counts.
 */
export function hasTracerProvider(): boolean {
  if (getGlobalState().isolatedTracerProvider) return true;
  const provider = trace.getTracerProvider();
  const getDelegate = asFunction(readProperty(provider, 'getDelegate'));
  if (!getDelegate) return true;
  return getDelegate.call(provider) !== NOOP_TRACER_PROVIDER;
}

/** A tracer provider that can be force-flushed (SDK providers implement this). */
interface ForceFlushable {
  forceFlush(): Promise<void>;
}

/** The candidate if it can be force-flushed, or undefined. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decodes a provider of any SDK version; the forceFlush probe is the parse.
function asForceFlushable(value: unknown): ForceFlushable | undefined {
  // SAFETY: the only member this promises is the forceFlush just found on the
  // value. Everything else a real provider carries is read through OTel's own
  // types, not through this one.
  return isFunction(readProperty(value, 'forceFlush'))
    ? (value as ForceFlushable)
    : undefined;
}

/**
 * Resolve a tracer provider that can be `forceFlush()`ed, so `flush()` and
 * flush-on-shutdown actually export pending spans.
 *
 * `NodeSDK.getTracerProvider()` returns `undefined` on `@opentelemetry/sdk-node`
 * 0.220+ (OpenTelemetry 2.x), so code that force-flushes only via the SDK
 * handle silently exports nothing. This falls back to the globally registered
 * provider and unwraps the API's `ProxyTracerProvider` to reach the real
 * delegate, which is where `forceFlush` actually lives.
 *
 * @param sdk - Optional NodeSDK handle to try first.
 * @returns Something with `forceFlush()`, or `undefined` if none is registered.
 */
export function getForceFlushableProvider(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A NodeSDK handle whose shape varies by sdk-node version; only getTracerProvider is probed.
  sdk?: unknown,
): ForceFlushable | undefined {
  // sdk-node dropped getTracerProvider() in 0.220, so an SDK handle either has
  // one or it does not; both are read the same way.
  const fromSdk = asFunction(readProperty(sdk, 'getTracerProvider'));
  return (
    asForceFlushable(fromSdk?.call(sdk)) ??
    flushableBehind(trace.getTracerProvider())
  );
}

/**
 * A provider that can be flushed, or the one behind it: the API hands back a
 * ProxyTracerProvider, and the real one sits behind its getDelegate().
 */
function flushableBehind(
  provider: TracerProvider | null,
): ForceFlushable | undefined {
  const getDelegate = asFunction(readProperty(provider, 'getDelegate'));
  return (
    asForceFlushable(provider) ?? asForceFlushable(getDelegate?.call(provider))
  );
}

interface Flushing {
  isOver?: true;
  /** Settles when the running flush does. */
  over: Promise<void>;
  /** The one flush that starts after it, for everyone who asked meanwhile. */
  next?: Promise<void>;
}

const FLUSHING_SYMBOL = Symbol.for('autotel.flushing');
/** Holds the flush the code runs in. */
const FLUSHING = createContextKey('autotel.flushing');

/** One for the ESM and the CommonJS copy of this package: both flush the global provider. */
function flushesRunning(): WeakMap<ForceFlushable, Flushing> {
  // SAFETY: the slot is this module's own, and only the line below fills it.
  const shared = globalThis as {
    [FLUSHING_SYMBOL]?: WeakMap<ForceFlushable, Flushing>;
  };
  return (shared[FLUSHING_SYMBOL] ??= new WeakMap());
}

/**
 * `forceFlush()` a tracer, logger or meter provider, never beside a flush of
 * the same one that is still running: an exporter at its concurrency limit
 * rejects a batch the processor has already let go of. There is no limit on the
 * wait: processors and exporters have their own, and `flush()` bounds its
 * caller's. Does nothing for a provider without `forceFlush`.
 * An export that a batch processor starts by its own timer is not waited for.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- The API types providers without forceFlush, which an SDK adds; the probe is the parse.
export async function flushInTurn(provider: unknown): Promise<void> {
  const target = asForceFlushable(provider);
  if (!target) return;
  const running = flushesRunning().get(target);
  if (!running) return startFlush(target);
  // Asked by a processor that is being flushed itself: it would wait for its own
  // flush, or for one that waits for it, or start one after another.
  if (isWithinFlush()) return;
  running.next ??= running.over.then(() => startFlush(target));
  return running.next;
}

/** Whether a provider that is being flushed runs this code. */
export function isWithinFlush(): boolean {
  // SAFETY: only startFlush writes the key. What outlives a flush, such as a
  // timer it started, still has its context: hence `isOver`.
  const flushing = context.active().getValue(FLUSHING) as Flushing | undefined;
  return flushing !== undefined && !flushing.isOver;
}

function startFlush(target: ForceFlushable): Promise<void> {
  // Not called before it is on record: a processor may ask for a flush itself.
  const flushed = Promise.resolve().then(() =>
    context.with(context.active().setValue(FLUSHING, state), () =>
      target.forceFlush(),
    ),
  );
  const over = flushed
    .catch(() => {})
    .then(() => {
      state.isOver = true;
      if (!state.next) flushesRunning().delete(target);
    });
  const state: Flushing = { over };
  flushesRunning().set(target, state);
  return flushed;
}

/**
 * Flush the provider autotel's spans go to, when it is an isolated one, and the
 * SDK's or the global one, where instrumentations send theirs.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- As getForceFlushableProvider, which reads it.
export async function flushTracerProviders(sdk?: unknown): Promise<void> {
  const providers = new Set([
    flushableBehind(getGlobalState().isolatedTracerProvider),
    getForceFlushableProvider(sdk),
    // An `sdkFactory` may hand back another than it registered.
    flushableBehind(trace.getTracerProvider()),
  ]);
  const flushed = await Promise.allSettled(
    [...providers].map((provider) => flushInTurn(provider)),
  );
  for (const result of flushed)
    if (result.status === 'rejected') throw result.reason;
}

/**
 * Gets the OpenTelemetry tracer instance for Autotel.
 *
 * This function returns a tracer specifically configured for Autotel
 * with the correct tracer name and version. Used internally by all
 * Autotel tracing functions to ensure consistent trace creation.
 *
 * Uses the isolated provider if set, otherwise uses the global provider.
 *
 * @param name - Tracer name (default: 'autotel')
 * @param version - Optional version string
 * @returns The Autotel OpenTelemetry tracer instance
 *
 * @example Basic usage
 * ```typescript
 * import { getAutotelTracer } from 'autotel/tracer-provider'
 *
 * const tracer = getAutotelTracer()
 * const span = tracer.startSpan('my-operation')
 * // ... use span
 * span.end()
 * ```
 *
 * @example Custom tracer name
 * ```typescript
 * import { getAutotelTracer } from 'autotel/tracer-provider'
 *
 * const tracer = getAutotelTracer('my-library', '2.1.0')
 * ```
 *
 * @public
 */
export function getAutotelTracer(name = 'autotel', version?: string) {
  return new PreciseStartTracer(
    getAutotelTracerProvider().getTracer(name, version),
  );
}
