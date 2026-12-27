/**
 * Vercel AI SDK decision models (`experimental_decide`, e.g. TypeSafe Jev).
 *
 * {@link wrapDecisionModel} traces at the model boundary: each `doDecide` becomes a
 * `decide {model}` span carrying `gen_ai.*` request, response, usage and cost
 * attributes, plus one `gen_ai.evaluation.result` event per answer.
 */

import { type EstimateCostOptions } from './cost.js';
import { recordEvaluationResult } from './events.js';
import { normalizeAiSdkProvider } from './ai-sdk-bridge.js';
import type { GenAiAttributeMap } from './attributes.js';
import { recordGenAiResponse, recordGenAiUsage, traceGenAI } from './trace.js';
import { claimDecision } from './traced-decisions.js';

/** `gen_ai.operation.name` for a decision call; not yet in the semconv registry. */
export const GEN_AI_OPERATION_DECIDE = 'decide';

/** One answer from `DecisionModelV4Result.answers`, in the shape the AI SDK returns. */
export type AiSdkDecisionAnswer =
  | { type: 'choice'; choice: string; probabilities?: Record<string, number> }
  | { type: 'score'; score: number; probabilities?: Record<string, number> }
  | { type: 'boolean'; probability: number }
  | {
      type: 'box';
      box: { top: number; bottom: number; left: number; right: number };
    }
  /** The model declined this question. Valid for any question type. */
  | { type: 'refusal' };

type JsonValue =
  | null
  | string
  | number
  | boolean
  | JsonValue[]
  | { [key: string]: JsonValue | undefined };

/** What the model reads. The AI SDK's `decide` builds these parts from its `state`. */
export type AiSdkDecisionState = readonly (
  { type: 'text'; text: string } | { type: 'json'; value: JsonValue }
)[];

/** A question as `DecisionModelV4` receives it. */
export type AiSdkDecisionQuestion =
  | {
      type: 'boolean';
      instructions: string;
      criteria?: { true?: string; false?: string };
    }
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | { type: 'score'; instructions: string; criteria: readonly string[] };

/** The parts of `DecisionModelV4CallOptions` this package sends. */
export interface AiSdkDecisionCall {
  state: AiSdkDecisionState;
  questions: Record<string, AiSdkDecisionQuestion>;
  abortSignal?: AbortSignal;
}

/** The parts of `DecisionModelV4Result` this module reads. */
export interface AiSdkDecisionResult {
  answers: Record<string, AiSdkDecisionAnswer>;
  usage?: { inputTokens?: number; outputTokens?: number };
  response?: { id?: string; modelId?: string };
}

/** The parts of `DecisionModelV4` this module needs; structural so `ai` is not a dependency. */
export interface AiSdkDecisionModel {
  readonly provider: string;
  readonly modelId: string;
  doDecide(options: AiSdkDecisionCall): PromiseLike<AiSdkDecisionResult>;
}

export interface WrapDecisionModelOptions {
  /** Pricing lookup for `gen_ai.usage.cost.usd`; `recordCost: false` skips it. */
  cost?: EstimateCostOptions & { recordCost?: boolean };
  /** Extra attributes for every decision span. */
  attributes?: GenAiAttributeMap;
  /** Record `gen_ai.client.*` metrics alongside the span (default on). */
  metrics?: boolean;
  /**
   * Per-question P(true) cutoffs for boolean answers. When a threshold is set
   * for an answer's name, `gen_ai.evaluation.score.label` becomes `yes` or `no`.
   */
  booleanThresholds?: Record<string, number>;
}

export interface EvaluationScoreOptions {
  /** Question id; used with {@link WrapDecisionModelOptions.booleanThresholds}. */
  name?: string;
  booleanThresholds?: Record<string, number>;
}

/** The score fields of one `gen_ai.evaluation.result` event. */
export interface EvaluationScore {
  scoreValue?: number;
  scoreLabel?: string;
}

/** Score value and label for the `gen_ai.evaluation.result` event of one answer. */
export function evaluationScore(
  answer: AiSdkDecisionAnswer,
  options: EvaluationScoreOptions = {},
): EvaluationScore {
  switch (answer.type) {
    case 'choice': {
      return {
        scoreLabel: answer.choice,
        scoreValue: answer.probabilities?.[answer.choice],
      };
    }
    case 'score': {
      return { scoreValue: answer.score };
    }
    case 'refusal': {
      return { scoreLabel: 'refusal' };
    }
    case 'box': {
      return {};
    }
    case 'boolean': {
      const threshold =
        options.name === undefined
          ? undefined
          : options.booleanThresholds?.[options.name];
      const score: EvaluationScore = { scoreValue: answer.probability };
      if (threshold !== undefined)
        score.scoreLabel = answer.probability >= threshold ? 'yes' : 'no';
      return score;
    }
  }
}

/**
 * Wrap an AI SDK decision model so each call is traced. Returns a model with
 * the same contract, so it drops into `experimental_decide({ model })`.
 *
 * @example
 * ```ts
 * const model = wrapDecisionModel(typeSafeAi.decisionModel('jev-latest'));
 * const { answers } = await experimental_decide({ model, state, questions });
 * ```
 */
export function wrapDecisionModel<M extends AiSdkDecisionModel>(
  model: M,
  options: WrapDecisionModelOptions = {},
): M {
  return traceDecisionModel(model, options, (call) =>
    claimDecision(model, call),
  );
}

/** `wrapDecisionModel` for a caller of `doDecide`, which no AI SDK observer hears. */
export function traceDecisionModel<M extends AiSdkDecisionModel>(
  model: M,
  options: WrapDecisionModelOptions = {},
  onCall?: (call: AiSdkDecisionCall) => void,
): M {
  type Call = Parameters<M['doDecide']>[0];
  type Result = Awaited<ReturnType<M['doDecide']>>;
  const traced = traceGenAI({
    operation: GEN_AI_OPERATION_DECIDE,
    provider: normalizeAiSdkProvider(model.provider),
    model: model.modelId,
    attributes: options.attributes,
    metrics: options.metrics,
  })((ctx) => async (call: Call): Promise<Result> => {
    onCall?.(call);
    // SAFETY: Result is by definition what this model's doDecide resolves to.
    const result = (await model.doDecide(call)) as Result;
    const seen: AiSdkDecisionResult = result;
    recordGenAiResponse(ctx, {
      model: seen.response?.modelId,
      id: seen.response?.id,
    });
    if (seen.usage) {
      recordGenAiUsage(ctx, model.modelId, seen.usage, options.cost);
    }
    for (const [name, answer] of Object.entries(seen.answers)) {
      recordEvaluationResult(ctx, {
        name,
        ...evaluationScore(answer, {
          name,
          booleanThresholds: options.booleanThresholds,
        }),
        responseId: seen.response?.id,
      });
    }
    return result;
  });
  // Copy rather than spread: provider models may keep the contract fields on
  // the prototype, and the closure above holds the original for the call.
  // SAFETY: the copy inherits everything from `model` and overrides doDecide
  // with a wrapper of the same signature.
  return Object.create(model, {
    doDecide: { value: traced, enumerable: true },
  }) as M;
}
