import { DrainDeliveryError, deliveryErrorOf } from './drain-error';
import { asRecord, asString, toError } from './values';

export interface DrainOptions<TContext, TConfig, TPayload = TContext> {
  /** Stable identifier used in error logs. */
  name: string;
  /** Return null to skip draining (e.g. missing API key in dev). */
  resolve: () => TConfig | null | Promise<TConfig | null>;
  /** Transform contexts into payloads. Defaults to identity. */
  transform?: (contexts: TContext[]) => TPayload[];
  /** Transport implementation. */
  send: (payloads: TPayload[], config: TConfig) => Promise<void>;
}

export interface HttpDrainRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface HttpDrainOptions<
  TContext,
  TConfig,
  TPayload = TContext,
> extends Omit<DrainOptions<TContext, TConfig, TPayload>, 'send'> {
  encode: (payloads: TPayload[], config: TConfig) => HttpDrainRequest | null;
  timeoutMs?: number;
  /**
   * Attempts in total, the first one included. Network errors, timeouts and
   * `408`, `429`, `502`, `503`, `504` are tried again. Inside
   * `createDrainPipeline` the pipeline's `retry` applies instead. @default 2
   */
  retries?: number;
  resolveTimeoutMs?: (config: TConfig) => number | undefined;
  resolveRetries?: (config: TConfig) => number | undefined;
}

/** Delivers events, and logs a failure instead of throwing it into the app. */
export interface DrainFn<TContext> {
  (ctx: TContext | TContext[]): Promise<void>;
  /**
   * Delivery that rejects on failure and leaves retries to the caller.
   * `createDrainPipeline` calls this one, so its `retry` and `onDropped` see
   * what went wrong. Resolves `false` when there was nothing to send.
   */
  attempt: (ctx: TContext | TContext[]) => Promise<boolean>;
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = 2;
/** The longest `Retry-After` a drain waits out itself; a longer one ends the call. */
const MAX_INLINE_RETRY_AFTER_MS = 10_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

interface PostOptions {
  name: string;
  request: HttpDrainRequest;
  timeoutMs: number;
}

/** ` (ECONNREFUSED)` and the like. Only the code: a message may quote the URL. */
function networkErrorCode(error: Error): string {
  const code = asString(asRecord(error.cause)?.code);
  return code ? ` (${code})` : '';
}

async function post({ name, request, timeoutMs }: PostOptions): Promise<void> {
  const init = {
    method: 'POST',
    headers: request.headers,
    body: request.body,
  };
  try {
    new Request(request.url, init);
  } catch {
    // No cause: it quotes the URL or header it rejects, credentials included.
    throw new DrainDeliveryError(
      `[autotel/${name}] the drain URL or a header is not valid`,
      { retryable: false },
    );
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  timeout.unref?.();
  let response: Response;
  try {
    response = await fetch(request.url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    const reason = controller.signal.aborted
      ? `timed out after ${timeoutMs}ms`
      : `could not reach the drain endpoint${networkErrorCode(toError(error))}`;
    throw new DrainDeliveryError(`[autotel/${name}] ${reason}`, {
      retryable: true,
    });
  } finally {
    clearTimeout(timeout);
  }
  // Unread, the body holds its connection open. An errored body rejects cancel().
  await response.body?.cancel().catch(() => {});
  if (!response.ok) throw deliveryErrorOf(name, response);
}

async function postWithRetry(
  options: PostOptions,
  retries: number,
): Promise<void> {
  const attempts = Math.max(1, retries);
  for (let attempt = 1; ; attempt++) {
    try {
      return await post(options);
    } catch (error) {
      if (!(error instanceof DrainDeliveryError)) throw error;
      const retryAfterMs = error.retryAfterMs ?? 0;
      if (
        !error.retryable ||
        attempt >= attempts ||
        retryAfterMs > MAX_INLINE_RETRY_AFTER_MS
      ) {
        throw error;
      }
      await delay(Math.max(100 * attempt, retryAfterMs));
    }
  }
}

type Send<TPayload, TConfig> = (
  payloads: TPayload[],
  config: TConfig,
) => Promise<boolean>;

/** `send` serves direct calls, `attempt` the pipeline, which does the retrying. */
function buildDrain<TContext, TConfig, TPayload>(
  options: Omit<DrainOptions<TContext, TConfig, TPayload>, 'send'>,
  send: Send<TPayload, TConfig>,
  attempt: Send<TPayload, TConfig>,
): DrainFn<TContext> {
  const deliver = async (
    ctx: TContext | TContext[],
    transport: Send<TPayload, TConfig>,
  ): Promise<boolean> => {
    const contexts = Array.isArray(ctx) ? ctx : [ctx];
    if (contexts.length === 0) return false;

    const config = await options.resolve();
    if (!config) return false;

    // SAFETY: without `transform` the payload type is its default, the context.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a generic default (TPayload = TContext) is not visible inside the function
    const untransformed = () => contexts as unknown as TPayload[];
    const payloads = options.transform?.(contexts) ?? untransformed();
    return payloads.length > 0 && (await transport(payloads, config));
  };

  return Object.assign(
    async (ctx: TContext | TContext[]) => {
      try {
        await deliver(ctx, send);
      } catch (error) {
        console.error(`[autotel/${options.name}] drain failed:`, error);
      }
    },
    { attempt: (ctx: TContext | TContext[]) => deliver(ctx, attempt) },
  );
}

export function defineDrain<TContext, TConfig, TPayload = TContext>(
  options: DrainOptions<TContext, TConfig, TPayload>,
): DrainFn<TContext> {
  const send: Send<TPayload, TConfig> = async (payloads, config) => {
    await options.send(payloads, config);
    return true;
  };
  return buildDrain(options, send, send);
}

export function defineHttpDrain<TContext, TConfig, TPayload = TContext>(
  options: HttpDrainOptions<TContext, TConfig, TPayload>,
): DrainFn<TContext> {
  const sendWith =
    (retriesFor: (config: TConfig) => number): Send<TPayload, TConfig> =>
    async (payloads, config) => {
      const request = options.encode(payloads, config);
      if (!request) return false;
      const timeoutMs =
        options.resolveTimeoutMs?.(config) ??
        options.timeoutMs ??
        DEFAULT_TIMEOUT_MS;
      await postWithRetry(
        { name: options.name, request, timeoutMs },
        retriesFor(config),
      );
      return true;
    };
  return buildDrain(
    options,
    sendWith(
      (config) =>
        options.resolveRetries?.(config) ?? options.retries ?? DEFAULT_RETRIES,
    ),
    sendWith(() => 1),
  );
}
