/** Edge tracing runtime, backed by `autotel-edge`. */
import type { Attributes } from '@opentelemetry/api';
import { getEdgeSubscribers } from 'autotel-edge/events';

export { withTracing, SpanKind, type TraceContext } from 'autotel-edge';

/**
 * `track()` over the active config's subscribers. Awaited: there is no
 * ExecutionContext here to hand a background send to, and a Worker drops
 * unfinished work once it has answered.
 */
export async function track(
  name: string,
  attributes: Attributes,
): Promise<void> {
  await getEdgeSubscribers()?.trackEvent(name, attributes, {
    delivery: 'await',
  });
}

/** Nothing is queued here: `track` above has already delivered. */
export async function flushRootTelemetry(_options?: {
  withinRateLimit?: boolean;
}): Promise<void> {}
