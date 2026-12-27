import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  evaluationScore,
  wrapDecisionModel,
  type AiSdkDecisionCall,
  type AiSdkDecisionResult,
} from './ai-sdk-decide.js';
import { recordTelemetry } from './test-recording.js';

const telemetry = recordTelemetry();
const call: AiSdkDecisionCall = {
  state: [{ type: 'text', text: 's' }],
  questions: {},
};

const jevResult = {
  answers: {
    urgent: { type: 'boolean' as const, probability: 0.97 },
    team: {
      type: 'choice' as const,
      choice: 'engineering',
      probabilities: { engineering: 0.94, billing: 0.04, sales: 0.02 },
    },
    frustration: { type: 'score' as const, score: 1.4 },
  },
  usage: { inputTokens: 540, outputTokens: 94 },
  response: { id: 'resp_1', modelId: 'jev-2026-09' },
  warnings: [],
};

function fakeModel() {
  return {
    specificationVersion: 'v4' as const,
    provider: 'typesafe-ai.evaluation',
    modelId: 'jev-latest',
    supportedQuestionTypes: ['choice', 'score', 'boolean'] as const,
    doDecide: vi.fn(
      async (_call: AiSdkDecisionCall): Promise<AiSdkDecisionResult> =>
        jevResult,
    ),
  };
}

beforeEach(() => telemetry.reset());

describe('evaluationScore', () => {
  it('maps each answer type to a score value and label', () => {
    expect(evaluationScore(jevResult.answers.team)).toEqual({
      scoreLabel: 'engineering',
      scoreValue: 0.94,
    });
    expect(evaluationScore(jevResult.answers.frustration)).toEqual({
      scoreValue: 1.4,
    });
    expect(evaluationScore(jevResult.answers.urgent)).toEqual({
      scoreValue: 0.97,
    });
    expect(evaluationScore({ type: 'refusal' })).toEqual({
      scoreLabel: 'refusal',
    });
    expect(evaluationScore({ type: 'choice', choice: 'x' })).toEqual({
      scoreLabel: 'x',
      scoreValue: undefined,
    });
  });
});

describe('wrapDecisionModel', () => {
  it('keeps the model contract and passes the call through unchanged', async () => {
    const model = fakeModel();
    const wrapped = wrapDecisionModel(model);

    const result = await wrapped.doDecide(call);

    expect(result).toBe(jevResult);
    expect(model.doDecide).toHaveBeenCalledWith(call);
    expect(wrapped.provider).toBe('typesafe-ai.evaluation');
    expect(wrapped.modelId).toBe('jev-latest');
    expect(wrapped.specificationVersion).toBe('v4');
    expect(wrapped.supportedQuestionTypes).toEqual([
      'choice',
      'score',
      'boolean',
    ]);
  });

  it('opens a `decide {model}` span with gen_ai request, response and usage attributes', async () => {
    await wrapDecisionModel(fakeModel(), {
      cost: { recordCost: false },
    }).doDecide(call);

    const [span] = await telemetry.spans();
    expect(span?.name).toBe('decide jev-latest');
    expect(span?.attributes).toMatchObject({
      'gen_ai.operation.name': 'decide',
      'gen_ai.provider.name': 'typesafe-ai.evaluation',
      'gen_ai.request.model': 'jev-latest',
      'gen_ai.response.model': 'jev-2026-09',
      'gen_ai.response.id': 'resp_1',
      'gen_ai.usage.input_tokens': 540,
      'gen_ai.usage.output_tokens': 94,
    });
  });

  it('emits one gen_ai.evaluation.result event per answer', async () => {
    await wrapDecisionModel(fakeModel(), {
      cost: { recordCost: false },
    }).doDecide(call);

    const events = await telemetry.events('gen_ai.evaluation.result');
    expect(events).toEqual([
      expect.objectContaining({
        'gen_ai.evaluation.name': 'urgent',
        'gen_ai.evaluation.score.value': 0.97,
        'gen_ai.response.id': 'resp_1',
      }),
      expect.objectContaining({
        'gen_ai.evaluation.name': 'team',
        'gen_ai.evaluation.score.label': 'engineering',
        'gen_ai.evaluation.score.value': 0.94,
      }),
      expect.objectContaining({
        'gen_ai.evaluation.name': 'frustration',
        'gen_ai.evaluation.score.value': 1.4,
      }),
    ]);
    expect(events[0]).not.toHaveProperty('gen_ai.evaluation.score.label');
  });

  it('labels boolean answers when booleanThresholds are set', async () => {
    await wrapDecisionModel(fakeModel(), {
      cost: { recordCost: false },
      booleanThresholds: { urgent: 0.9 },
    }).doDecide(call);

    const events = await telemetry.events('gen_ai.evaluation.result');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          'gen_ai.evaluation.name': 'urgent',
          'gen_ai.evaluation.score.value': 0.97,
          'gen_ai.evaluation.score.label': 'yes',
        }),
        expect.objectContaining({
          'gen_ai.evaluation.name': 'team',
          'gen_ai.evaluation.score.label': 'engineering',
        }),
      ]),
    );
  });

  it('labels a boolean answer no when probability is below its threshold', () => {
    expect(
      evaluationScore(
        { type: 'boolean', probability: 0.4 },
        { name: 'urgent', booleanThresholds: { urgent: 0.7 } },
      ),
    ).toEqual({ scoreValue: 0.4, scoreLabel: 'no' });
  });

  it('prices usage through the cost table when the model is known', async () => {
    const model = { ...fakeModel(), modelId: 'gpt-4o' };
    await wrapDecisionModel(model).doDecide(call);
    const [span] = await telemetry.spans();
    expect(span?.attributes['gen_ai.usage.cost.usd']).toBeGreaterThan(0);
  });

  it('marks the span with error.type and rethrows when evaluation fails', async () => {
    const model = fakeModel();
    model.doDecide.mockRejectedValueOnce(
      Object.assign(new Error('boom'), { name: 'AI_APICallError' }),
    );
    await expect(wrapDecisionModel(model).doDecide(call)).rejects.toThrow(
      'boom',
    );
    const [span] = await telemetry.spans();
    expect(span?.attributes['error.type']).toBe('AI_APICallError');
    expect(await telemetry.events('gen_ai.evaluation.result')).toEqual([]);
  });
});
