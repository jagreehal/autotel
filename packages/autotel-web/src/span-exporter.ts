/**
 * Browser span export over OTLP/JSON, with delivery that survives a bad
 * network.
 *
 * The naive version — post and hope — loses everything on a flaky connection,
 * an offline tab, or a collector that 503s for a minute, and loses it silently:
 * nothing on the page notices, and the backend cannot distinguish spans that
 * were dropped from a user who never showed up. So sends are retried with
 * jittered backoff, held while offline, and bounded so an unreachable collector
 * costs memory but never unbounded memory.
 *
 * The one failure that is *not* retried indefinitely is a request that dies
 * before any HTTP status while the browser reports itself online. That is
 * almost always an ad blocker, an extension, or a CORS misconfiguration —
 * deterministic, not transient — so after a few of them the exporter stops and
 * waits for an `online` event rather than retrying something that will never
 * work.
 *
 * `sendBeacon` is used only on the way out. It cannot report an outcome, so
 * there is nothing to retry against; while the page is alive `fetch` is worth
 * the extra bytes for the status code alone.
 */

import {
  awaitingJoinSession,
  getSessionAttributes,
  samplingKeyFor,
  settledSessionId,
} from './session';
// Type only: the sink is injected so this module never imports the emitters.
import type { EventTrace } from './emit-event';
import { ambientAttributes } from './ambient';
import { otlpEndpointFor, type OtlpSignal } from './otlp-endpoint';
import { sampleByKey } from './sampling';
import { RESOURCE, SESSION } from './semconv';
import { asRecord, asString, readProperty } from './values';

/** Retries for one batch before it is given up on. */
const MAX_RETRIES = 8;
/** The longest `Retry-After` honoured; a batch asked to wait longer is dropped. */
const MAX_RETRY_AFTER_MS = 10 * 60_000;
const TRANSIENT_STATUS = new Set([408, 429, 502, 503, 504]);
/** Consecutive responseless failures before the exporter stops trying. */
const MAX_BLOCKED_FAILURES = 3;
/** Ceiling on a single backoff step. */
const MAX_BACKOFF_MS = 5 * 60 * 1000;
/** Spans held while delivery is failing. Oldest go first when it overflows. */
const MAX_QUEUED_SPANS = 1000;

/**
 * Per-signal delivery state. Traces and logs queue and retry independently — a
 * collector rejecting one is no reason to stop sending the other — but they
 * share the blocked-request count, because that describes the network rather
 * than the payload.
 */
/** An OTLP `AnyValue` as this exporter writes it. */
type OtlpAnyValue =
  | { boolValue: boolean }
  | { intValue: string }
  | { doubleValue: number }
  | { stringValue: string };

interface OtlpKeyValue {
  key: string;
  value: OtlpAnyValue;
}

/**
 * A queued span or log record, as far as this module reads it: session
 * settling reads `attributes`, log grouping reads `scope`. The rest of the
 * record rides along untouched to `JSON.stringify`.
 */
interface OtlpRecord {
  attributes?: OtlpKeyValue[];
  scope?: string;
}

interface SignalQueue {
  pending: OtlpRecord[];
  /**
   * The batch currently being retried, held apart from `pending` so that giving
   * up on it discards exactly it — and not the records queued behind it, which
   * have never been attempted.
   */
  retryBatch?: OtlpRecord[];
  retries: number;
  retryTimer?: ReturnType<typeof setTimeout>;
  inFlight: boolean;
}

const SIGNALS: OtlpSignal[] = ['traces', 'logs'];

function emptyQueue(): SignalQueue {
  return { pending: [], retries: 0, inFlight: false };
}

let debug = false;
let serviceName = 'browser';
let extraResource: Record<string, string> = {};
let exportEndpoint: string | undefined;
let queues = {
  traces: emptyQueue(),
  logs: emptyQueue(),
} satisfies Record<OtlpSignal, SignalQueue>;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let rawFetch: typeof globalThis.fetch | undefined;
/**
 * Which signals this exporter owns. Full mode runs the Web SDK for traces and
 * borrows only the log half, so it enables `logs` alone — otherwise every span
 * would be exported twice.
 */
let enabledSignals: Set<OtlpSignal> = new Set(SIGNALS);
/**
 * Fraction of sessions exported, 0..1. Applied to **every** signal.
 *
 * Sampling only the trace provider would keep a tenth of sessions' spans and
 * all of everyone's events and logs — not sampling, just a surprise bill, and
 * a session whose events survive while its spans do not is unreadable either
 * way. Hashing the session id means one visit is kept or dropped whole, across
 * signals, with no coordination.
 */
let sampleRate = 1;
let blockedFailures = 0;
let detachOnline: (() => void) | undefined;

/**
 * Jittered exponential backoff. Jitter matters more than the growth rate: without it
 * every tab that failed on the same collector blip retries in the same
 * millisecond and produces a second one.
 */
function backoffMs(attempt: number): number {
  const base = Math.min(MAX_BACKOFF_MS, 3000 * 2 ** attempt);
  return Math.ceil(base * (0.75 + Math.random() * 0.5));
}

function isOffline(): boolean {
  return globalThis.navigator?.onLine === false;
}

/**
 * Provide the unpatched fetch so the exporter bypasses instrumentation.
 * Must be called before init() patches window.fetch.
 */
export function setRawFetch(fn: typeof globalThis.fetch): void {
  rawFetch = fn;
}

export interface ExporterOptions {
  /** Signals this exporter owns. Defaults to both. */
  signals?: OtlpSignal[];
  /** Fraction of sessions to export, 0..1. Defaults to 1. */
  sampleRate?: number;
  /** Resource attributes besides `service.name`: version, environment. */
  resource?: Record<string, string>;
}

/**
 * Whether this session is in the sample. Falls back to keeping the record when
 * there is no session to hash — dropping telemetry because identity is missing
 * would silently lose the very first records of every visit.
 */
/**
 * A key for this page load, minted once and never exported.
 *
 * With sessions disabled there is no identity to hash, but drawing per record
 * would keep fragments of every page rather than a share of whole ones — which
 * is the failure session-consistent sampling exists to avoid, and a page you
 * only have a tenth of is a page you cannot read. A private key gives the same
 * consistency without putting an identifier on the wire.
 */
let pageKey: string | undefined;

function samplingKey(): string {
  const sessionId = getSessionAttributes()?.[SESSION.ID];
  if (sessionId !== undefined) return samplingKeyFor(sessionId);
  pageKey ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return pageKey;
}

export function sampled(): boolean {
  if (sampleRate >= 1) return true;
  if (sampleRate <= 0) return false;
  return sampleByKey(samplingKey(), sampleRate);
}

/**
 * Session sample rate for lean mode without an exporter, where it drives the
 * `traceparent` sampled flag.
 */
export function setSampleRate(rate: number): void {
  sampleRate = rate;
}

export function configureExporter(
  service: string,
  endpoint: string,
  enableDebug = false,
  options?: ExporterOptions,
): void {
  debug = enableDebug;
  serviceName = service;
  extraResource = options?.resource ?? {};
  enabledSignals = new Set(options?.signals ?? SIGNALS);
  sampleRate = options?.sampleRate ?? 1;
  // Stored unresolved; each signal derives its own path.
  exportEndpoint = endpoint;
  if (!flushTimer) {
    flushTimer = setInterval(() => flushSpans(), 2000);
  }
  if (!detachOnline && globalThis.window !== undefined) {
    // Coming back online is the one signal worth clearing the breaker for: the
    // condition that made every send fail may genuinely be gone.
    const onOnline = (): void => {
      blockedFailures = 0;
      for (const signal of SIGNALS) {
        const queue = queues[signal];
        queue.retries = 0;
        if (queue.retryTimer !== undefined) {
          clearTimeout(queue.retryTimer);
          queue.retryTimer = undefined;
        }
      }
      flushSpans();
    };
    // Hold the window this listener went on rather than reading the global
    // again at detach time: teardown can run once that global is gone, and
    // dereferencing it there threw out of the reset.
    const target = window;
    target.addEventListener('online', onOnline);
    detachOnline = () => target.removeEventListener('online', onOnline);
  }
}

export function recordSpan(
  traceId: string,
  spanId: string,
  name: string,
  startMs: number,
  endMs: number,
  attrs?: Record<string, string | number>,
  failed?: boolean,
): void {
  if (exportEndpoint === undefined || !enabledSignals.has('traces')) return;
  if (!sampled()) return;
  if (debug)
    console.log(`[autotel-web] recordSpan: ${name} (${traceId.slice(0, 8)}…)`);
  // Session attributes ride on the span rather than the resource: the resource
  // identifies the service, and a value that changes every 30 minutes there
  // would fragment it in every backend that keys on resource identity.
  const merged = {
    ...ambientAttributes(),
    ...attrs,
    ...getSessionAttributes(),
  };
  const attributes =
    Object.keys(merged).length > 0 ? otlpAttributes(merged) : undefined;
  enqueue('traces', {
    traceId,
    spanId,
    name,
    kind: 3, // CLIENT
    startTimeUnixNano: String(Math.round(startMs * 1_000_000)),
    endTimeUnixNano: String(Math.round(endMs * 1_000_000)),
    attributes,
    // OTLP/JSON's enum value for ERROR. Unset otherwise, as the spec has it.
    ...(failed && { status: { code: 2 } }),
  });
  // Flush immediately — browser spans are infrequent.
  flushSpans();
}

function enqueue<R extends OtlpRecord>(signal: OtlpSignal, record: R): void {
  const queue = queues[signal];
  queue.pending.push(record);
  if (queue.pending.length > MAX_QUEUED_SPANS) {
    // Drop the oldest: in a queue that is not draining, the newest records are
    // the ones describing whatever is going wrong now.
    queue.pending = queue.pending.slice(-MAX_QUEUED_SPANS);
  }
}

function resourceAttributes(): OtlpKeyValue[] {
  return [
    { key: RESOURCE.SERVICE_NAME, value: { stringValue: serviceName } },
    ...Object.entries(extraResource).map(([key, value]) => ({
      key,
      value: { stringValue: value },
    })),
  ];
}

/** OTLP attribute list from a flat record. */
function otlpAttributes(
  values: Record<string, string | number | boolean>,
): OtlpKeyValue[] {
  return Object.entries(values).map(([key, value]) => ({
    key,
    value: otlpValue(value),
  }));
}

/** An OTLP `AnyValue`. Numbers keep their type — an int is not a double. */
function otlpValue(value: string | number | boolean): OtlpAnyValue {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- discriminating an already-typed OTel attribute value; the union is what the wire format carries
  if (typeof value === 'boolean') return { boolValue: value };
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- as above: an int and a double are different OTLP fields
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { intValue: String(value) }
      : { doubleValue: value };
  }
  return { stringValue: value };
}

/**
 * A record stamped with a stand-in session id while the owning join's SDK was
 * still starting, re-stamped with the vendor's session now that it exists, so
 * the start of a visit is filed under the same session as the rest of it.
 */
function settleSession(record: OtlpRecord): OtlpRecord {
  if (!record.attributes) return record;
  let changed = false;
  const attributes = record.attributes.map((attribute) => {
    const id = asString(readProperty(attribute.value, 'stringValue'));
    if (attribute.key !== SESSION.ID || id === undefined) return attribute;
    const settled = settledSessionId(id);
    if (settled === id) return attribute;
    changed = true;
    return { key: SESSION.ID, value: { stringValue: settled } };
  });
  return changed ? { ...record, attributes } : record;
}

function payloadFor(signal: OtlpSignal, unsettled: OtlpRecord[]): string {
  const records = unsettled.map(settleSession);
  if (signal === 'logs') {
    // Grouped by scope so console auto-capture is distinguishable from what the
    // application logged deliberately.
    const byScope = new Map<string | undefined, OtlpRecord[]>();
    for (const record of records) {
      const { scope, ...rest } = record;
      const bucket = byScope.get(scope) ?? [];
      bucket.push(rest);
      byScope.set(scope, bucket);
    }
    return JSON.stringify({
      resourceLogs: [
        {
          resource: { attributes: resourceAttributes() },
          scopeLogs: [...byScope].map(([name, logRecords]) => ({
            scope: { name },
            logRecords,
          })),
        },
      ],
    });
  }
  return JSON.stringify({
    resourceSpans: [
      {
        resource: { attributes: resourceAttributes() },
        scopeSpans: [{ scope: { name: 'autotel-web' }, spans: records }],
      },
    ],
  });
}

/** The wait a `Retry-After` header asks for, in seconds or as an HTTP date. */
export function retryAfterMs(
  header: string | null | undefined,
): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(header) - Date.now();
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}

/** Records an OTLP collector refused inside a 2xx (`partialSuccess`), or 0. */
export async function rejectedCount(response: Response): Promise<number> {
  if (!response.headers?.get('content-type')?.includes('json')) return 0;
  const partial = asRecord(
    readProperty(await response.json().catch(() => null), 'partialSuccess'),
  );
  // int64 fields arrive as strings in OTLP/JSON.
  const count = Number(
    partial?.rejectedSpans ?? partial?.rejectedLogRecords ?? 0,
  );
  return Number.isFinite(count) ? count : 0;
}

function scheduleRetry(
  signal: OtlpSignal,
  batch: OtlpRecord[],
  waitMs?: number,
): void {
  const queue = queues[signal];
  if (queue.retries >= MAX_RETRIES) {
    // This batch has had its chances. Only this batch: the records queued
    // behind it were never attempted, and dropping them for the sins of the
    // one in front is how a single bad payload takes a whole visit with it.
    if (debug)
      console.warn(
        `[autotel-web] giving up on ${batch.length} ${signal} record(s) after ${queue.retries} retries`,
      );
    queue.retryBatch = undefined;
    queue.retries = 0;
    return;
  }
  queue.retryBatch = batch;
  if (queue.retryTimer !== undefined) return;
  const delay = waitMs ?? backoffMs(queue.retries);
  queue.retries += 1;
  queue.retryTimer = setTimeout(() => {
    queue.retryTimer = undefined;
    flushSpans();
  }, delay);
}

export interface FlushOptions {
  /**
   * Send via `sendBeacon`, which survives the page going away but reports no
   * outcome. For unload only.
   */
  beacon?: boolean;
  /**
   * Bytes the beacons of this flush may use, across both signals. The
   * browser allows about 64 KiB of beacons and keepalive requests in flight
   * per page, and full mode needs some of it for its own span flush.
   * @default 60_000
   */
  beaconBudget?: number;
}

/**
 * Largest beacon request. Small requests let the newest records go first and
 * the rest follow until the browser's quota runs out, where one request for
 * the whole queue is refused outright once it passes the quota.
 */
const BEACON_CHUNK_BYTES = 16_000;

export function flushSpans(options?: FlushOptions): void {
  const budget = { left: options?.beaconBudget ?? 60_000 };
  for (const signal of SIGNALS) flushSignal(signal, options, budget);
}

function byteSize(text: string): number {
  return new Blob([text]).size;
}

/**
 * Splits `records` into runs of at most `maxBytes` serialized, newest run
 * first, as `[start, end)` index pairs. A record bigger than `maxBytes` is a
 * run of its own.
 */
export function newestRuns(
  records: unknown[],
  maxBytes: number,
): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let end = records.length;
  while (end > 0) {
    let start = end - 1;
    let bytes = byteSize(JSON.stringify(records[start]));
    while (start > 0) {
      const next = byteSize(JSON.stringify(records[start - 1]));
      if (bytes + next > maxBytes) break;
      bytes += next;
      start -= 1;
    }
    runs.push([start, end]);
    end = start;
  }
  return runs;
}

function flushSignal(
  signal: OtlpSignal,
  options: FlushOptions | undefined,
  budget: { left: number },
): void {
  if (exportEndpoint === undefined || !enabledSignals.has(signal)) return;
  const queue = queues[signal];
  if (queue.pending.length === 0 && !queue.retryBatch?.length) return;
  const url = otlpEndpointFor(exportEndpoint, signal);

  if (options?.beacon) {
    // Everything still owed, including a batch mid-backoff: unload is the last
    // chance either will get, and the retry timer will never fire again.
    const retry = queue.retryBatch ?? [];
    const owed = [...retry, ...queue.pending];
    // Newest first, in requests small enough to share the browser's keepalive
    // quota: the newest records are the ones nearest whatever ended the
    // visit, and one request for the whole queue is refused outright once it
    // passes the quota. `sendBeacon` refuses a payload over the limit, or when
    // its own queue is full, and says so by returning false; what it refused
    // stays queued, since clearing first would turn that refusal into silent
    // loss. Absent entirely (older browsers, some sandboxes) reads the same.
    let kept = owed.length;
    for (const [start, end] of newestRuns(owed, BEACON_CHUNK_BYTES)) {
      const body = payloadFor(signal, owed.slice(start, end));
      const size = byteSize(body);
      if (size > budget.left) break;
      const blob = new Blob([body], { type: 'application/json' });
      if (globalThis.navigator?.sendBeacon?.(url, blob) !== true) break;
      budget.left -= size;
      kept = start;
    }
    // `owed` is the retry batch then the pending queue, and only its oldest
    // `kept` records were not sent.
    const retryKept = retry.slice(0, Math.min(kept, retry.length));
    queue.retryBatch = retryKept.length > 0 ? retryKept : undefined;
    queue.pending = queue.pending.slice(0, Math.max(0, kept - retry.length));
    if (kept > 0 && debug) {
      console.warn(
        `[autotel-web] sendBeacon refused ${kept} ${signal} record(s); keeping them queued`,
      );
    }
    return;
  }

  if (queue.inFlight || queue.retryTimer !== undefined) return;
  // The owning join's SDK is still starting: hold the records a moment so
  // they leave under the visit's real session. The 2s timer tries again; the
  // unload beacon above never waits.
  if (awaitingJoinSession()) return;
  if (isOffline()) return;
  if (blockedFailures >= MAX_BLOCKED_FAILURES) return;
  if (!rawFetch) return;

  // A batch under retry is sent alone, never merged with what has queued
  // behind it. Merging would make newer records part of a batch that may be
  // given up on, so one bad payload would take every record after it too.
  const retrying = queue.retryBatch;
  const records = retrying ?? queue.pending;
  if (retrying) queue.retryBatch = undefined;
  else queue.pending = [];
  if (debug)
    console.log(
      `[autotel-web] flush: sending ${records.length} ${signal} record(s) to ${url}`,
    );

  queue.inFlight = true;
  rawFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payloadFor(signal, records),
    keepalive: true,
  })
    .then((response) => {
      queue.inFlight = false;
      if (response.ok) {
        queue.retries = 0;
        blockedFailures = 0;
        // A collector can accept the request and still refuse records in it.
        if (debug) {
          void rejectedCount(response).then((rejected) => {
            if (rejected > 0)
              console.warn(
                `[autotel-web] collector rejected ${rejected} of ${records.length} ${signal} record(s) (partialSuccess)`,
              );
          });
        }
        return;
      }
      // Only what can succeed later: a timeout, throttling, or a gateway or
      // collector that is down. A 400 or a plain 500 is the payload, and fails
      // identically next time.
      const wait = retryAfterMs(response.headers?.get('retry-after'));
      if (wait !== undefined && wait > MAX_RETRY_AFTER_MS) {
        // Sending sooner than the collector asked only earns another refusal,
        // and holding the batch longer outlives most visits: drop it.
        queue.retries = 0;
        if (debug)
          console.warn(
            `[autotel-web] collector asked to wait ${Math.round(wait / 60_000)} min; dropping ${records.length} ${signal} record(s)`,
          );
      } else if (TRANSIENT_STATUS.has(response.status)) {
        scheduleRetry(signal, records, wait);
      } else if (debug) {
        console.warn(
          `[autotel-web] collector rejected ${records.length} ${signal} record(s): ${response.status}`,
        );
      }
    })
    .catch(() => {
      queue.inFlight = false;
      // No response at all. Online, that means blocked rather than broken.
      if (!isOffline()) blockedFailures += 1;
      if (blockedFailures >= MAX_BLOCKED_FAILURES) {
        // Held, not retried: the breaker reopens on `online`.
        queue.retryBatch = records;
        if (debug)
          console.warn(
            '[autotel-web] export blocked (no response); pausing until back online',
          );
        return;
      }
      scheduleRetry(signal, records);
    });
}

/** Severity numbers from the OpenTelemetry logs data model. */
const SEVERITY = {
  debug: { number: 5, text: 'DEBUG' },
  info: { number: 9, text: 'INFO' },
  warn: { number: 13, text: 'WARN' },
  error: { number: 17, text: 'ERROR' },
} as const;

export type LogSeverity = keyof typeof SEVERITY;

/**
 * Record one OTLP log record.
 *
 * Session attributes ride along for the same reason they do on spans: a log
 * line nobody can join to the visit it came from explains very little.
 */
export function recordLog(
  severity: LogSeverity,
  body: string,
  attributes: Record<string, string | number | boolean> = {},
  scope = 'autotel-web',
): void {
  if (exportEndpoint === undefined || !enabledSignals.has('logs') || !sampled())
    return;
  const { number, text } = SEVERITY[severity];
  enqueue('logs', {
    scope,
    timeUnixNano: String(Date.now() * 1_000_000),
    severityNumber: number,
    severityText: text,
    body: { stringValue: body },
    // Ambient enrichment first: it is a default, and an attribute the caller
    // stated outright must win. `session.end` names the session that ended, and
    // stamping the current one over it inverts the record's whole meaning.
    attributes: otlpAttributes({
      ...ambientAttributes(),
      ...getSessionAttributes(),
      ...attributes,
    }),
  });
  flushSpans();
}

/**
 * Record an OpenTelemetry **event** — a log record carrying an event name.
 *
 * This is what `app.widget.click`, `browser.web_vital`, `app.jank`,
 * `session.start` and the rest actually are in the data model. The name is set
 * both as the record's `eventName` field and as the `event.name` attribute,
 * because collectors and backends are split on which one they read and an event
 * nobody can find by name is not an event.
 */
export function recordEvent(
  name: string,
  attributes: Record<string, string | number | boolean> = {},
  trace?: EventTrace,
): void {
  if (exportEndpoint === undefined || !enabledSignals.has('logs') || !sampled())
    return;
  enqueue('logs', {
    scope: 'autotel-web',
    timeUnixNano: String(Date.now() * 1_000_000),
    eventName: name,
    ...trace,
    severityNumber: SEVERITY.info.number,
    severityText: SEVERITY.info.text,
    attributes: otlpAttributes({
      ...ambientAttributes(),
      ...getSessionAttributes(),
      'event.name': name,
      ...attributes,
    }),
  });
  flushSpans();
}

export function isConfigured(): boolean {
  return exportEndpoint !== undefined;
}

/** Spans waiting to be delivered. Exported for tests and health checks. */
export function pendingSpanCount(): number {
  return queued('traces');
}

/** Log records waiting to be delivered. */
export function pendingLogCount(): number {
  return queued('logs');
}

/** @internal The queued log records themselves, for tests. */
export function pendingLogRecordsForTesting(): unknown[] {
  return [...(queues.logs.retryBatch ?? []), ...queues.logs.pending];
}

/** Everything still owed for a signal, including a batch awaiting retry. */
function queued(signal: OtlpSignal): number {
  const queue = queues[signal];
  return queue.pending.length + (queue.retryBatch?.length ?? 0);
}

export function resetForTesting(): void {
  exportEndpoint = undefined;
  blockedFailures = 0;
  enabledSignals = new Set(SIGNALS);
  sampleRate = 1;
  pageKey = undefined;
  for (const signal of SIGNALS) {
    const queue = queues[signal];
    if (queue.retryTimer) clearTimeout(queue.retryTimer);
  }
  queues = { traces: emptyQueue(), logs: emptyQueue() };
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = undefined;
  }
  detachOnline?.();
  detachOnline = undefined;
}
