/**
 * Tracks whether an OpenTelemetry Context runs inside an in-process agent
 * invocation, so only the outermost one carries
 * `gen_ai.agent.invocation.root`. The key is a global symbol, so every copy of
 * this package, and any instrumentation using the same description, shares it.
 */

import { createContextKey, type Context } from '@opentelemetry/api';
import type { GenAiOperationFamily } from './semconv.js';

const ACTIVE_AGENT_INVOCATION = createContextKey('gen_ai.agent.invocation');

/** Whether `context` reports an active in-process agent invocation. */
export function hasActiveAgentInvocation(context: Context): boolean {
  return context.getValue(ACTIVE_AGENT_INVOCATION) === true;
}

/** `context` marked as running inside an agent invocation. */
export function withActiveAgentInvocation(context: Context): Context {
  return context.setValue(ACTIVE_AGENT_INVOCATION, true);
}

const METRICS_OWNER = createContextKey('autotel-genai.metrics.owner');

/**
 * `context` marked as running inside a `traceGenAI` call that records the
 * metrics of this operation family, so an observer span for the same model
 * call inside it leaves them alone rather than counting the call twice.
 */
export function withGenAiMetricsOwner(
  context: Context,
  family: GenAiOperationFamily,
): Context {
  return context.setValue(METRICS_OWNER, family);
}

/** Whether a `traceGenAI` call around `context` already records `family`. */
export function genAiMetricsOwned(
  context: Context,
  family: GenAiOperationFamily,
): boolean {
  return context.getValue(METRICS_OWNER) === family;
}
