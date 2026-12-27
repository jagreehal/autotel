/**
 * One span per decision call when an AI SDK observer and `wrapDecisionModel`
 * both hear about it. The observer opens a record as the call starts, the
 * wrapper claims it from inside the call, and the observer then records only
 * unclaimed ones.
 */

import type { AiSdkDecisionCall } from './ai-sdk-decide.js';

interface DecisionModelId {
  provider?: string | undefined;
  modelId?: string | undefined;
}

export interface ObservedDecision extends DecisionModelId {
  /**
   * The model's own `state`, which identifies the call. Absent when the
   * observer hears about the call before the SDK has prepared it.
   */
  state?: object | undefined;
  /** The object the SDK also hands the model. */
  questions?: object | undefined;
  /** `false` when the caller hid `state` and `questions`. */
  recordInputs?: boolean | undefined;
}

export interface OpenDecision {
  readonly call: ObservedDecision;
  readonly startTime: number;
  /** The state of the wrapped call that claimed this one. A retry has the same. */
  claimedBy?: object;
}

/** Calls remembered at once, so ones that never finish cannot pile up. */
const MAX_OPEN = 1000;
const open = new Set<OpenDecision>();

export function openDecision({
  provider,
  modelId,
  state,
  questions,
  recordInputs,
}: ObservedDecision): OpenDecision {
  const decision: OpenDecision = {
    call: { provider, modelId, state, questions, recordInputs },
    startTime: Date.now(),
  };
  open.add(decision);
  if (open.size > MAX_OPEN) {
    const [oldest] = open;
    if (oldest) open.delete(oldest);
  }
  return decision;
}

function mayBe(
  { call }: OpenDecision,
  model: DecisionModelId,
  { state, questions }: AiSdkDecisionCall,
): boolean {
  if (call.provider !== model.provider || call.modelId !== model.modelId)
    return false;
  if (call.recordInputs === false) return true;
  return call.state ? call.state === state : call.questions === questions;
}

/**
 * Claim the record of a wrapped call. When several fit, the newest is taken:
 * the SDK reaches the model right after it announces the call.
 */
export function claimDecision(
  model: DecisionModelId,
  call: AiSdkDecisionCall,
): void {
  const candidates = [...open].filter((decision) =>
    mayBe(decision, model, call),
  );
  if (candidates.some(({ claimedBy }) => claimedBy === call.state)) return;
  const unclaimed = candidates.filter(
    ({ claimedBy }) => claimedBy === undefined,
  );
  const claimed =
    unclaimed.find((decision) => decision.call.state === call.state) ??
    unclaimed.at(-1);
  if (claimed) claimed.claimedBy = call.state;
}

/** Whether the finished `decision` still needs a span. */
export function closeDecision(decision: OpenDecision): boolean {
  open.delete(decision);
  return decision.claimedBy === undefined;
}
