import type { DrainDeliveryError } from './drain-error';
import { toError } from './values';

export { DrainDeliveryError } from './drain-error';

/**
 * Why the pipeline dropped events:
 * - `buffer-full`: `maxBufferSize` was reached.
 * - `rejected`: the failure would repeat, such as a `400`, or `shouldRetry` said so.
 * - `retries-exhausted`: every one of `retry.maxAttempts` failed.
 * - `rate-limited`: `shutdown()` ran while the backend's `Retry-After` was in force.
 * - `shutdown`: the event arrived after `shutdown()`.
 */
export type DrainDropReason =
  | 'buffer-full'
  | 'rejected'
  | 'retries-exhausted'
  | 'rate-limited'
  | 'shutdown';

/** Counters in events, since the pipeline was created. */
export interface DrainPipelineStats {
  delivered: number;
  /** Events a drain had nothing to send for: no config, or an empty payload. */
  skipped: number;
  dropped: Record<DrainDropReason, number>;
}

export interface DrainPipelineOptions<T = unknown> {
  batch?: {
    /** Maximum events per batch. @default 50 */
    size?: number;
    /** Max time an event can stay buffered before flush. @default 5000 */
    intervalMs?: number;
  };
  retry?: {
    /** Total attempts including first try. @default 3 */
    maxAttempts?: number;
    /** Delay strategy between attempts. @default 'exponential' */
    backoff?: 'exponential' | 'linear' | 'fixed';
    /** Base delay for first retry. @default 1000 */
    initialDelayMs?: number;
    /**
     * Max delay cap. A backend's `Retry-After` longer than this pauses the
     * pipeline instead: the batch stays buffered and goes out when it ends.
     * @default 30000
     */
    maxDelayMs?: number;
    /** Add random jitter to delays. @default true */
    jitter?: boolean;
    /**
     * Decide whether a failed attempt is safe to repeat. Not asked about a
     * `DrainDeliveryError` that says it is not `retryable`. @default always retry
     */
    shouldRetry?: (
      error: Error,
      attempt: number,
      batch: readonly T[],
    ) => boolean;
  };
  /** Max buffered events before dropping. @default 1000 */
  maxBufferSize?: number;
  /** Overflow policy. @default 'oldest' */
  dropPolicy?: 'oldest' | 'newest';
  /**
   * Called with every event the pipeline drops, the delivery error when there
   * is one, and the reason. Without it, drops go to `console.error`, at most
   * once a minute.
   */
  onDropped?: (
    events: T[],
    error: Error | undefined,
    reason: DrainDropReason,
  ) => void;
}

export interface PipelineDrainFn<T> {
  (ctx: T): void;
  /** Flush all buffered events. */
  flush: () => Promise<void>;
  /** Flush and stop scheduling future timer work. */
  shutdown: () => Promise<void>;
  readonly pending: number;
  /** Events delivered and dropped, per reason. */
  stats: () => DrainPipelineStats;
}

const DROP_LOG_INTERVAL_MS = 60_000;
/** `setTimeout` fires at once when asked to wait longer than this. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

/** What the error says about sending again. By name: the ESM and CJS builds each have their own class. */
function deliveryFailure(error: Error): Partial<DrainDeliveryError> {
  // SAFETY: the name is the class's own, and every field is read as optional.
  return error.name === 'DrainDeliveryError'
    ? (error as DrainDeliveryError)
    : {};
}

/** Counts drops, and hands each to `onDropped` or a console line a minute. */
function createDropLedger<T>(onDropped: DrainPipelineOptions<T>['onDropped']) {
  const dropped: DrainPipelineStats['dropped'] = {
    'buffer-full': 0,
    rejected: 0,
    'retries-exhausted': 0,
    'rate-limited': 0,
    shutdown: 0,
  };
  let unlogged = new Map<DrainDropReason, number>();
  let lastError: Error | undefined;
  let lastLogAt = Number.NEGATIVE_INFINITY;

  const log = () => {
    if (unlogged.size === 0) return;
    lastLogAt = Date.now();
    const counts = [...unlogged].map(([reason, count]) => `${count} ${reason}`);
    console.error(
      `[autotel/drain-pipeline] Dropped events: ${counts.join(', ')}. Pass onDropped to handle drops; stats() has the totals.`,
      ...(lastError ? [lastError] : []),
    );
    unlogged = new Map();
    lastError = undefined;
  };

  const drop = (events: T[], reason: DrainDropReason, error?: Error) => {
    if (events.length === 0) return;
    dropped[reason] += events.length;
    if (onDropped) {
      try {
        onDropped(events, error, reason);
      } catch (callbackError) {
        // Thrown on, it would end the delivery loop or reach the app's push.
        console.error(
          '[autotel/drain-pipeline] onDropped threw:',
          callbackError,
        );
      }
      return;
    }
    unlogged.set(reason, (unlogged.get(reason) ?? 0) + events.length);
    lastError = error ?? lastError;
    if (Date.now() - lastLogAt >= DROP_LOG_INTERVAL_MS) log();
  };

  return { dropped, drop, log };
}

/** Sends one batch. A drain from `defineDrain` logs its failures, so its `attempt` is what the pipeline calls. */
export interface PipelineTarget<T> {
  (batch: T[]): void | Promise<void>;
  attempt?: (batch: T[]) => Promise<boolean>;
}

export function createDrainPipeline<T = unknown>(
  options?: DrainPipelineOptions<T>,
): (drain: PipelineTarget<T>) => PipelineDrainFn<T> {
  const batchSize = options?.batch?.size ?? 50;
  const intervalMs = options?.batch?.intervalMs ?? 5000;
  const maxBufferSize = options?.maxBufferSize ?? 1000;
  const maxAttempts = options?.retry?.maxAttempts ?? 3;
  const backoff = options?.retry?.backoff ?? 'exponential';
  const initialDelayMs = options?.retry?.initialDelayMs ?? 1000;
  const maxDelayMs = options?.retry?.maxDelayMs ?? 30_000;
  const jitter = options?.retry?.jitter ?? true;
  const shouldRetry = options?.retry?.shouldRetry;
  const dropPolicy = options?.dropPolicy ?? 'oldest';

  if (!Number.isFinite(batchSize) || batchSize <= 0) {
    throw new Error(
      `[autotel/drain-pipeline] batch.size must be a positive finite number, got: ${batchSize}`,
    );
  }
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error(
      `[autotel/drain-pipeline] batch.intervalMs must be a positive finite number, got: ${intervalMs}`,
    );
  }
  if (!Number.isFinite(maxBufferSize) || maxBufferSize <= 0) {
    throw new Error(
      `[autotel/drain-pipeline] maxBufferSize must be a positive finite number, got: ${maxBufferSize}`,
    );
  }
  if (!Number.isFinite(maxAttempts) || maxAttempts <= 0) {
    throw new Error(
      `[autotel/drain-pipeline] retry.maxAttempts must be a positive finite number, got: ${maxAttempts}`,
    );
  }

  return (drain): PipelineDrainFn<T> => {
    const send = async (batch: T[]): Promise<boolean> => {
      if (drain.attempt) return drain.attempt(batch);
      await drain(batch);
      return true;
    };
    const { dropped, drop, log } = createDropLedger(options?.onDropped);
    const buffer: T[] = [];
    let delivered = 0;
    let skipped = 0;
    let pausedUntil = 0;
    let pauseError: Error | undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let activeFlush: Promise<void> | null = null;
    let isShutdown = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let flushCallers = 0;
    let exhaustedInRow = 0;
    let refusing = false;

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const computeDelay = (attempt: number): number => {
      const base =
        backoff === 'fixed'
          ? initialDelayMs
          : backoff === 'linear'
            ? initialDelayMs * attempt
            : initialDelayMs * 2 ** (attempt - 1);

      const bounded = Math.min(base, maxDelayMs);
      if (!jitter || bounded <= 0) return bounded;
      const factor = 0.5 + Math.random(); // [0.5, 1.5)
      return Math.max(0, Math.round(bounded * factor));
    };

    /** Holds the process open only while someone awaits `flush()` or `shutdown()`. */
    const waitForRetry = (ms: number) =>
      new Promise<void>((resolve) => {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          resolve();
        }, ms);
        if (flushCallers === 0) retryTimer.unref?.();
      });

    const pauseRemainingMs = () => Math.max(0, pausedUntil - Date.now());

    /** Whether to send again after `error`, and the error to report if not. */
    const classify = (error: Error, attempt: number, batch: T[]) => {
      if (deliveryFailure(error).retryable === false) {
        return { retry: false, failure: error };
      }
      try {
        return {
          retry: shouldRetry?.(error, attempt, batch) ?? true,
          failure: error,
        };
      } catch (classifierError) {
        return { retry: false, failure: toError(classifierError) };
      }
    };

    /** `false` when the backend asked for a pause: the batch is still the caller's. */
    const sendWithRetry = async (batch: T[]): Promise<boolean> => {
      for (let attempt = 1; ; attempt++) {
        if (pauseRemainingMs() > 0) return false;
        try {
          if (await send(batch)) delivered += batch.length;
          else skipped += batch.length;
          exhaustedInRow = 0;
          return true;
        } catch (error) {
          const { retry, failure } = classify(toError(error), attempt, batch);
          if (!retry) {
            exhaustedInRow = 0;
            drop(batch, 'rejected', failure);
            return true;
          }
          const { retryAfterMs } = deliveryFailure(failure);
          if (retryAfterMs !== undefined && retryAfterMs > maxDelayMs) {
            pausedUntil = Math.max(pausedUntil, Date.now() + retryAfterMs);
            pauseError = failure;
            return false;
          }
          // At exit, one batch gets every attempt, the next a single one, and
          // two failures in a row mean the endpoint is down.
          const attempts = exhaustedInRow > 0 ? 1 : maxAttempts;
          if (attempt >= attempts) {
            if (isShutdown) exhaustedInRow++;
            drop(batch, 'retries-exhausted', failure);
            if (exhaustedInRow > 1)
              drop(buffer.splice(0), 'retries-exhausted', failure);
            return true;
          }
          await waitForRetry(retryAfterMs ?? computeDelay(attempt));
        }
      }
    };

    /** Sends what is buffered now; events pushed meanwhile wait for the next run. */
    const drainBuffer = async (): Promise<void> => {
      let remaining = buffer.length;
      while (remaining > 0 && buffer.length > 0) {
        const batch = buffer.splice(0, Math.min(batchSize, remaining));
        remaining -= batch.length;
        if (await sendWithRetry(batch)) continue;
        if (isShutdown) {
          drop([...batch, ...buffer.splice(0)], 'rate-limited', pauseError);
          return;
        }
        buffer.unshift(...batch);
        const excess = Math.max(0, buffer.length - maxBufferSize);
        const start = dropPolicy === 'newest' ? buffer.length - excess : 0;
        drop(buffer.splice(start, excess), 'buffer-full');
        return;
      }
    };

    const scheduleFlush = () => {
      if (isShutdown || timer || activeFlush) return;
      timer = setTimeout(
        () => {
          timer = null;
          startFlush();
        },
        Math.min(pauseRemainingMs() || intervalMs, MAX_TIMER_DELAY_MS),
      );
      timer.unref?.();
    };

    const startFlush = () => {
      if (activeFlush || isShutdown) return;
      if (pauseRemainingMs() > 0) {
        scheduleFlush();
        return;
      }
      void runFlush();
    };

    const runFlush = (): Promise<void> => {
      activeFlush = drainBuffer().finally(() => {
        activeFlush = null;
        if (isShutdown) return;
        if (buffer.length >= batchSize) {
          startFlush();
        } else if (buffer.length > 0) {
          scheduleFlush();
        }
      });
      return activeFlush;
    };

    /** An `onDropped` may push the event back; that push ends here. */
    const refuse = (ctx: T, reason: DrainDropReason) => {
      if (refusing) return;
      refusing = true;
      drop([ctx], reason);
      refusing = false;
    };

    const push = (ctx: T) => {
      if (isShutdown) {
        refuse(ctx, 'shutdown');
        return;
      }

      if (buffer.length >= maxBufferSize) {
        if (dropPolicy === 'newest') {
          refuse(ctx, 'buffer-full');
          return;
        }
        drop(buffer.splice(0, 1), 'buffer-full');
      }

      buffer.push(ctx);
      if (buffer.length >= batchSize && pauseRemainingMs() === 0) {
        clearTimer();
        startFlush();
      } else {
        scheduleFlush();
      }
    };

    const flush = async (): Promise<void> => {
      clearTimer();
      flushCallers++;
      retryTimer?.ref?.();
      try {
        await activeFlush;
        // A run that started meanwhile took everything buffered before this call.
        await (activeFlush ?? runFlush());
      } finally {
        flushCallers--;
      }
      // flush() usually comes before exit, when no later line will be printed.
      log();
    };

    const shutdown = async (): Promise<void> => {
      isShutdown = true;
      await flush();
    };

    // SAFETY: every other member of the interface is set right below.
    const fn = push as PipelineDrainFn<T>;
    fn.flush = flush;
    fn.shutdown = shutdown;
    fn.stats = () => ({ delivered, skipped, dropped: { ...dropped } });
    Object.defineProperty(fn, 'pending', {
      enumerable: true,
      get: () => buffer.length,
    });
    return fn;
  };
}
