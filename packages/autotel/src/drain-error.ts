/** How a drain says a delivery failed, and what the pipeline reads. */

export interface DrainDeliveryErrorOptions {
  /** HTTP status, when the backend answered. */
  status?: number;
  /** Whether sending the same request again may succeed. */
  retryable: boolean;
  /** The wait the backend asked for in `Retry-After`. */
  retryAfterMs?: number;
  cause?: unknown;
}

/**
 * A delivery that failed. `createDrainPipeline` drops the batch at once when it
 * is not `retryable`, and waits `retryAfterMs` before it sends again.
 *
 * @example
 * ```typescript
 * if (response.status === 413) {
 *   throw new DrainDeliveryError('Payload too large', {
 *     status: 413,
 *     retryable: false,
 *   });
 * }
 * ```
 */
export class DrainDeliveryError extends Error {
  override readonly name = 'DrainDeliveryError';
  readonly status: number | undefined;
  readonly retryable: boolean;
  readonly retryAfterMs: number | undefined;

  constructor(message: string, options: DrainDeliveryErrorOptions) {
    super(message, { cause: options.cause });
    this.status = options.status;
    this.retryable = options.retryable;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** Statuses after which the same request may succeed unchanged. */
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);

/** The error for a response that is not ok. Neither the URL nor the body is in it: both can hold a credential. */
export function deliveryErrorOf(
  name: string,
  response: Response,
): DrainDeliveryError {
  return new DrainDeliveryError(
    `[autotel/${name}] HTTP ${response.status} from the drain endpoint`,
    {
      status: response.status,
      retryable: RETRYABLE_STATUSES.has(response.status),
      retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
    },
  );
}

/** The wait a `Retry-After` header asks for, in seconds or as an HTTP date. */
export function parseRetryAfter(header: string | null): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}
