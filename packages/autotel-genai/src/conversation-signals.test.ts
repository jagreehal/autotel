import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiSdkDecisionCall } from './ai-sdk-decide.js';
import {
  CONVERSATION_SIGNAL_NAMES,
  CONVERSATION_SIGNAL_QUESTIONS,
  DEFAULT_CONVERSATION_SIGNAL_THRESHOLDS,
  conversationSignalResults,
  conversationSignalState,
  runConversationSignals,
} from './conversation-signals.js';
import { recordTelemetry } from './test-recording.js';

const telemetry = recordTelemetry();

const plantedAnswers = {
  user_frustrated: { type: 'boolean' as const, probability: 0.82 },
  user_follow_up: { type: 'boolean' as const, probability: 0.91 },
  user_disagrees: { type: 'boolean' as const, probability: 0.12 },
  outcome_resolved: { type: 'boolean' as const, probability: 0.88 },
  agent_corrected: { type: 'boolean' as const, probability: 0.75 },
};

function fakeModel(
  answers: Record<
    string,
    { type: 'boolean'; probability: number }
  > = plantedAnswers,
) {
  return {
    provider: 'typesafe-ai.evaluation',
    modelId: 'jev-1.13.0',
    doDecide: vi.fn(async (_call: AiSdkDecisionCall) => ({
      answers,
      usage: { inputTokens: 200, outputTokens: 40 },
      response: { id: 'eval_1', modelId: 'jev-1.13.0' },
    })),
  };
}

beforeEach(() => telemetry.reset());

describe('CONVERSATION_SIGNAL_QUESTIONS', () => {
  it('defines a boolean question with criteria for every signal name', () => {
    expect(Object.keys(CONVERSATION_SIGNAL_QUESTIONS).toSorted()).toEqual(
      CONVERSATION_SIGNAL_NAMES.toSorted(),
    );
    expect(
      Object.keys(DEFAULT_CONVERSATION_SIGNAL_THRESHOLDS).toSorted(),
    ).toEqual(CONVERSATION_SIGNAL_NAMES.toSorted());
    for (const name of CONVERSATION_SIGNAL_NAMES) {
      const question = CONVERSATION_SIGNAL_QUESTIONS[name];
      expect(question.type).toBe('boolean');
      expect(question.instructions.length).toBeGreaterThan(0);
      expect(question.criteria.true.length).toBeGreaterThan(0);
      expect(question.criteria.false.length).toBeGreaterThan(0);
      expect(DEFAULT_CONVERSATION_SIGNAL_THRESHOLDS[name]).toBe(0.7);
    }
  });
});

describe('conversationSignalState', () => {
  it('keeps turn order and roles as named JSON, not a string blob', () => {
    const state = conversationSignalState({
      turns: [
        { role: 'user', text: 'Rebook my flight' },
        { role: 'assistant', text: 'I cancelled it' },
        { role: 'user', text: 'No — rebook, not cancel' },
      ],
    });
    expect(state).toEqual({
      turns: [
        { role: 'user', text: 'Rebook my flight' },
        { role: 'assistant', text: 'I cancelled it' },
        { role: 'user', text: 'No — rebook, not cancel' },
      ],
    });
  });
});

describe('conversationSignalResults', () => {
  it('labels at the threshold boundary', () => {
    expect(
      conversationSignalResults(
        { user_frustrated: { type: 'boolean', probability: 0.69 } },
        { user_frustrated: 0.7 },
      ),
    ).toEqual([
      { name: 'user_frustrated', scoreValue: 0.69, scoreLabel: 'no' },
    ]);
    expect(
      conversationSignalResults(
        { user_frustrated: { type: 'boolean', probability: 0.7 } },
        { user_frustrated: 0.7 },
      ),
    ).toEqual([
      { name: 'user_frustrated', scoreValue: 0.7, scoreLabel: 'yes' },
    ]);
  });

  it('skips non-boolean answers and unknown keys', () => {
    expect(
      conversationSignalResults({
        user_frustrated: {
          type: 'choice',
          choice: 'high',
          probabilities: { high: 0.9 },
        },
        other: { type: 'boolean', probability: 0.99 },
      }),
    ).toEqual([]);
  });
});

describe('runConversationSignals', () => {
  it('evaluates the pack, records labeled events, and returns verdicts', async () => {
    const model = fakeModel();
    const { results } = await runConversationSignals(
      model,
      {
        turns: [
          { role: 'user', text: 'Rebook my flight to Tuesday' },
          { role: 'assistant', text: 'Cancelled. Anything else?' },
          { role: 'user', text: 'I said rebook. Please fix this.' },
          {
            role: 'assistant',
            text: 'Rebooked for Tuesday. Confirmation sent.',
          },
        ],
      },
      { cost: { recordCost: false } },
    );

    const [span] = await telemetry.spans();
    expect(span?.name).toBe('decide jev-1.13.0');
    expect(model.doDecide).toHaveBeenCalledWith({
      state: [
        {
          type: 'json',
          value: {
            turns: [
              { role: 'user', text: 'Rebook my flight to Tuesday' },
              { role: 'assistant', text: 'Cancelled. Anything else?' },
              { role: 'user', text: 'I said rebook. Please fix this.' },
              {
                role: 'assistant',
                text: 'Rebooked for Tuesday. Confirmation sent.',
              },
            ],
          },
        },
      ],
      questions: CONVERSATION_SIGNAL_QUESTIONS,
    });

    const events = await telemetry.events('gen_ai.evaluation.result');
    expect(events).toHaveLength(CONVERSATION_SIGNAL_NAMES.length);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          'gen_ai.evaluation.name': 'user_frustrated',
          'gen_ai.evaluation.score.value': 0.82,
          'gen_ai.evaluation.score.label': 'yes',
        }),
        expect.objectContaining({
          'gen_ai.evaluation.name': 'user_disagrees',
          'gen_ai.evaluation.score.value': 0.12,
          'gen_ai.evaluation.score.label': 'no',
        }),
        expect.objectContaining({
          'gen_ai.evaluation.name': 'outcome_resolved',
          'gen_ai.evaluation.score.value': 0.88,
          'gen_ai.evaluation.score.label': 'yes',
        }),
      ]),
    );

    expect(results).toEqual([
      { name: 'user_frustrated', scoreValue: 0.82, scoreLabel: 'yes' },
      { name: 'user_follow_up', scoreValue: 0.91, scoreLabel: 'yes' },
      { name: 'user_disagrees', scoreValue: 0.12, scoreLabel: 'no' },
      { name: 'outcome_resolved', scoreValue: 0.88, scoreLabel: 'yes' },
      { name: 'agent_corrected', scoreValue: 0.75, scoreLabel: 'yes' },
    ]);
  });
});
