/**
 * Assert on spans a service in another process sent to the devtools receiver.
 *
 * `autotel/testing` collects spans in the test's own process. A test that drives
 * a service running elsewhere (a container, a dev server, a worker) cannot see
 * that service's spans that way, but the receiver can: the service exports to
 * it, and `GET /v1/traces` reads back what actually arrived. These helpers poll
 * that readback, so a test can say "the order service ran this query, under my
 * trace" and fail with what was received instead of a timeout.
 *
 * Plain `fetch`, no OTel dependency, so it runs in any test runner.
 *
 * @example
 * ```ts
 * import { clearTraces, waitForSpan } from 'autotel-devtools/testing';
 *
 * beforeEach(() => clearTraces());
 *
 * it('stores the order', async () => {
 *   await fetch(`${API}/orders`, { method: 'POST', headers: traceHeaders() });
 *   const span = await waitForSpan({ traceId, service: 'orders', name: /INSERT/ });
 *   expect(span.attributes['db.statement']).toContain('INSERT INTO orders');
 * });
 * ```
 */

import type { SpanData, TraceData } from '../server/types';

export type { SpanData, TraceData };

/** Where the receiver listens. Defaults to the devtools CLI's OTLP/HTTP port. */
export interface ReadbackOptions {
  /** Base URL of the receiver. Default `http://127.0.0.1:4318`. */
  endpoint?: string;
  /** Injected for tests; defaults to global `fetch`. */
  fetch?: typeof fetch;
  /** Aborts the request and the read of its body. */
  signal?: AbortSignal;
}

export interface SpanQuery {
  /** Only spans of this trace: the test's own trace id, to ignore other tests' traffic. */
  traceId?: string;
  /** Exact name, or a pattern. */
  name?: string | RegExp;
  /** `service.name` of the process that emitted the span. */
  service?: string;
  /** Every listed attribute must equal the span's value. */
  attributes?: SpanData['attributes'];
}

const DEFAULT_ENDPOINT = 'http://127.0.0.1:4318';

function base(options: ReadbackOptions | undefined): string {
  return (options?.endpoint ?? DEFAULT_ENDPOINT).replace(/\/+$/, '');
}

async function request(
  method: 'GET' | 'DELETE',
  options: ReadbackOptions | undefined,
): Promise<Response> {
  const doFetch = options?.fetch ?? fetch;
  const url = `${base(options)}/v1/traces`;
  let res: Response;
  try {
    res = await doFetch(url, {
      method,
      signal: options?.signal,
    });
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new Error(
      `No devtools receiver at ${base(options)}. Start one with \`npx autotel-devtools\`, or pass its URL as \`endpoint\`.`,
      { cause: error },
    );
  }
  if (!res.ok) throw new Error(`${method} ${url} answered ${res.status}`);
  return res;
}

/** Every span the receiver holds, across traces. */
export async function fetchSpans(
  options?: ReadbackOptions,
): Promise<SpanData[]> {
  const res = await request('GET', options);
  // SAFETY: the receiver serializes its own TraceData; nothing else answers here.
  const body = (await res.json()) as { traces?: TraceData[] };
  return (body.traces ?? []).flatMap((t) => t.spans);
}

/** Empty the receiver, so one test's spans never satisfy the next test's query. */
export async function clearTraces(options?: ReadbackOptions): Promise<void> {
  await request('DELETE', options);
}

/** Equal scalars, or arrays with equal entries in order: decoded arrays are never the same object. */
function sameValue(
  actual: SpanData['attributes'][string],
  expected: SpanData['attributes'][string],
): boolean {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    return (
      actual.length === expected.length &&
      actual.every((item, i) => item === expected[i])
    );
  }
  return actual === expected;
}

export function matchesSpan(span: SpanData, query: SpanQuery): boolean {
  if (query.traceId && span.traceId !== query.traceId.toLowerCase())
    return false;
  if (query.name !== undefined) {
    // A copy without the g and y flags: their lastIndex would make test() alternate.
    const ok =
      typeof query.name === 'string'
        ? span.name === query.name
        : new RegExp(
            query.name.source,
            query.name.flags.replace(/[gy]/g, ''),
          ).test(span.name);
    if (!ok) return false;
  }
  if (query.service && span.attributes['service.name'] !== query.service) {
    return false;
  }
  for (const [key, value] of Object.entries(query.attributes ?? {})) {
    if (!sameValue(span.attributes[key], value)) return false;
  }
  return true;
}

/** Spans the receiver holds now that match `query`. */
export async function findSpans(
  query: SpanQuery,
  options?: ReadbackOptions,
): Promise<SpanData[]> {
  return (await fetchSpans(options)).filter((span) => matchesSpan(span, query));
}

/** How long to wait, and how often to ask. */
export interface WaitOptions extends ReadbackOptions {
  timeoutMs?: number;
  /** Default 100. */
  intervalMs?: number;
}

/** Read the receiver until `check` returns a value, or the deadline passes. */
async function pollSpans<T>(
  options: WaitOptions | undefined,
  timeoutMs: number,
  check: (spans: SpanData[]) => T | undefined,
): Promise<{ found?: T; spans: SpanData[]; stalled: boolean }> {
  const intervalMs = options?.intervalMs ?? 100;
  const deadline = Date.now() + timeoutMs;
  let spans: SpanData[] = [];
  let answered = false;
  const caller = options?.signal;
  for (;;) {
    caller?.throwIfAborted();
    // The deadline bounds each request and the read of its body; the caller's signal still cancels.
    const deadlineSignal = AbortSignal.timeout(
      Math.max(1, deadline - Date.now()),
    );
    try {
      spans = await fetchSpans({
        ...options,
        signal: caller
          ? AbortSignal.any([caller, deadlineSignal])
          : deadlineSignal,
      });
    } catch (error) {
      if (caller?.aborted) throw caller.reason;
      if (!deadlineSignal.aborted) throw error;
      // The last read may be cut short by the deadline; only silence is a stall.
      return { spans, stalled: !answered };
    }
    answered = true;
    const found = check(spans);
    if (found !== undefined) return { found, spans, stalled: false };
    if (Date.now() >= deadline) return { spans, stalled: false };
    await pause(Math.min(intervalMs, deadline - Date.now()), caller);
  }
}

function stalledNote(stalled: boolean, options: WaitOptions | undefined) {
  return stalled
    ? `\nThe receiver at ${base(options)} did not answer within the deadline.`
    : '';
}

/**
 * Poll until a span matching `query` arrives, and return it.
 *
 * Exporters batch, so a span lands some time after the request that caused it
 * returned; polling is the honest wait. On timeout the error lists what the
 * trace did receive, which is usually the answer (a renamed span, a missing
 * attribute, a service that started its own trace).
 */
export async function waitForSpan(
  query: SpanQuery,
  options?: WaitOptions,
): Promise<SpanData> {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const { found, spans, stalled } = await pollSpans(options, timeoutMs, (all) =>
    all.find((span) => matchesSpan(span, query)),
  );
  if (found) return found;
  const inTrace = query.traceId
    ? spans.filter((s) => s.traceId === query.traceId!.toLowerCase())
    : spans;
  throw new Error(
    `No span matched ${describeQuery(query)} within ${timeoutMs}ms.${describeReceived(query.traceId, inTrace, spans)}${stalledNote(stalled, options)}`,
  );
}

export interface WaitForDistributedTraceOptions extends WaitOptions {
  /** The span that says the flow has finished: a name, a pattern, or a query. */
  until?: string | RegExp | Omit<SpanQuery, 'traceId'>;
  /** How long no new span may arrive before the trace counts as finished. Default 1000. */
  settleMs?: number;
}

/**
 * Wait for everything a trace caused, across processes, and return its spans.
 *
 * Waits for `until` when given, then until no new span has arrived for
 * `settleMs`; a span later than that is not waited for. Work a queue consumer
 * did in its own trace is included when it ran beneath a span that links back
 * to this one. A handler that takes a whole batch runs beside those spans, so
 * wait for one of them instead. Throws at `timeoutMs` (default 10000) rather
 * than return a trace that was still growing, and when the receiver drops spans
 * it had returned.
 *
 * @example
 * ```ts
 * const trace = await waitForDistributedTrace(traceId, { until: 'order.settled' });
 * ```
 */
export async function waitForDistributedTrace(
  traceId: string,
  options?: WaitForDistributedTraceOptions,
): Promise<SpanData[]> {
  const timeoutMs = options?.timeoutMs ?? 10_000;
  const settleMs = options?.settleMs ?? 1000;
  const until =
    typeof options?.until === 'string' || options?.until instanceof RegExp
      ? { name: options.until }
      : options?.until;
  let trace: SpanData[] = [];
  let changedAt = Date.now();
  let reached = false;
  const { found, spans, stalled } = await pollSpans(
    options,
    timeoutMs,
    (all) => {
      const next = causedBy(traceId.toLowerCase(), all);
      const held = new Set(next.map((span) => keyOf(span)));
      const dropped = trace.filter((span) => !held.has(keyOf(span)));
      if (dropped.length > 0) {
        throw new Error(
          `The receiver no longer holds ${dropped.length} span(s) of trace ${traceId}. Something cleared it, or newer traces took their place: raise AUTOTEL_MAX_TRACE_COUNT on the receiver.`,
        );
      }
      if (next.length !== trace.length) changedAt = Date.now();
      trace = next;
      reached = until
        ? trace.some((span) => matchesSpan(span, until))
        : trace.length > 0;
      return reached && Date.now() - changedAt >= settleMs ? trace : undefined;
    },
  );
  if (found) return found;
  const why = reached
    ? `no ${settleMs}ms passed without a new span`
    : until
      ? `no span matched ${describeQuery(until)}`
      : 'no span arrived';
  const hint =
    until && !reached
      ? hintFor(trace, spans, (s) => matchesSpan(s, until))
      : '';
  throw new Error(
    `Trace ${traceId} is incomplete after ${timeoutMs}ms: ${why}.${describeReceived(traceId, trace, spans)}${hint}${stalledNote(stalled, options)}`,
  );
}

/** Where a span that matches `until` went instead, when the spans show it. */
function hintFor(
  trace: SpanData[],
  spans: SpanData[],
  matches: (span: SpanData) => boolean,
): string {
  if (trace.length === 0) return '';
  const elsewhere = spans.filter((span) => matches(span));
  const traceIds = new Set(trace.map((span) => span.traceId));
  if (elsewhere.some((span) => traceIds.has(span.traceId))) {
    return '\nA matching span ran beside the span that links to this trace, as a batch handler does: wait for the linked span instead.';
  }
  return elsewhere.some((span) => isOrphaned(span, spans))
    ? '\nA matching span arrived in a trace that starts at a message consumer: did a hop drop traceparent?'
    : '';
}

interface SpanRef {
  traceId: string;
  spanId: string;
}

/** A span id is unique only within its trace: two Lambda environments can repeat one. */
const keyOf = ({ traceId, spanId }: SpanRef) => `${traceId}:${spanId}`;

/** The spans that led to this one: its parent, then what it links to. */
function causesOf({ traceId, parentSpanId, links = [] }: SpanData): SpanRef[] {
  return parentSpanId ? [{ traceId, spanId: parentSpanId }, ...links] : links;
}

/** True when `span` traces back to a consumer that was given no context to continue. */
function isOrphaned(span: SpanData, spans: SpanData[]): boolean {
  const byKey = new Map(spans.map((s) => [keyOf(s), s]));
  const seen = new Set<string>();
  let origin = span;
  while (!seen.has(keyOf(origin))) {
    seen.add(keyOf(origin));
    const [cause] = causesOf(origin);
    origin = (cause && byKey.get(keyOf(cause))) ?? origin;
  }
  return origin.kind === 'CONSUMER' && causesOf(origin).length === 0;
}

/**
 * The spans of `traceId`, plus any span that links to one of them and what ran
 * beneath it. Not the rest of the linking trace: a poll loop handles other
 * tests' messages in the same trace.
 */
function causedBy(traceId: string, spans: SpanData[]): SpanData[] {
  const kept = new Set<string>();
  for (let size = -1; size !== kept.size;) {
    size = kept.size;
    for (const span of spans) {
      if (
        span.traceId === traceId ||
        causesOf(span).some(
          (cause) => cause.traceId === traceId || kept.has(keyOf(cause)),
        )
      ) {
        kept.add(keyOf(span));
      }
    }
  }
  return spans.filter((span) => kept.has(keyOf(span)));
}

/** Wait `ms`, or reject with the caller's reason as soon as `signal` aborts. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function describeQuery(query: SpanQuery): string {
  return JSON.stringify(query, (_k, v) =>
    v instanceof RegExp ? v.toString() : v,
  );
}

function describeReceived(
  traceId: string | undefined,
  inTrace: SpanData[],
  all: SpanData[],
): string {
  const scope = traceId ? `trace ${traceId}` : 'the receiver';
  if (inTrace.length === 0) {
    return traceId && all.length > 0
      ? `\n${scope} received nothing, but ${all.length} span(s) arrived in other traces: did a hop drop traceparent?`
      : `\n${scope} received nothing.`;
  }
  const seen = inTrace
    .slice(0, 20)
    .map((s) => `  ${s.attributes['service.name'] ?? '?'}: ${s.name}`);
  return `\n${scope} received ${inTrace.length} span(s):\n${seen.join('\n')}${inTrace.length > 20 ? '\n  ...' : ''}`;
}
