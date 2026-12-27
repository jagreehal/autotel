import { context, trace, type Attributes } from '@opentelemetry/api';
import {
  TracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AiSdkDecisionModel,
  AiSdkDecisionResult,
} from './ai-sdk-decide.js';
import { TestContextManager } from './test-context-manager.js';
import {
  createSignals,
  defineSignal,
  scriptedDecisionModel,
  toVerdict,
  type SignalAnswer,
  type SignalsOptions,
} from './signals.js';

const yes = (): SignalAnswer => ({
  type: 'boolean',
  probability: 0.9,
});

const failed = defineSignal({
  name: 'silent_failure',
  when: (e) => e.status === 200,
  ask: 'Returned 200, but did the customer get what they came for?',
  keep: (v) => v.value && v.confidence > 0.8,
});

const fault = defineSignal({
  name: 'fault',
  when: (e) => e.status === 200,
  ask: 'Who is responsible?',
  choice: { client: 'Bad input', app: 'Our code', upstream: 'A dependency' },
});

const defaultModel = () =>
  scriptedDecisionModel((_name, question) =>
    question.type === 'choice'
      ? { type: 'choice', choice: 'upstream', probabilities: { upstream: 0.7 } }
      : yes(),
  );

function setup(
  options: Omit<SignalsOptions, 'model'> & { model?: AiSdkDecisionModel },
) {
  // Records its calls; a test that passes a model of its own reads that one.
  const model = defaultModel();
  const signals = createSignals({ model, ...options });
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [signals, new SimpleSpanProcessor({ exporter })],
  });
  trace.setGlobalTracerProvider(provider);
  // The evaluation span has to parent under the signals span, as it does in an
  // app, or signals would read it as a new request and judge it too.
  context.setGlobalContextManager(new TestContextManager());
  const tracer = provider.getTracer('test');
  const request = (attributes: Attributes, name = 'POST /checkout') => {
    // A request is a local root, wherever the test starts it.
    const span = tracer.startSpan(name, { attributes, root: true });
    span.end();
    return span;
  };
  const spans = async () => {
    await signals.forceFlush();
    return exporter.getFinishedSpans();
  };
  return { signals, model, tracer, request, spans };
}

/** A model whose calls stay out until the test settles them. */
function heldModel() {
  const calls: Array<{
    answer: (result?: Partial<AiSdkDecisionResult>) => void;
    fail: () => void;
  }> = [];
  return {
    provider: 'held',
    modelId: 'held',
    calls,
    doDecide: () =>
      new Promise<AiSdkDecisionResult>((resolve, reject) => {
        calls.push({
          answer: (result) =>
            resolve({
              answers: { fault: { type: 'choice', choice: 'upstream' } },
              response: { modelId: 'held-1' },
              ...result,
            }),
          fail: () => reject(new Error('provider down')),
        });
      }),
  };
}

const cachedFault = defineSignal({
  name: 'fault',
  when: (e) => e.status === 200,
  ask: 'Who is responsible?',
  choice: { client: 'Bad input', app: 'Our code', upstream: 'A dependency' },
  cacheKey: (e) => e.name,
});
const ok = { 'http.response.status_code': 200 };

afterEach(() => {
  vi.useRealTimers();
  trace.disable();
  context.disable();
});

describe('defineSignal', () => {
  it('rejects bad definitions', () => {
    expect(() => defineSignal({ name: '1bad', ask: 'x' })).toThrow(
      /invalid name/,
    );
    expect(() => defineSignal({ name: 'ok', ask: ' ' })).toThrow(/empty ask/);
    expect(() =>
      defineSignal({ name: 'ok', ask: 'x', keep: () => true }),
    ).toThrow(/keep without when/);
    expect(() =>
      defineSignal({ name: 'ok', ask: 'x', choice: { only: 'one' } }),
    ).toThrow(/two options/);
    expect(() =>
      createSignals({
        model: scriptedDecisionModel(yes),
        signals: [failed, failed],
      }),
    ).toThrow(/duplicate/);
  });

  it('keeps on a yes above the threshold when keep is a number', () => {
    const { keep } = defineSignal({
      name: 'lost',
      when: () => true,
      ask: 'x',
      keep: 0.8,
    });
    expect(keep?.({ value: true, confidence: 0.81 })).toBe(true);
    expect(keep?.({ value: true, confidence: 0.8 })).toBe(false);
    expect(keep?.({ value: false, confidence: 0.99 })).toBe(false);
    for (const bad of [1, -0.1, Number.NaN])
      expect(() =>
        defineSignal({ name: 'x', when: () => true, ask: 'x', keep: bad }),
      ).toThrow(/at least 0 and below 1/);
    expect(() => defineSignal({ name: 'x', ask: 'x', keep: 0 })).toThrow(
      /keep without when/,
    );
  });

  it('maps answers to typed verdicts', () => {
    expect(toVerdict(failed, { type: 'boolean', probability: 0.2 })).toEqual({
      value: false,
      confidence: 0.8,
    });
    expect(
      toVerdict(fault, {
        type: 'choice',
        choice: 'app',
        probabilities: { app: 0.6 },
      }),
    ).toEqual({ value: 'app', confidence: 0.6 });
    const rubric = defineSignal({
      name: 'severity',
      ask: 'How bad?',
      score: ['low', 'mid', 'high'],
    });
    expect(
      toVerdict(rubric, {
        type: 'score',
        score: 1.7,
        probabilities: { '0': 0.1, '1': 0.2, '2': 0.7 },
      }),
    ).toEqual({ value: 'high', score: 1.7, confidence: 0.7 });
  });
});

describe('createSignals', () => {
  it('asks every due signal in one call and records answers on a child span', async () => {
    const { model, request, spans } = setup({ signals: [failed, fault] });
    const root = request({ 'http.response.status_code': 200 });

    const all = await spans();
    expect(model.calls).toHaveLength(1);
    expect(Object.keys(model.calls[0]!.questions)).toEqual([
      'silent_failure',
      'fault',
    ]);
    const judged = all.find((s) => s.name === 'signals POST /checkout')!;
    expect(judged.parentSpanContext?.spanId).toBe(root.spanContext().spanId);
    expect(judged.spanContext().traceId).toBe(root.spanContext().traceId);
    expect(judged.attributes).toMatchObject({
      'signals.silent_failure.value': true,
      'signals.silent_failure.confidence': 0.9,
      'signals.silent_failure.kept': true,
      'signals.fault.value': 'upstream',
      'signals.fault.confidence': 0.7,
      'signals.model': 'scripted',
    });
  });

  it('skips child spans and requests no signal is due for', async () => {
    const { model, tracer, request, spans } = setup({ signals: [failed] });
    request({ 'http.response.status_code': 500 });
    const parent = tracer.startSpan('GET /a', {
      attributes: { 'http.response.status_code': 404 },
    });
    tracer
      .startSpan(
        'db',
        { attributes: { 'http.response.status_code': 200 } },
        trace.setSpan(context.active(), parent),
      )
      .end();
    parent.end();
    await spans();
    expect(model.calls).toHaveLength(0);
  });

  it('redacts attributes before they reach the model', async () => {
    const { model, request, spans } = setup({ signals: [failed] });
    request({
      'http.response.status_code': 200,
      password: 'hunter2',
      'db.system': 'mongodb',
      'db.query.text': '{ email: "jo", key: "hunter2" }',
    });
    await spans();
    expect(JSON.stringify(model.calls[0]!.state)).not.toContain('hunter2');
  });

  it('skips requests once the budget is spent', async () => {
    const { signals, model, request, spans } = setup({
      signals: [failed],
      budget: { perMinute: 1 },
    });
    request({ 'http.response.status_code': 200 });
    request({ 'http.response.status_code': 200 });
    await spans();
    expect(model.calls).toHaveLength(1);
    expect(signals.stats()).toMatchObject({ calls: 1, skipped: 1 });
  });

  it('reuses cached verdicts on the request span itself, keep included', async () => {
    const cachedSignal = defineSignal({
      name: 'silent_failure',
      when: (e) => e.status === 200,
      ask: 'Did it fail silently?',
      keep: (v) => v.value,
      cacheKey: (e) => e.name,
    });
    const { signals, model, request, spans } = setup({
      signals: [cachedSignal],
    });
    request({ 'http.response.status_code': 200 });
    await spans();
    // Dropped by tail sampling until the cached verdict promotes it.
    const second = request({
      'http.response.status_code': 200,
      'autotel.sampling.tail.evaluated': true,
      'autotel.sampling.tail.keep': false,
    });
    const all = await spans();

    expect(model.calls).toHaveLength(1);
    expect(signals.stats().cached).toBe(1);
    const exported = all.find(
      (s) => s.spanContext().spanId === second.spanContext().spanId,
    )!;
    expect(exported.attributes).toMatchObject({
      'signals.silent_failure.value': true,
      'signals.silent_failure.kept': true,
      'autotel.sampling.tail.keep': true,
    });
  });

  it('carries the dropped request on the signals span when a fresh answer keeps it', async () => {
    const { request, spans } = setup({ signals: [failed] });
    request({
      'http.response.status_code': 200,
      'user.tier': 'pro',
      'autotel.sampling.tail.evaluated': true,
      'autotel.sampling.tail.keep': false,
    });
    const all = await spans();
    const judged = all.find((s) => s.name.startsWith('signals '))!;
    expect(judged.attributes).toMatchObject({
      'signals.silent_failure.kept': true,
      'signals.event.dropped': true,
      'signals.event.user.tier': 'pro',
      'signals.event.http.response.status_code': 200,
    });
  });

  it('aborts a slow call and records the error', async () => {
    let aborted: AbortSignal | undefined;
    const { signals, request, spans } = setup({
      signals: [failed],
      model: {
        provider: 'hang',
        modelId: 'hang',
        doDecide: ({ abortSignal }) => {
          aborted = abortSignal;
          return new Promise<never>(() => {});
        },
      },
      timeoutMs: 10,
    });
    request(ok);
    const all = await spans();
    const judged = all.find((s) => s.name.startsWith('signals '))!;
    expect(judged.status.message).toMatch(/timed out/);
    expect(aborted?.aborted).toBe(true);
    expect(signals.stats()).toMatchObject({ errors: 1, skipped: 0 });
  });

  it('pauses after three failures in a row and resumes after the cooldown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const outcomes = ['fail', 'fail', 'ok', 'fail', 'fail', 'fail'];
    const { signals, request, spans } = setup({
      signals: [failed],
      budget: { cooldownMs: 1000 },
      model: {
        provider: 'flaky',
        modelId: 'flaky',
        doDecide: () =>
          outcomes.shift() === 'fail'
            ? Promise.reject(new Error('down'))
            : Promise.resolve({ answers: { silent_failure: yes() } }),
      },
    });
    for (let i = 0; i < 7; i++) {
      request(ok);
      await spans();
    }
    expect(signals.stats()).toMatchObject({ calls: 6, errors: 5, skipped: 1 });
    vi.advanceTimersByTime(1000);
    request(ok);
    await spans();
    expect(signals.stats()).toMatchObject({ calls: 7, errors: 5, skipped: 1 });
  });

  it('refills the budget evenly after a ten-second burst', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { signals, request, spans } = setup({
      signals: [failed],
      budget: { perMinute: 60 },
    });
    const burst = async (count: number) => {
      for (let i = 0; i < count; i++) {
        request(ok);
        await spans();
      }
    };
    await burst(12);
    expect(signals.stats()).toMatchObject({ calls: 10, skipped: 2 });
    vi.advanceTimersByTime(1000);
    await burst(2);
    expect(signals.stats()).toMatchObject({ calls: 11, skipped: 3 });
  });

  it('skips calls past maxConcurrent instead of queueing them', async () => {
    const model = heldModel();
    const { signals, request, spans } = setup({
      signals: [fault],
      model,
      budget: { maxConcurrent: 2 },
    });
    for (let i = 0; i < 3; i++) request(ok);
    expect(model.calls).toHaveLength(2);
    for (const call of model.calls) call.answer();
    await spans();
    expect(signals.stats()).toMatchObject({ calls: 2, skipped: 1 });
    request(ok);
    expect(model.calls).toHaveLength(3);
    model.calls[2]!.answer();
    await spans();
  });

  it('does not build the state of a request the budget skips', async () => {
    const state = vi.fn(() => 'state');
    const { model, request, spans } = setup({
      signals: [failed],
      budget: { perMinute: 1 },
      state,
    });
    request(ok);
    request(ok);
    await spans();
    expect(state).toHaveBeenCalledTimes(1);
    expect(model.calls[0]!.state).toEqual([{ type: 'text', text: 'state' }]);
  });

  it('does not spend budget on a state too large to send', async () => {
    const states = ['x'.repeat(20), 'fits'];
    const { signals, model, request, spans } = setup({
      signals: [failed],
      budget: { perMinute: 1 },
      maxStateChars: 10,
      state: () => states.shift()!,
    });
    request(ok);
    request(ok);
    await spans();
    expect(model.calls).toHaveLength(1);
    expect(signals.stats()).toMatchObject({ calls: 1, skipped: 1 });
  });

  it('makes one call for concurrent requests sharing a cacheKey, and answers each', async () => {
    const model = heldModel();
    const { signals, request, spans } = setup({
      signals: [cachedFault],
      model,
    });
    const roots = [request(ok), request(ok), request(ok)];
    expect(model.calls).toHaveLength(1);
    model.calls[0]!.answer();
    const all = await spans();
    for (const root of roots) {
      const judged = all.filter(
        (s) =>
          s.name.startsWith('signals ') &&
          s.parentSpanContext?.spanId === root.spanContext().spanId,
      );
      expect(judged).toHaveLength(1);
      expect(judged[0]!.attributes).toMatchObject({
        'signals.fault.value': 'upstream',
        'signals.model': 'held-1',
      });
    }
    expect(signals.stats()).toMatchObject({ calls: 1, cached: 2, skipped: 0 });
  });

  it('puts a joined answer and a fresh one on the same span', async () => {
    const model = heldModel();
    const { request, spans } = setup({
      signals: [
        cachedFault,
        defineSignal({
          name: 'odd',
          when: (e) => e['user.tier'] === 'pro',
          ask: 'Odd?',
        }),
      ],
      model,
    });
    request(ok);
    const root = request({ ...ok, 'user.tier': 'pro' });
    model.calls[1]!.answer({ answers: { odd: yes() } });
    model.calls[0]!.answer();
    const all = await spans();
    const judged = all.filter(
      (s) => s.parentSpanContext?.spanId === root.spanContext().spanId,
    );
    expect(judged).toHaveLength(1);
    expect(judged[0]!.attributes).toMatchObject({
      'signals.fault.value': 'upstream',
      'signals.odd.value': true,
    });
  });

  it('writes no empty span for a request whose shared call failed, and asks again next time', async () => {
    const model = heldModel();
    const { signals, request, spans } = setup({
      signals: [cachedFault],
      model,
    });
    request(ok);
    const joined = request(ok);
    model.calls[0]!.fail();
    const all = await spans();
    expect(
      all.some(
        (s) => s.parentSpanContext?.spanId === joined.spanContext().spanId,
      ),
    ).toBe(false);
    request(ok);
    expect(model.calls).toHaveLength(2);
    model.calls[1]!.answer();
    await spans();
    expect(signals.stats()).toMatchObject({ calls: 2, errors: 1, cached: 0 });
  });

  it('asks again once cacheTtlMs has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { model, request, spans } = setup({
      signals: [cachedFault],
      cacheTtlMs: 1000,
    });
    request(ok);
    await spans();
    vi.advanceTimersByTime(999);
    request(ok);
    await spans();
    expect(model.calls).toHaveLength(1);
    vi.advanceTimersByTime(1);
    request(ok);
    await spans();
    expect(model.calls).toHaveLength(2);
  });

  it('records no verdict for a refused question, keeps the others and does not pause', async () => {
    const { signals, request, spans } = setup({
      signals: [failed, fault],
      model: {
        provider: 'picky',
        modelId: 'picky',
        doDecide: () =>
          Promise.resolve({
            answers: { silent_failure: yes(), fault: { type: 'refusal' } },
            usage: { inputTokens: 120 },
          }),
      },
    });
    for (let i = 0; i < 4; i++) {
      request(ok);
      await spans();
    }
    const all = await spans();
    const judged = all.find((s) => s.name.startsWith('signals '))!;
    expect(judged.attributes['signals.silent_failure.value']).toBe(true);
    expect(judged.attributes['signals.fault.value']).toBeUndefined();
    expect(signals.stats()).toMatchObject({
      calls: 4,
      refused: 4,
      errors: 0,
      inputTokens: 480,
    });
  });

  it('shows signals the error of a span that only called recordException()', async () => {
    const { model, tracer, spans } = setup({
      signals: [
        defineSignal({
          name: 'why',
          when: (e) => e['exception.message'] === 'pool exhausted',
          ask: 'Why?',
        }),
      ],
    });
    const span = tracer.startSpan('GET /a', { root: true });
    span.recordException(new RangeError('pool exhausted'));
    span.end();
    await spans();
    expect(model.calls).toHaveLength(1);
  });

  it('counts a throwing or unserializable state projection as an error, never an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a rejection reason can be anything; only collected.
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      interface Circular {
        self?: Circular;
        [key: string]: Circular | undefined;
      }
      const circular: Circular = {};
      circular.self = circular;
      for (const state of [
        () => {
          throw new Error('projection failed');
        },
        () => circular,
      ]) {
        const { signals, model, request, spans } = setup({
          signals: [failed],
          state,
        });
        request({ 'http.response.status_code': 200 });
        await spans();
        expect(model.calls).toHaveLength(0);
        expect(signals.stats()).toMatchObject({ errors: 1 });
        trace.disable();
      }
      // Unhandled rejections surface on a later turn.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it("keeps a throwing signal callback out of the app's span.end()", () => {
    const { signals, request } = setup({
      signals: [
        defineSignal({
          name: 'broken',
          when: () => {
            throw new Error('predicate failed');
          },
          ask: 'Unused',
        }),
      ],
    });
    expect(() => request({ 'http.response.status_code': 200 })).not.toThrow();
    expect(signals.stats()).toMatchObject({ errors: 1 });
  });

  it('ignores a choice the signal does not offer', async () => {
    const { request, spans } = setup({
      signals: [fault],
      model: scriptedDecisionModel(() => ({
        type: 'choice',
        choice: 'aliens',
      })),
    });
    request({ 'http.response.status_code': 200 });
    const all = await spans();
    const judged = all.find((s) => s.name.startsWith('signals '))!;
    expect(judged.attributes['signals.fault.value']).toBeUndefined();
  });

  it('skips only the signal whose keep throws, without pausing calls', async () => {
    const { signals, request, spans } = setup({
      signals: [
        defineSignal({
          name: 'odd',
          when: () => true,
          ask: 'Odd?',
          keep: () => {
            throw new Error('keep failed');
          },
        }),
      ],
    });
    request({});
    await spans();
    request({});
    await spans();
    expect(signals.stats()).toMatchObject({ calls: 2, errors: 2, skipped: 0 });
  });

  it('waits on shutdown for calls that start while it drains', async () => {
    let requests = 0;
    const model = {
      provider: 'slow',
      modelId: 'slow',
      calls: [],
      doDecide: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (++requests === 1) request({ 'http.response.status_code': 200 });
        return { answers: { silent_failure: yes() } };
      },
    };
    const { signals, request } = setup({ signals: [failed], model });
    request({ 'http.response.status_code': 200 });
    await signals.shutdown();
    expect(signals.stats()).toMatchObject({ calls: 2 });
  });
});
