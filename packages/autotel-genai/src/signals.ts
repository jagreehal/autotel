/**
 * Typed model judgments on finished requests ("signals"). Experimental: it
 * rides the AI SDK's `experimental_decide` model contract.
 *
 * A signal is a question about a request, answered by a decision model as a
 * typed value with a confidence: `signals.fault.value = 'upstream'`,
 * `signals.fault.confidence = 0.93`. You can group by it, alert on it, and use
 * it to keep requests that tail sampling would have dropped.
 *
 * You bring the model: autotel picks no provider and reads no key.
 *
 * Where answers land. A span is immutable once ended, and a model call is
 * async, so a fresh answer cannot be written onto the request span before the
 * span leaves the pipeline. Answers therefore go on a `signals {span name}`
 * child span in the same trace, which also parents the model call. Answers
 * served from `cacheKey` are synchronous and go straight onto the request span.
 *
 * Keep. Tail sampling is decided per span when the span ends. A cached answer
 * whose `keep` holds marks the request span kept before tail sampling sees it.
 * A fresh answer arrives too late for that: the request span and its children
 * may already be dropped. The signals span is never dropped, so when `keep`
 * holds on a dropped request it carries the request's (redacted) attributes
 * under `signals.event.*`, the closest thing to keeping the event.
 *
 * @example
 * ```ts
 * import { init } from 'autotel';
 * import { createSignals, defineSignal } from 'autotel-genai/signals';
 *
 * const fault = defineSignal({
 *   name: 'fault',
 *   when: (e) => (e.status ?? 0) >= 500,
 *   ask: 'Who is responsible for this failure?',
 *   choice: { client: 'Bad input', app: 'Our own code', upstream: 'A dependency failed' },
 * });
 *
 * init({ service: 'api', spanEnrichers: [createSignals({ model, signals: [fault] })] });
 * ```
 */

import {
  context,
  SpanStatusCode,
  trace,
  type Attributes,
  type AttributeValue,
  type Context,
  type Span,
} from '@opentelemetry/api';
import type { ReadableSpan, SpanProcessor } from '@opentelemetry/sdk-trace';
import {
  AUTOTEL_SAMPLING_TAIL_EVALUATED,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  createAttributeRedactor,
  TokenBucketRateLimiter,
  type AttributeRedactorConfig,
  type AttributeRedactorPreset,
} from 'autotel';
import {
  traceDecisionModel,
  type AiSdkDecisionAnswer,
  type AiSdkDecisionCall,
  type AiSdkDecisionModel,
  type AiSdkDecisionQuestion,
  type AiSdkDecisionState,
  type WrapDecisionModelOptions,
} from './ai-sdk-decide.js';
import {
  answersSignal,
  toVerdict,
  type Signal,
  type SignalInput,
  type Verdict,
} from './signal-definition.js';
import { asNumber, asString } from './values.js';

export { defineSignal, toVerdict } from './signal-definition.js';
export type {
  BooleanSignalInput,
  BooleanVerdict,
  ChoiceSignalInput,
  ChoiceVerdict,
  DefineSignal,
  ScoreSignalInput,
  ScoreVerdict,
  Signal,
  SignalAnswer,
  SignalInput,
  Verdict,
} from './signal-definition.js';
export { errorFingerprint } from './error-fingerprint.js';
export { knownError } from './known-error.js';
export type { KnownErrorCatalog, KnownErrorEntry } from './known-error.js';

export interface SignalsOptions {
  /** AI SDK decision model (`DecisionModelV4`). Required: there is no default. */
  model: AiSdkDecisionModel;
  signals: Signal[];
  /** Model calls per minute across all signals; over budget, requests go unjudged. */
  budget?: {
    /** @default 600 */
    perMinute?: number;
    /** Pause after three failed calls in a row, in milliseconds. @default 30000 */
    cooldownMs?: number;
    /** Calls in flight at once; past it, requests go unjudged rather than queue. @default 16 */
    maxConcurrent?: number;
  };
  /** Per-call timeout in milliseconds. @default 2000 */
  timeoutMs?: number;
  /** Verdicts kept for `cacheKey` reuse. @default 1000 */
  cacheSize?: number;
  /**
   * How long a cached verdict is reused, in milliseconds, so an outage that
   * cleared stops reading as one. @default 300000
   */
  cacheTtlMs?: number;
  /**
   * What the model reads. Defaults to the request's attributes after redaction,
   * minus `autotel.*` internals. Pick fields to bound tokens and what leaves
   * the process.
   */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- any JSON the caller wants the model to read; only serialized.
  state?: (event: SignalInput) => Record<string, unknown> | string;
  /** Larger states (JSON characters) are skipped. @default 100000 */
  maxStateChars?: number;
  /**
   * Redaction applied to attributes before they reach the model. Request spans
   * reach this processor before the export pipeline's redactor runs, so this is
   * the only redaction the model's input gets. `false` sends them as they are.
   * @default 'default'
   */
  redact?: AttributeRedactorConfig | AttributeRedactorPreset | false;
  /** Passed to {@link wrapDecisionModel} for the model call's span. */
  decision?: WrapDecisionModelOptions;
}

export interface SignalsStats {
  /** Model calls made. */
  calls: number;
  /** Requests with due signals left unjudged: budget, breaker, concurrency or state size. */
  skipped: number;
  /** Model calls that failed or timed out. */
  errors: number;
  /** Questions the model declined. They record no verdict and are not failures. */
  refused: number;
  /** Verdicts served through `cacheKey` without a call of their own. */
  cached: number;
  /** Input tokens the model reported. */
  inputTokens: number;
  /** Requests kept by a signal. */
  kept: number;
}

export interface SignalsProcessor extends SpanProcessor {
  stats(): SignalsStats;
}

const TRACER = 'autotel-genai/signals';
/** One slow call is not an outage. */
const FAILURES_TO_PAUSE = 3;
/** Seconds of budget held for a burst, so an idle minute is not spent at once. */
const BURST_SECONDS = 10;

/** A finished request span, as the signals see it. */
interface JudgedRequest {
  span: ReadableSpan;
  event: SignalInput;
  attributes: Attributes;
  /** Tail sampling already dropped it. */
  dropped: boolean;
  /** Already in `stats.kept`, through a cached verdict. */
  counted: boolean;
}

/** A due signal and where its verdict is cached, if it is. */
interface Question {
  signal: Signal;
  cacheId: string | undefined;
}

/** What one model call answered; empty when it failed. */
interface Answered {
  verdicts: Map<string, Verdict>;
  modelId?: string;
}

function durationMs(span: ReadableSpan): number {
  const [s, ns] = span.duration;
  return s * 1000 + ns / 1e6;
}

function verdictAttributes(
  name: string,
  verdict: Verdict,
  kept: boolean,
): Attributes {
  const attrs: Attributes = { [`signals.${name}.value`]: verdict.value };
  if (verdict.confidence !== undefined)
    attrs[`signals.${name}.confidence`] = verdict.confidence;
  if ('score' in verdict) attrs[`signals.${name}.score`] = verdict.score;
  if (kept) attrs[`signals.${name}.kept`] = true;
  return attrs;
}

/**
 * A span processor that judges finished request spans. Register it with
 * `init({ spanEnrichers: [createSignals(...)] })` so it runs before tail
 * sampling and export. All signals due for one request go into one call.
 * Any failure, timeout or exhausted budget leaves the request as it was.
 */
export function createSignals(options: SignalsOptions): SignalsProcessor {
  const names = new Set<string>();
  for (const signal of options.signals) {
    if (names.has(signal.name))
      throw new Error(
        `[autotel-genai/signals] duplicate signal name "${signal.name}"`,
      );
    names.add(signal.name);
  }

  const model = traceDecisionModel(options.model, options.decision);
  const timeoutMs = options.timeoutMs ?? 2000;
  const maxStateChars = options.maxStateChars ?? 100_000;
  const cooldownMs = options.budget?.cooldownMs ?? 30_000;
  const maxConcurrent = options.budget?.maxConcurrent ?? 16;
  const cacheSize = options.cacheSize ?? 1000;
  const cacheTtlMs = options.cacheTtlMs ?? 300_000;
  const redact =
    options.redact === false
      ? undefined
      : createAttributeRedactor(options.redact ?? 'default');
  const perSecond = (options.budget?.perMinute ?? 600) / 60;
  const limiter = new TokenBucketRateLimiter({
    maxEventsPerSecond: perSecond,
    burstCapacity: Math.max(1, perSecond * BURST_SECONDS),
  });

  const cache = new Map<string, { verdict: Verdict; expiresAt: number }>();
  /** Running calls by cache id, for requests that end while one is out. */
  const running = new Map<string, Promise<Answered>>();
  const pending = new Set<Promise<void>>();
  const stats: SignalsStats = {
    calls: 0,
    skipped: 0,
    errors: 0,
    refused: 0,
    cached: 0,
    inputTokens: 0,
    kept: 0,
  };
  let calling = 0;
  let failures = 0;
  let pausedUntil = 0;

  function recall(cacheId: string): Verdict | undefined {
    const entry = cache.get(cacheId);
    if (!entry) return undefined;
    if (entry.expiresAt > Date.now()) return entry.verdict;
    cache.delete(cacheId);
    return undefined;
  }

  function remember(cacheId: string, verdict: Verdict): void {
    cache.delete(cacheId);
    cache.set(cacheId, { verdict, expiresAt: Date.now() + cacheTtlMs });
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
  }

  function inputFor(
    span: ReadableSpan,
  ): Pick<JudgedRequest, 'event' | 'attributes'> {
    const attributes: Attributes = {};
    // A span that only called recordException() has its error in the event.
    const thrown = span.events.findLast((e) => e.name === 'exception');
    const recorded: Attributes = { ...span.attributes };
    for (const key of ['exception.type', 'exception.message'])
      recorded[key] ??= thrown?.attributes?.[key];
    for (const [key, value] of Object.entries(recorded)) {
      if (key.startsWith('autotel.') || key.startsWith('signals.')) continue;
      if (value === undefined) continue;
      // SAFETY: a redactor replaces text inside a value and keeps its shape.
      attributes[key] = redact
        ? (redact(key, value, recorded) as AttributeValue)
        : value;
    }
    const event: SignalInput = {
      ...attributes,
      name: redact ? String(redact('name', span.name, recorded)) : span.name,
      error: span.status.code === SpanStatusCode.ERROR,
      durationMs: durationMs(span),
    };
    const status = asNumber(span.attributes['http.response.status_code']);
    if (status !== undefined) event.status = status;
    return { event, attributes };
  }

  /** The state to send, or `undefined` when this request goes unjudged. */
  function admit(event: SignalInput): AiSdkDecisionState | undefined {
    // Checked before the state is built: under a spike most requests stop
    // here, and a skip must not cost a serialization.
    if (
      Date.now() < pausedUntil ||
      calling >= maxConcurrent ||
      limiter.getAvailableTokens() < 1
    )
      return undefined;
    const raw = options.state ? options.state(event) : event;
    const plain = asString(raw);
    const text = plain ?? JSON.stringify(raw);
    if (text.length > maxStateChars) return undefined;
    limiter.tryConsume();
    return plain === undefined
      ? [{ type: 'json', value: JSON.parse(text) }]
      : [{ type: 'text', text }];
  }

  /** Call the model under `span`. Never rejects: a failure answers nothing. */
  async function callModel(
    span: Span,
    state: AiSdkDecisionState,
    questions: Question[],
  ): Promise<Answered> {
    const answered: Answered = { verdicts: new Map() };
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    calling++;
    stats.calls++;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`signals timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });
      const call = context.with(trace.setSpan(context.active(), span), () =>
        model.doDecide({
          state,
          questions: Object.fromEntries(
            questions.map(({ signal }) => [signal.name, signal.question]),
          ),
          abortSignal: controller.signal,
        }),
      );
      const result = await Promise.race([call, timeout]);
      failures = 0;
      stats.inputTokens += result.usage?.inputTokens ?? 0;
      answered.modelId = result.response?.modelId;
      for (const { signal, cacheId } of questions) {
        const answer = result.answers[signal.name];
        if (answer?.type === 'refusal') stats.refused++;
        if (!answer || !answersSignal(signal, answer)) continue;
        const verdict = toVerdict(signal, answer);
        if (cacheId !== undefined) remember(cacheId, verdict);
        answered.verdicts.set(signal.name, verdict);
      }
    } catch (error) {
      stats.errors++;
      failures++;
      if (failures >= FAILURES_TO_PAUSE) pausedUntil = Date.now() + cooldownMs;
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      clearTimeout(timer);
      calling--;
      for (const { cacheId } of questions)
        if (cacheId !== undefined) running.delete(cacheId);
    }
    return answered;
  }

  /**
   * Answer a request's questions on a `signals` child span: `toAsk` with a call
   * of its own, `joined` from calls another request already has out.
   */
  async function judge(
    request: JudgedRequest,
    toAsk: Question[],
    joined: Array<[signal: Signal, call: Promise<Answered>]>,
  ): Promise<void> {
    const { event } = request;
    const parent = trace.setSpanContext(
      context.active(),
      request.span.spanContext(),
    );
    const open = () =>
      trace
        .getTracer(TRACER)
        .startSpan(`signals ${request.span.name}`, {}, parent);

    let span: Span | undefined;
    let answered: Answered = { verdicts: new Map() };
    const state = toAsk.length > 0 ? attempt(() => admit(event)) : undefined;
    if (state) {
      span = open();
      const call = callModel(span, state, toAsk);
      for (const { cacheId } of toAsk)
        if (cacheId !== undefined) running.set(cacheId, call);
      answered = await call;
    } else if (toAsk.length > 0) {
      stats.skipped++;
    }

    // A copy: the call's own map is shared with the requests that joined it.
    const verdicts = new Map(answered.verdicts);
    let { modelId } = answered;
    for (const [signal, call] of joined) {
      const shared = await call;
      const verdict = shared.verdicts.get(signal.name);
      if (!verdict) continue;
      stats.cached++;
      verdicts.set(signal.name, verdict);
      modelId ??= shared.modelId;
    }

    if (verdicts.size > 0) {
      span ??= open();
      record(span, request, verdicts);
      if (modelId) span.setAttribute('signals.model', modelId);
    }
    span?.end();
  }

  function record(
    span: Span,
    request: JudgedRequest,
    verdicts: Map<string, Verdict>,
  ): void {
    let keep = false;
    for (const signal of options.signals) {
      const verdict = verdicts.get(signal.name);
      if (!verdict) continue;
      const kept = attempt(() => signal.keep?.(verdict)) === true;
      keep ||= kept;
      span.setAttributes(verdictAttributes(signal.name, verdict, kept));
    }
    if (!keep) return;
    if (!request.counted) stats.kept++;
    // The request span left the pipeline before the answer came back. When
    // tail sampling dropped it, carry what the model judged.
    if (!request.dropped) return;
    span.setAttribute('signals.event.dropped', true);
    for (const [key, value] of Object.entries(request.attributes))
      if (value !== undefined) span.setAttribute(`signals.event.${key}`, value);
  }

  return {
    stats: () => ({ ...stats }),

    onStart(_span: Span, _context: Context): void {},

    onEnd(span: ReadableSpan): void {
      // User callbacks (`when`, `cacheKey`, `keep`) run here, inside the
      // app's own span.end(), which does not catch processor errors.
      try {
        consider(span);
      } catch {
        stats.errors++;
      }
    },

    forceFlush: drain,
    shutdown: drain,
  };

  // Requests that end while it waits start calls of their own, so it loops
  // until none are left.
  async function drain(): Promise<void> {
    while (pending.size > 0) await Promise.all(pending);
  }

  /** Run a user callback; one that throws counts as an error and yields nothing. */
  function attempt<T>(callback: () => T): T | undefined {
    try {
      return callback();
    } catch {
      stats.errors++;
      return undefined;
    }
  }

  function consider(span: ReadableSpan): void {
    // A request is a local root: no parent, or a parent in another process.
    const parent = span.parentSpanContext;
    if (parent && !parent.isRemote) return;

    const { event, attributes } = inputFor(span);
    const due = options.signals.filter((s) => !s.when || s.when(event));
    if (due.length === 0) return;

    // Cached verdicts are known now, so they go on the request span itself,
    // before tail sampling reads it. Same mutation the other enrichers use.
    // SAFETY: only the type is readonly; the SDK reads this object at export.
    const written = span.attributes as Attributes;
    const toAsk: Question[] = [];
    const joined: Array<[signal: Signal, call: Promise<Answered>]> = [];
    let counted = false;
    for (const signal of due) {
      const key = signal.cacheKey?.(event);
      const cacheId = key === undefined ? undefined : `${signal.name}\0${key}`;
      const hit = cacheId === undefined ? undefined : recall(cacheId);
      if (!hit) {
        const call = cacheId === undefined ? undefined : running.get(cacheId);
        if (call) joined.push([signal, call]);
        else toAsk.push({ signal, cacheId });
        continue;
      }
      stats.cached++;
      const kept = signal.keep?.(hit) === true;
      Object.assign(written, verdictAttributes(signal.name, hit, kept));
      if (kept) {
        if (!counted) stats.kept++;
        counted = true;
        written[AUTOTEL_SAMPLING_TAIL_EVALUATED] = true;
        written[AUTOTEL_SAMPLING_TAIL_KEEP] = true;
      }
    }
    if (toAsk.length === 0 && joined.length === 0) return;

    const dropped =
      written[AUTOTEL_SAMPLING_TAIL_EVALUATED] === true &&
      written[AUTOTEL_SAMPLING_TAIL_KEEP] === false;
    // Detached, so a rejection here would be unhandled and end the process.
    const job = judge(
      { span, event, attributes, dropped, counted },
      toAsk,
      joined,
    ).catch(() => {
      stats.errors++;
    });
    pending.add(job);
    void job.finally(() => pending.delete(job));
  }
}

/**
 * A decision model that answers from a function instead of a provider, for
 * tests and playgrounds without a key. `calls` records every request.
 */
export function scriptedDecisionModel(
  answer: (
    name: string,
    question: AiSdkDecisionQuestion,
    state: AiSdkDecisionState,
  ) => AiSdkDecisionAnswer,
  modelId = 'scripted',
): AiSdkDecisionModel & {
  calls: Array<{
    state: AiSdkDecisionState;
    questions: Record<string, AiSdkDecisionQuestion>;
  }>;
} {
  const calls: Array<{
    state: AiSdkDecisionState;
    questions: Record<string, AiSdkDecisionQuestion>;
  }> = [];
  return {
    provider: 'scripted',
    modelId,
    calls,
    doDecide({ state, questions }: AiSdkDecisionCall) {
      calls.push({ state, questions });
      const answers: Record<string, AiSdkDecisionAnswer> = {};
      for (const [name, question] of Object.entries(questions))
        answers[name] = answer(name, question, state);
      return Promise.resolve({ answers, response: { modelId } });
    },
  };
}
