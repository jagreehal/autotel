import type { SignalInput } from './signal-definition.js';

const VOLATILE: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g,
    '<time>',
  ],
  [
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    '<id>',
  ],
  [/(?<![\w.+-])[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>'],
  [/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi, '<id>'],
  [/\b[a-z]+_(?=[A-Za-z]*\d)[A-Za-z0-9]{6,}\b/g, '<id>'],
  [/\d+(?:\.\d+)?/g, '<n>'],
];

/** This runs inside the app's `span.end()`, and a message can hold a whole body. */
const MAX_MESSAGE = 2048;

/** The error's type and message, from whichever attributes recorded them. */
export function errorFields(
  event: SignalInput,
): { type: string; message: string } | undefined {
  const type = event['error.type'] ?? event['exception.type'];
  const message = event['error.message'] ?? event['exception.message'];
  if (type === undefined && message === undefined) return undefined;
  return { type: String(type ?? 'Error'), message: String(message ?? '') };
}

/**
 * A `cacheKey` for error signals: the error's type and its message with times,
 * ids, emails and numbers replaced by placeholders, so a storm of errors that
 * differ only by those costs one model call. `undefined`, which skips the
 * cache, for a request that recorded no error.
 *
 * Not `exception.fingerprint`: that groups by stack and ignores the message,
 * and two messages thrown from one line can deserve different verdicts.
 *
 * @example
 * ```ts
 * defineSignal({ name: 'retryable', when: (e) => e.error, ask: '…', cacheKey: errorFingerprint });
 * ```
 */
export function errorFingerprint(event: SignalInput): string | undefined {
  const error = errorFields(event);
  if (!error) return undefined;
  let message = error.message.slice(0, MAX_MESSAGE);
  for (const [pattern, placeholder] of VOLATILE)
    message = message.replaceAll(pattern, placeholder);
  return JSON.stringify([error.type, message]);
}
