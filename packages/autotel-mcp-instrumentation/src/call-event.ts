/**
 * The analytics event of the request now being served. The request-level
 * wrapper (analytics.ts) opens one and sends it; whatever runs inside adds
 * what only it knows. Carried in the OTel context, like the task facts.
 */
import {
  context,
  createContextKey,
  type Attributes,
  type Context,
} from '@opentelemetry/api';
import type { TaskFacts } from './task-handles';
import type { UnknownRecord } from './values.js';

export interface CallEvent {
  /** What the call told its span, except captured payloads. */
  attributes: Attributes;
  task?: TaskFacts;
  /** The agent's arguments, less the parameters we added to ask for. */
  arguments?: UnknownRecord;
  /** What the SDK answered, before we added the agent's handle to it. */
  result?: unknown;
  /** What the handler threw; the SDK turns a tool's error into a result. */
  error?: unknown;
  /** A traced handler is running: one it calls must not write here. */
  recording?: boolean;
  /** The context the handler's span was active in. */
  context?: Context;
}

const CALL_EVENT = createContextKey('autotel-mcp-instrumentation.call-event');

export function currentCall(): CallEvent | undefined {
  // SAFETY: only withCall writes this key, always with a CallEvent.
  return context.active().getValue(CALL_EVENT) as CallEvent | undefined;
}

export function withCall<R>(call: CallEvent, run: () => R): R {
  return context.with(context.active().setValue(CALL_EVENT, call), run);
}
