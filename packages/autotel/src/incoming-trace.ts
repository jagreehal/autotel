/**
 * Starts every incoming request's trace afresh, for a service no trusted
 * gateway sits in front of.
 *
 * `@opentelemetry/instrumentation-http` continues whatever `traceparent` a
 * request carries. From a public client that lets any caller pick the trace id
 * its request lands in (and with it the sampling decision), hide a request
 * inside someone else's trace, or set `baggage` a `BaggageSpanProcessor`
 * copies onto spans. A gateway that drops the client's headers and starts the
 * trace itself (Kong's opentelemetry plugin) makes them trustworthy again.
 *
 * The instrumentation offers no switch for this, so the headers are deleted
 * in `startIncomingSpanHook`, the one hook it calls before it reads them.
 * Handlers no longer see them either.
 */

import type { IncomingMessage } from 'node:http';
import type { InstrumentationOptions } from './auto-instrumentations';
import type { AutotelSdkOptions } from './sdk';
import { asFunction } from './values';

const HTTP = '@opentelemetry/instrumentation-http';

/** The W3C headers that would make a caller's trace this request's parent. */
export const TRACE_CONTEXT_HEADERS = [
  'traceparent',
  'tracestate',
  'baggage',
] as const;

type StartIncomingSpanHook = (request: IncomingMessage) => object | undefined;

/** Hooks already wrapped, so applying this twice is a no-op. */
const wrapped = new WeakSet<StartIncomingSpanHook>();

/** Deletes the request's trace context headers. */
export function dropIncomingTraceContext(request: IncomingMessage): void {
  for (const header of TRACE_CONTEXT_HEADERS) {
    Reflect.deleteProperty(request.headers, header);
  }
}

/**
 * An http instrumentation config whose `startIncomingSpanHook` drops the
 * trace context headers first, then runs the caller's own hook.
 */
export function withUntrustedIncomingTrace(
  config: InstrumentationOptions,
): InstrumentationOptions {
  // SAFETY: the instrumentation types its own hook option this way.
  const callerHook = asFunction(config.startIncomingSpanHook) as
    StartIncomingSpanHook | undefined;
  if (callerHook && wrapped.has(callerHook)) return config;
  const hook: StartIncomingSpanHook = (request) => {
    dropIncomingTraceContext(request);
    return callerHook?.(request) ?? {};
  };
  wrapped.add(hook);
  return { ...config, startIncomingSpanHook: hook };
}

/**
 * Applies {@link withUntrustedIncomingTrace} to every http instrumentation in
 * the list, hand-built or loaded by autotel. It reads its config per request,
 * so changing it after construction takes effect.
 */
export function distrustIncomingTrace(
  instrumentations: AutotelSdkOptions['instrumentations'],
): void {
  for (const instrumentation of (instrumentations ?? []).flat()) {
    if (instrumentation.instrumentationName !== HTTP) continue;
    instrumentation.setConfig(
      withUntrustedIncomingTrace({ ...instrumentation.getConfig() }),
    );
  }
}
