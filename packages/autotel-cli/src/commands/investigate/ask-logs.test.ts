import * as path from 'node:path';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetJsonOutput } from '../../lib/json-output';
import { askFingerprint, askState, loadDecide, type Decide } from './ask-logs';
import { runQueryLogs, type QueryLogsFlags } from './signals';

type Log = Parameters<typeof askState>[0];

const log = (body: string, attributes: Log['attributes'] = {}): Log => ({
  timestampUnixMs: 1000,
  severityText: 'INFO',
  body,
  serviceName: 'shop',
  attributes,
});

/** A model that answers from the state it is sent, and records each call. */
function model(probability: (body: string) => number) {
  const calls: Array<Parameters<Decide>[0]> = [];
  const decide: Decide = async (options) => {
    calls.push(options);
    return {
      answers: { ask: { probability: probability(options.state.body) } },
      usage: { inputTokens: 100 },
    };
  };
  return { calls, decide };
}

describe('autotel query logs --ask', () => {
  let out = '';

  beforeEach(() => {
    resetJsonOutput();
    out = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out += String(chunk);
      return true;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  async function ask(logs: Log[], flags: QueryLogsFlags, decide?: Decide) {
    const dir = await mkdtemp(path.join(tmpdir(), 'autotel-ask-'));
    const fixturePath = path.join(dir, 'telemetry.json');
    await writeFile(
      fixturePath,
      JSON.stringify({ traces: [], metrics: [], logs }),
    );
    await runQueryLogs(
      {
        backend: 'fixture',
        fixturePath,
        from: '1970-01-01T00:00:00Z',
        ...flags,
      },
      decide,
    );
    return JSON.parse(out).data;
  }

  it('ranks the logs by the probability of yes, unchanged, and reports the calls', async () => {
    const { calls, decide } = model((body) => (body === 'paid' ? 0.9 : 0.1));
    const data = await ask(
      [log('health'), log('paid', { 'user.id': 'u1' })],
      { ask: 'Did this touch money?', model: 'x/y' },
      decide,
    );
    expect(calls[0]).toMatchObject({
      model: 'x/y',
      questions: {
        ask: { type: 'boolean', instructions: 'Did this touch money?' },
      },
    });
    expect(data).toMatchObject({
      question: 'Did this touch money?',
      searched: 2,
      calls: 2,
      shared: 0,
      inputTokens: 200,
      answers: [
        { probability: 0.9, log: log('paid', { 'user.id': 'u1' }) },
        { probability: 0.1, log: log('health') },
      ],
    });
  });

  it('asks once for logs that differ only in ids and a few ms, and answers each', async () => {
    const { calls, decide } = model(() => 0.5);
    const data = await ask(
      [
        log('done', { 'trace.id': 'a', duration_ms: 412 }),
        { ...log('done', { 'trace.id': 'b', duration_ms: 419 }), traceId: 'b' },
        log('done', { duration_ms: 490 }),
      ],
      { ask: 'q', model: 'x/y' },
      decide,
    );
    expect(calls).toHaveLength(2);
    expect(data).toMatchObject({ calls: 2, shared: 1 });
    expect(data.answers).toHaveLength(3);
  });

  it('counts calls and tokens with --dry-run, without a model, and sends nothing', async () => {
    const { calls, decide } = model(() => 1);
    const data = await ask(
      [log('a'), log('a'), log('b')],
      { ask: 'q', dryRun: true },
      decide,
    );
    expect(calls).toHaveLength(0);
    expect(data).toMatchObject({ searched: 3, calls: 2 });
    expect(data.inputTokens).toBeGreaterThan(2 * 253);
    expect(data.answers).toBeUndefined();
  });

  it('asks a few logs at a time, and ends the run at the first failure', async () => {
    let running = 0;
    let most = 0;
    let started = 0;
    const decide: Decide = async ({ state, abortSignal }) => {
      started++;
      most = Math.max(most, ++running);
      await new Promise((resolve) => setImmediate(resolve));
      running--;
      if (state.body === 'log 9') throw new Error('403 denied');
      abortSignal.throwIfAborted();
      return { answers: { ask: { probability: 1 } }, usage: {} };
    };
    const logs = Array.from({ length: 40 }, (_, i) => log(`log ${i}`));

    await expect(
      ask(logs, { ask: 'q', model: 'x/y' }, decide),
    ).rejects.toMatchObject({
      message: expect.stringContaining('call 10 of 40: 403 denied'),
    });
    expect(most).toBe(8);
    expect(started).toBeLessThan(30);

    const data = await ask(logs.slice(20), { ask: 'q', model: 'x/y' }, decide);
    expect(data.answers.map((a: { log: Log }) => a.log.body)).toEqual(
      logs.slice(20).map(({ body }) => body),
    );
  });

  it('stops on a failed call, and only leaves out a refused log', async () => {
    const failing =
      (error: Error): Decide =>
      async ({ state }) => {
        if (state.body === 'bad') throw error;
        return { answers: { ask: { probability: 1 } }, usage: {} };
      };
    const logs = [log('bad'), log('good')];
    await expect(
      ask(logs, { ask: 'q', model: 'x/y' }, failing(new Error('403 denied'))),
    ).rejects.toMatchObject({
      code: 'AUTOTEL_E_ASK_FAILED',
      message: expect.stringContaining('call 1 of 2: 403 denied'),
    });
    const overloaded = Object.assign(new Error('503'), { isRetryable: true });
    for (const [error, retryable] of [
      [overloaded, true],
      [Object.assign(new Error('gave up'), { lastError: overloaded }), true],
      [new DOMException('timed out', 'TimeoutError'), true],
      [new Error('403 denied'), false],
    ] as const) {
      await expect(
        ask(logs, { ask: 'q', model: 'x/y' }, failing(error)),
      ).rejects.toMatchObject({ retryable });
    }
    const refusal = Object.assign(new Error('refused'), {
      name: 'AI_DecisionRefusalError',
    });
    const data = await ask(logs, { ask: 'q', model: 'x/y' }, failing(refusal));
    expect(data).toMatchObject({
      refused: 1,
      answers: [{ log: { body: 'good' } }],
    });
  });

  it.each<[string, QueryLogsFlags]>([
    ['--ask needs --model', { ask: 'q' }],
    ['--ask needs a question', { ask: ' ', model: 'x/y' }],
    ['--model needs --ask', { model: 'x/y' }],
    ['--dry-run needs --ask', { dryRun: true }],
  ])('refuses flags that make no request: %s', async (message, flags) => {
    await expect(ask([log('a')], flags)).rejects.toMatchObject({
      code: 'AUTOTEL_E_INVALID_FLAG',
      message: expect.stringContaining(message),
    });
  });
});

describe('askState', () => {
  it('redacts secrets before the log leaves the machine', () => {
    const sent = JSON.stringify(
      askState(
        log('login failed password=hunter2 for jane@example.com', {
          'user.password': 'hunter2',
          'exception.stacktrace':
            'Error: api_key=abc123def\n at a\n at b\n at c',
          note: 'Authorization: Bearer hunter2, retry with password=hunter2',
          'db.system': 'mongodb',
          'db.query.text': '{ email: "x", key: "hunter2" }',
        }),
      ),
    );
    expect(sent).not.toMatch(/hunter2|jane@example\.com|abc123def/);
  });

  it('cuts long strings and stacks, says how much it left out, and keeps types', () => {
    const { body, attributes } = askState(
      log('x'.repeat(300), {
        'error.stack': 'Error: a\n at b\n at c\n at d\n at e',
        retries: 3,
        cached: true,
      }),
    );
    expect(body).toBe(`${'x'.repeat(256)}… 44 more characters`);
    expect(attributes).toEqual({
      'error.stack': 'Error: a\n at b\n at c\n… 2 more lines',
      retries: 3,
      cached: true,
    });
  });
});

describe('askFingerprint', () => {
  it('keeps apart logs that differ past the cut, or in an id a question can name', () => {
    const long = 'x'.repeat(300);
    expect(askFingerprint(log(`${long}a`))).not.toBe(
      askFingerprint(log(`${long}b`)),
    );
    expect(askFingerprint(log('a', { 'order.id': '1' }))).not.toBe(
      askFingerprint(log('a', { 'order.id': '2' })),
    );
  });
});

describe('loadDecide', () => {
  async function projectWithAi(source?: string) {
    const project = await mkdtemp(path.join(tmpdir(), 'autotel-ask-'));
    const ai = path.join(project, 'node_modules', 'ai');
    await mkdir(ai, { recursive: true });
    await writeFile(
      path.join(ai, 'package.json'),
      JSON.stringify({ name: 'ai', type: 'module', exports: './index.js' }),
    );
    if (source !== undefined)
      await writeFile(path.join(ai, 'index.js'), source);
    return project;
  }

  it("loads the project's own ai package, an ES module", async () => {
    const project = await projectWithAi(
      'export const experimental_decide = () => "own";',
    );
    expect(String(loadDecide(project))).toBe('() => "own"');
  });

  it('says what to install when ai cannot load or predates decide', async () => {
    const missing = await projectWithAi();
    expect(() => loadDecide(missing)).toThrow(
      expect.objectContaining({
        code: 'AUTOTEL_E_ASK_UNAVAILABLE',
        fix: expect.stringContaining('ai@'),
      }),
    );
    const old = await projectWithAi('export const generateText = 1;');
    expect(() => loadDecide(old)).toThrow(/no experimental_decide/);
  });
});
