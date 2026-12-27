import { errorFields } from './error-fingerprint.js';
import { defineSignal, type Signal } from './signal-definition.js';

/** What `knownError` reads from a `defineErrorCatalog` builder. */
export interface KnownErrorEntry {
  readonly code: string | number;
  /** `undefined` when the entry builds it from params. */
  readonly message?: string;
  readonly why?: string;
}

/** A `defineErrorCatalog` result, or a pick of its builders. */
export type KnownErrorCatalog = Readonly<Record<string, KnownErrorEntry>>;

const NEW = 'new';

/**
 * Match errors the app did not throw through its catalog (a raw Stripe error, a
 * library exception) to the entry that describes the same failure, or to `new`
 * when none does. The model reads each entry's `message` and `why`. Errors
 * already carrying a catalog code are skipped, and errors with the same type
 * and message share one verdict.
 *
 * `signals.known_error.value = 'new'` is the one to alert on: a failure the
 * catalog does not describe.
 *
 * @example
 * ```ts
 * createSignals({ model, signals: [knownError([billingErrors, authErrors])] });
 * ```
 */
export function knownError(catalogs: readonly KnownErrorCatalog[]): Signal {
  const options = new Map<string, string>();
  for (const entry of catalogs.flatMap((catalog) => Object.values(catalog))) {
    const code = String(entry.code);
    if (code === NEW)
      throw new Error(
        `[autotel-genai/signals] knownError: the code "${NEW}" is reserved for errors the catalog does not describe`,
      );
    const description = [entry.message, entry.why].filter(Boolean).join('. ');
    options.set(code, description || code);
  }
  if (options.size === 0)
    throw new Error(
      '[autotel-genai/signals] knownError needs at least one catalog entry',
    );
  const codes = new Set(options.keys());
  options.set(
    NEW,
    'None of the above: a failure none of these entries describes',
  );

  return defineSignal({
    name: 'known_error',
    when: (event) =>
      errorFields(event) !== undefined &&
      !codes.has(String(event['error.code'])),
    ask: 'Which entry of our error catalog describes this failure, or is it a new one?',
    choice: Object.fromEntries(options),
    // Exact text, not errorFingerprint: "status 402" and "status 500" are
    // different entries of a catalog.
    cacheKey: (event) => {
      const error = errorFields(event);
      return error && JSON.stringify([error.type, error.message]);
    },
  });
}
