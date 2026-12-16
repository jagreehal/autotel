/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns -- Handles what tools return and throw, which can be any value; each is redacted, serialized or rethrown here, never interpreted. */
/**
 * What content reaches a span or a call event: failure text only with `captureErrorMessages`,
 * and every captured payload, intent and failure text through the caller's
 * `redactPayload` / `redact` first. A redactor that throws records nothing:
 * failing open would export exactly what it was there to stop.
 */
import { errorName } from './error-name.js';
import type {
  McpInstrumentationConfig,
  PayloadInfo,
  TextInfo,
} from './types.js';
import { asNumber, asRecord, asString, readProperty } from './values.js';

type ContentConfig = Pick<
  McpInstrumentationConfig,
  'captureErrorMessages' | 'redact' | 'redactPayload'
>;

/** Text after `redact`, or undefined to record none. */
export function redactText(
  config: ContentConfig,
  text: string | undefined,
  info: TextInfo,
): string | undefined {
  if (!text) return undefined;
  if (!config.redact) return text;
  try {
    return config.redact(text, info) || undefined;
  } catch {
    return undefined;
  }
}

/** A payload after `redactPayload`; `{ ok: false }` when the redactor threw. */
export function redactPayload(
  config: ContentConfig,
  value: unknown,
  info: PayloadInfo,
): { ok: true; value: unknown } | { ok: false } {
  if (!config.redactPayload) return { ok: true, value };
  try {
    return { ok: true, value: config.redactPayload(value, info) };
  } catch {
    return { ok: false };
  }
}

/** A payload as a span attribute, after `redactPayload`; none when it threw. */
export function capturedPayload(
  config: ContentConfig,
  value: unknown,
  info: PayloadInfo,
): string | undefined {
  const redacted = redactPayload(config, value, info);
  if (!redacted.ok) return undefined;
  try {
    return JSON.stringify(redacted.value);
  } catch {
    return '[Circular or non-serializable]';
  }
}

const CREDENTIAL =
  /password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|authorization|credential|cookie/i;

/** A payload as JSON, after `redactPayload`, with named credentials removed. */
export function payloadWithoutCredentials(
  config: ContentConfig,
  value: unknown,
  info: PayloadInfo,
): string | undefined {
  const redacted = redactPayload(config, value, info);
  return redacted.ok ? withoutCredentials(redacted.value) : undefined;
}

function withoutCredentials(value: unknown): string | undefined {
  return JSON.stringify(value, (key, nested: unknown) => {
    if (CREDENTIAL.test(key)) return '[redacted]';
    const text = asString(nested);
    return text === undefined ? nested : textWithoutCredentials(text);
  });
}

/** Tools often answer with JSON as text, which hides its names. */
export function textWithoutCredentials(text: string): string {
  if (!/^\s*[[{]/.test(text)) return text;
  try {
    return withoutCredentials(JSON.parse(text)) ?? text;
  } catch {
    return text;
  }
}

/** A failed result repeats the failure's text, so `redact` covers it there too. */
export function redactFailedResult(
  config: ContentConfig,
  result: unknown,
  name: string,
): unknown {
  if (!config.redact || result === undefined) return result;
  return JSON.parse(
    JSON.stringify(result, (_key, nested: unknown) => {
      const text = asString(nested);
      return text === undefined
        ? nested
        : (redactText(config, text, { kind: 'error', name }) ?? '');
    }),
  );
}

/** A failure's text as the span may carry it: none unless `captureErrorMessages`. */
export function failureMessage(
  config: ContentConfig,
  text: string | undefined,
  name: string,
): string | undefined {
  return config.captureErrorMessages
    ? redactText(config, text, { kind: 'error', name })
    : undefined;
}

/**
 * The error to record: the original when its text may be kept as it is;
 * otherwise a copy with its type, `code` and only the allowed text. A
 * preformatted stack can contain an earlier version of the error message.
 */
export function recordableError(
  config: ContentConfig,
  error: unknown,
  name: string,
): unknown {
  if (config.captureErrorMessages && !config.redact) return error;
  let copy: Error;
  try {
    copy = sanitized(config, error, name);
  } catch {
    // An error whose properties throw on read: record that it failed, no more.
    copy = new Error('unreadable error');
  }
  delete copy.stack;
  return copy;
}

function sanitized(config: ContentConfig, error: unknown, name: string): Error {
  const type = errorName(error);
  const message = failureMessage(
    config,
    error instanceof Error ? error.message : asString(error),
    name,
  );
  const copy: Error & { code?: unknown } = new Error(message ?? '');
  copy.name = type;
  // A code is an identifier; a structured error's why/fix/details are text.
  const code = readProperty(error, 'code');
  const kept = asString(code) ?? asNumber(code);
  if (kept !== undefined) copy.code = kept;
  return copy;
}

/** The original error, by the recordable copy a span threw in its place. */
const ORIGINAL = new WeakMap<object, unknown>();

/**
 * What to throw inside a span: the span (autotel's wrapper) records what is
 * thrown through it, so it gets `recorded`, the one copy
 * {@link recordableError} made for this failure (redacting twice could give
 * two answers). Pair with {@link rethrowOriginal} outside the span, so
 * callers get the real error.
 */
export function thrownInSpan(error: unknown, recorded: unknown): unknown {
  const copy = asRecord(recorded);
  if (recorded !== error && copy) ORIGINAL.set(copy, error);
  return recorded;
}

/** A request the caller could not have served, returned out of its span so the span does not record a failure. */
class CallerRejection {
  constructor(readonly cause: unknown) {}
}

/**
 * End a server span on a caller error without marking it failed: the span
 * records what is thrown through it, so the error leaves as a value. Pair with
 * {@link settleCallerRejection} outside the span.
 */
export function callerRejection(cause: unknown): CallerRejection {
  return new CallerRejection(cause);
}

/** Whether a traced call ended in {@link callerRejection}. */
export function isCallerRejection(value: unknown): value is CallerRejection {
  return value instanceof CallerRejection;
}

/** Outside the span: throw a caller error again, pass any result through. */
export function settleCallerRejection<T>(value: T | CallerRejection): T {
  if (isCallerRejection(value)) throw value.cause;
  return value;
}

/** What the traced code threw, given what came out of its span. */
export function originalError(thrown: unknown): unknown {
  const key = asRecord(thrown);
  return key && ORIGINAL.has(key) ? ORIGINAL.get(key) : thrown;
}

/** Rethrow what the traced code threw, never the recordable copy. */
export function rethrowOriginal(thrown: unknown): never {
  throw originalError(thrown);
}
