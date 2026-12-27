/** AI SDK `decide` calls, for both the registered and the channel observer. */

import {
  evaluationScore,
  GEN_AI_OPERATION_DECIDE,
  type AiSdkDecisionAnswer,
} from '../ai-sdk-decide.js';
import { closeDecision, type OpenDecision } from '../traced-decisions.js';
import { readProperty } from '../values.js';
import {
  normalizeProvider,
  toTokenUsage,
  type AiSdkUsageFields,
} from './ai-sdk-fields.js';
import type { GenAiObserver } from './types.js';

export interface DecisionOutcome {
  answers?: Record<string, AiSdkDecisionAnswer> | undefined;
  usage?: AiSdkUsageFields | undefined;
  response?:
    { id?: string | undefined; modelId?: string | undefined } | undefined;
}

export interface FinishedDecision {
  id: string;
  parentId?: string;
  decision: OpenDecision;
  outcome?: DecisionOutcome;
  error?: unknown;
}

/** The answers behind a refusal, which the SDK throws and the model returned. */
function refusedAnswers({
  error,
}: FinishedDecision): DecisionOutcome['answers'] {
  if (readProperty(error, 'name') !== 'AI_DecisionRefusalError') return;
  const ids = readProperty(error, 'questionIds');
  if (!Array.isArray(ids)) return;
  return Object.fromEntries(ids.map((id) => [id, { type: 'refusal' }]));
}

/**
 * Record a finished decision as one `decide {model}` span. The span opens here,
 * backdated, because `wrapDecisionModel` may claim the call until it ends.
 */
export function recordDecision(
  observe: GenAiObserver,
  finished: FinishedDecision,
): void {
  const { id, decision, outcome } = finished;
  if (!closeDecision(decision)) return;
  const { call, startTime } = decision;
  const refused = refusedAnswers(finished);
  observe({
    type: 'chat.start',
    id,
    parentId: finished.parentId,
    startTime,
    request: {
      operation: GEN_AI_OPERATION_DECIDE,
      provider: normalizeProvider(call.provider),
      model: call.modelId,
    },
  });
  observe({
    type: 'chat.end',
    id,
    response: {
      model: outcome?.response?.modelId,
      id: outcome?.response?.id,
    },
    usage: toTokenUsage(outcome?.usage),
    costModel: call.modelId,
    evaluations: Object.entries(refused ?? outcome?.answers ?? {}).map(
      ([name, answer]) => ({
        name,
        ...evaluationScore(answer),
        responseId: outcome?.response?.id,
      }),
    ),
    error: refused ? undefined : finished.error,
  });
}
