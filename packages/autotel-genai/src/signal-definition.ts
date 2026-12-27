/** What a signal is: its question, its predicate and the verdict it yields. */

import type {
  AiSdkDecisionAnswer,
  AiSdkDecisionQuestion,
} from './ai-sdk-decide.js';
import { isFunction } from './values.js';

/** Answers a signal's question can get: it asks no `box`, and a refusal is no verdict. */
export type SignalAnswer = Exclude<
  AiSdkDecisionAnswer,
  { type: 'box' | 'refusal' }
>;

/** What a signal sees: the request span's attributes plus a few typed fields. */
export interface SignalInput extends Record<string, unknown> {
  /** Span name, e.g. `POST /api/checkout`. */
  name: string;
  /** `http.response.status_code` when present. */
  status?: number;
  /** True when the span ended with an error status. */
  error: boolean;
  durationMs: number;
}

/** Answer to a yes/no question. `confidence` is the probability of `value`. */
export interface BooleanVerdict {
  value: boolean;
  confidence: number;
}

/** Answer to a pick-one question; `confidence` when the model returns a distribution. */
export interface ChoiceVerdict<TOption extends string = string> {
  value: TOption;
  confidence?: number;
}

/** Answer to a rubric question; `score` is the weighted position between levels. */
export interface ScoreVerdict<TLevel extends string = string> {
  value: TLevel;
  score: number;
  confidence?: number;
}

export type Verdict = BooleanVerdict | ChoiceVerdict | ScoreVerdict;

interface SignalBase<TVerdict extends Verdict> {
  /** Attribute name under `signals.`: letters, digits, `_` and `-`. */
  name: string;
  /** Cheap predicate; no model call when it returns false. Required with `keep`. */
  when?: (event: SignalInput) => boolean;
  /** The question, in plain English. */
  ask: string;
  /** Keep the request past tail sampling when it returns true. Promote only. */
  keep?: (verdict: TVerdict) => boolean;
  /** Reuse a verdict across requests with the same key. `undefined` skips the cache. */
  cacheKey?: (event: SignalInput) => string | undefined;
}

export interface BooleanSignalInput extends Omit<
  SignalBase<BooleanVerdict>,
  'keep'
> {
  /**
   * Keep the request past tail sampling. A number keeps it when the answer is
   * yes with a confidence above that number: `keep: 0.8` is
   * `keep: (v) => v.value && v.confidence > 0.8`.
   */
  keep?: ((verdict: BooleanVerdict) => boolean) | number;
  criteria?: { true?: string; false?: string };
}

export interface ChoiceSignalInput<TOption extends string> extends SignalBase<
  ChoiceVerdict<TOption>
> {
  /** Options, each with the description the model matches against. */
  choice: Record<TOption, string>;
}

export interface ScoreSignalInput<TLevel extends string> extends SignalBase<
  ScoreVerdict<TLevel>
> {
  /** Ordered levels, lowest first. */
  score: readonly [TLevel, TLevel, ...TLevel[]];
}

/** A validated signal. Create with {@link defineSignal}. */
export interface Signal {
  name: string;
  question: AiSdkDecisionQuestion;
  when?: (event: SignalInput) => boolean;
  keep?: (verdict: Verdict) => boolean;
  cacheKey?: (event: SignalInput) => string | undefined;
}

export interface DefineSignal {
  <TOption extends string>(signal: ChoiceSignalInput<TOption>): Signal;
  <TLevel extends string>(signal: ScoreSignalInput<TLevel>): Signal;
  (signal: BooleanSignalInput): Signal;
}

const NAME_PATTERN = /^[a-z][\w-]*$/i;

/**
 * Declare a signal. `ask` alone is yes/no, `ask` + `choice` picks one option,
 * `ask` + `score` places the request on a rubric.
 */
export const defineSignal: DefineSignal = (
  signal:
    BooleanSignalInput | ChoiceSignalInput<string> | ScoreSignalInput<string>,
): Signal => {
  const fail = (why: string) => {
    throw new Error(`[autotel-genai/signals] signal "${signal.name}" ${why}`);
  };
  if (!NAME_PATTERN.test(signal.name))
    fail('has an invalid name: use letters, digits, _ and -');
  if (!signal.ask.trim()) fail('has an empty ask');
  // A keep signal with no predicate would put a model call on every request.
  if (signal.keep !== undefined && !signal.when) fail('has keep without when');

  let { keep } = signal;
  if (keep !== undefined && !isFunction(keep)) {
    const threshold = keep;
    if (!(threshold >= 0 && threshold < 1))
      fail(`has keep: ${threshold}: a threshold is at least 0 and below 1`);
    keep = (verdict: BooleanVerdict) =>
      verdict.value && verdict.confidence > threshold;
  }

  let question: AiSdkDecisionQuestion;
  if ('choice' in signal) {
    if (Object.keys(signal.choice).length < 2)
      fail('needs at least two options in choice');
    question = {
      type: 'choice',
      instructions: signal.ask,
      criteria: signal.choice,
    };
  } else if ('score' in signal) {
    if (signal.score.length < 2) fail('needs at least two levels in score');
    question = {
      type: 'score',
      instructions: signal.ask,
      criteria: signal.score,
    };
  } else {
    question = {
      type: 'boolean',
      instructions: signal.ask,
      criteria: signal.criteria,
    };
  }
  return {
    name: signal.name,
    question,
    when: signal.when,
    // SAFETY: defineSignal's overloads tie each keep to its own verdict shape,
    // and toVerdict builds that shape from the signal's own question type.
    keep: keep as Signal['keep'],
    cacheKey: signal.cacheKey,
  };
};

/** True for an answer of the kind asked, naming an option the signal offers. */
export function answersSignal(
  signal: Signal,
  answer: AiSdkDecisionAnswer,
): answer is SignalAnswer {
  if (answer.type !== signal.question.type) return false;
  return (
    answer.type !== 'choice' ||
    signal.question.type !== 'choice' ||
    Object.hasOwn(signal.question.criteria, answer.choice)
  );
}

/** Map a model answer to a verdict for the signal that asked it. */
export function toVerdict(signal: Signal, answer: SignalAnswer): Verdict {
  switch (answer.type) {
    case 'boolean': {
      const value = answer.probability >= 0.5;
      return {
        value,
        confidence: value ? answer.probability : 1 - answer.probability,
      };
    }
    case 'choice': {
      const confidence = answer.probabilities?.[answer.choice];
      return confidence === undefined
        ? { value: answer.choice }
        : { value: answer.choice, confidence };
    }
    case 'score': {
      const levels =
        signal.question.type === 'score' ? signal.question.criteria : [];
      let index = Math.round(answer.score);
      let confidence: number | undefined;
      for (const [key, p] of Object.entries(answer.probabilities ?? {})) {
        if (confidence === undefined || p > confidence) {
          confidence = p;
          index = Number(key);
        }
      }
      const value =
        levels[Math.min(levels.length - 1, Math.max(0, index))] ?? '';
      return confidence === undefined
        ? { value, score: answer.score }
        : { value, score: answer.score, confidence };
    }
  }
}
