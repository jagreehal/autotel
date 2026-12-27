import { tracingChannel } from 'node:diagnostics_channel';
import { SpanStatusCode } from '@opentelemetry/api';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  wrapDecisionModel,
  type AiSdkDecisionCall,
  type AiSdkDecisionResult,
} from '../ai-sdk-decide.js';
import { recordTelemetry } from '../test-recording.js';
import { subscribeAiTelemetry, type ChannelMessage } from './ai-sdk-channel.js';
import { autotelTelemetry } from './ai-sdk-telemetry.js';

const telemetry = recordTelemetry();
subscribeAiTelemetry();
const channel = tracingChannel<object, ChannelMessage>('ai:telemetry');

beforeEach(() => telemetry.reset());

interface DecideSetup {
  model?: {
    provider: string;
    modelId: string;
    doDecide: (call: AiSdkDecisionCall) => PromiseLike<AiSdkDecisionResult>;
  };
  questions?: AiSdkDecisionCall['questions'];
  recordInputs?: boolean;
  error?: Error;
}

const result: AiSdkDecisionResult = {
  answers: { urgent: { type: 'boolean', probability: 0.9 } },
  usage: { inputTokens: 540, outputTokens: 94 },
  response: { id: 'resp_1', modelId: 'jev-2026-09' },
};
const plainModel = () => ({
  provider: 'typesafe-ai',
  modelId: 'jev-1',
  doDecide: async (_call: AiSdkDecisionCall) => result,
});
const askUrgent = (): AiSdkDecisionCall['questions'] => ({
  urgent: { type: 'boolean', instructions: 'Urgent?' },
});

let calls = 0;

/** What `experimental_decide` publishes, in its order. */
function setup({
  model = plainModel(),
  questions = askUrgent(),
  recordInputs,
  error,
}: DecideSetup) {
  const callId = `call-${++calls}`;
  const { provider, modelId } = model;
  const event = {
    callId,
    provider,
    modelId,
    questions: recordInputs === false ? {} : questions,
    recordInputs,
  };
  const run = async () => {
    const answered = await model.doDecide({ state: [], questions });
    if (error) throw error;
    return answered;
  };
  return { callId, event, run };
}

async function viaIntegration(options: DecideSetup = {}) {
  const { callId, event, run } = setup(options);
  const t = autotelTelemetry();
  t.experimental_onDecideStart({
    callId,
    runtimeContext: { userId: 'u1', sessionId: 's1' },
  });
  t.experimental_onDecisionModelCallStart(event);
  try {
    const answered = await run();
    t.experimental_onDecisionModelCallEnd({ ...event, ...answered });
    t.experimental_onDecideEnd({ callId });
  } catch (error) {
    t.onError({ callId, error });
  }
}

async function viaChannel(options: DecideSetup = {}) {
  const { event, run } = setup(options);
  await channel
    .tracePromise(run, { type: 'experimental_decide', event })
    .catch(() => {});
}

describe.each([
  ['autotelTelemetry', viaIntegration],
  ['subscribeAiTelemetry', viaChannel],
])('%s: decide', (_, decide) => {
  it('records one span with usage and an evaluation event per answer', async () => {
    await decide();

    const spans = await telemetry.spans();
    expect(spans).toHaveLength(1);
    expect(spans[0]!.name).toBe('decide jev-1');
    expect(spans[0]!.attributes).toMatchObject({
      'gen_ai.operation.name': 'decide',
      'gen_ai.provider.name': 'typesafe-ai',
      'gen_ai.request.model': 'jev-1',
      'gen_ai.response.model': 'jev-2026-09',
      'gen_ai.usage.input_tokens': 540,
    });
    expect(await telemetry.events('gen_ai.evaluation.result')).toEqual([
      expect.objectContaining({
        'gen_ai.evaluation.name': 'urgent',
        'gen_ai.evaluation.score.value': 0.9,
        'gen_ai.response.id': 'resp_1',
      }),
    ]);
  });

  it.each([undefined, false])(
    'leaves a wrapped model to its wrapper (recordInputs: %s)',
    async (recordInputs) => {
      const model = {
        ...plainModel(),
        modelId: `wrapped-${String(recordInputs)}`,
      };
      await decide({ model: wrapDecisionModel(model), recordInputs });
      expect(await telemetry.spans()).toHaveLength(1);
      expect(await telemetry.events('gen_ai.evaluation.result')).toHaveLength(
        1,
      );
    },
  );

  it.each([undefined, false])(
    'records an unwrapped call after wrapped ones to the same model (recordInputs: %s)',
    async (recordInputs) => {
      const questions = askUrgent();
      const wrapped = wrapDecisionModel(plainModel());
      await wrapped.doDecide({ state: [], questions });
      await decide({ model: wrapped, questions, recordInputs });
      await decide({ questions, recordInputs });
      expect(await telemetry.spans()).toHaveLength(3);
    },
  );

  it.each([undefined, false])(
    'tells a wrapped call from a raw one still running (recordInputs: %s)',
    async (recordInputs) => {
      const questions = askUrgent();
      let finish = () => {};
      const slow = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const raw = decide({
        questions,
        recordInputs,
        model: {
          ...plainModel(),
          doDecide: async () => {
            await slow;
            return result;
          },
        },
      });
      await decide({
        model: wrapDecisionModel(plainModel()),
        questions,
        recordInputs,
      });
      expect(await telemetry.spans()).toHaveLength(1);
      finish();
      await raw;
      expect(await telemetry.spans()).toHaveLength(2);
    },
  );

  it('keeps one span per call when alike calls overlap and retry', async () => {
    const questions = askUrgent();
    const wrapped = wrapDecisionModel({
      ...plainModel(),
      doDecide: async (_call: AiSdkDecisionCall) => {
        await new Promise((resolve) => setImmediate(resolve));
        return result;
      },
    });
    const retried = {
      ...wrapped,
      provider: wrapped.provider,
      modelId: wrapped.modelId,
      doDecide: async (call: AiSdkDecisionCall) => {
        await wrapped.doDecide(call);
        return wrapped.doDecide(call);
      },
    };
    await Promise.all([
      decide({ model: wrapped, questions }),
      decide({ model: retried, questions }),
    ]);
    // The wrapper records each attempt; neither observer adds one.
    expect(await telemetry.spans()).toHaveLength(3);
  });

  it('marks a failed call as an error', async () => {
    await decide({ error: new Error('503') });
    const [span] = await telemetry.spans();
    expect(span!.status).toEqual({
      code: SpanStatusCode.ERROR,
      message: '503',
    });
  });

  it('records a refusal as an answer', async () => {
    const error = Object.assign(new Error('refused'), {
      name: 'AI_DecisionRefusalError',
      questionIds: ['urgent'],
    });
    await decide({ error });
    const [span] = await telemetry.spans();
    expect(span!.status.code).toBe(SpanStatusCode.UNSET);
    expect(await telemetry.events('gen_ai.evaluation.result')).toEqual([
      expect.objectContaining({ 'gen_ai.evaluation.score.label': 'refusal' }),
    ]);
  });
});

it('records the user and conversation from runtimeContext', async () => {
  await viaIntegration();
  const [span] = await telemetry.spans();
  expect(span!.attributes).toMatchObject({
    'user.id': 'u1',
    'gen_ai.conversation.id': 's1',
  });
});
