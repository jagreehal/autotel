/**
 * Lambda kills an invocation at its timeout without running any more code, so
 * a span still open then is never exported. This gives the wrapper a moment
 * just before that to end the span and send it.
 */
import {
  SpanStatusCode,
  TraceFlags,
  type Attributes,
  type Context,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import {
  AUTOTEL_SAMPLING_TAIL_EVALUATED,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  forceKeep,
  getAutotelTracer,
} from 'autotel';
import { invocationError, type InvocationSpan } from './invocation';

/** Time kept back for the export. */
const DEFAULT_MARGIN_MS = 500;

/** Time kept back from a flush, for the result to reach Lambda. */
const RETURN_MARGIN_MS = 50;

/** What a span ended by the deadline says about itself. */
export const NEAR_TIMEOUT_ATTRIBUTES: Attributes = {
  'lambda.near_timeout': true,
  'error.type': 'timeout',
};

export class LambdaNearTimeoutError extends Error {
  override readonly name = 'LambdaNearTimeoutError';

  constructor(remainingMs: number) {
    super(
      `Still running with ${Math.round(remainingMs)}ms left before the Lambda timeout`,
    );
  }
}

interface RemainingTime {
  getRemainingTimeInMillis?: () => number;
}

/** What a timer can hold; it fires at once for more. Lambda allows 15 minutes. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/**
 * The time left, if that is known. Local runners and tests often pass a context
 * without the method, or one that says there is no limit.
 */
export function remainingTime(
  lambdaContext: RemainingTime,
): number | undefined {
  const remaining = lambdaContext.getRemainingTimeInMillis?.() ?? 0;
  return remaining > 0 && remaining <= LONGEST_TIMER_MS ? remaining : undefined;
}

/** An invocation, as much as a span needs to be made for it later. */
export interface StartedInvocation {
  invocation: InvocationSpan;
  parent: Context;
  startedAt: number;
  /** Where its span goes, if not to autotel's own. */
  tracer?: Tracer;
}

/** Whether a span is exported once it ends: one can be recorded and not sampled. */
export function isExported(span: Span | undefined): boolean {
  return (
    span !== undefined &&
    span.isRecording() &&
    (span.spanContext().traceFlags & TraceFlags.SAMPLED) !== 0
  );
}

/** Say on an invocation's span that it is about to time out, and keep it. */
export function markNearTimeout(
  span: Span,
  error: LambdaNearTimeoutError,
): void {
  const { message, attributes } = invocationError(error);
  const status = { code: SpanStatusCode.ERROR, message };
  span.setStatus(status);
  span.setAttributes({ ...attributes, ...NEAR_TIMEOUT_ATTRIBUTES });
  // The SDK takes no other status after OK, which the handler may have set
  // before it got stuck, and no attribute past its limit. Alerts go by both, so
  // they are written to its span itself. `Reflect.set` leaves a span of another
  // kind alone where it cannot be written, instead of throwing.
  if ('status' in span) Reflect.set(span, 'status', status);
  if ('attributes' in span && span.attributes instanceof Object)
    for (const [key, value] of Object.entries(NEAR_TIMEOUT_ATTRIBUTES))
      Reflect.set(span.attributes, key, value);
  // A tail sampler would wait for the handler's open spans.
  forceKeep(span);
}

/**
 * End the invocation's span as timed out. A head sampler may have dropped the
 * invocation when it started, and then a span that says it timed out is made
 * now: that is worth more than the sampling budget.
 */
export function endNearTimeout(
  span: Span | undefined,
  { invocation, parent, startedAt, tracer }: StartedInvocation,
  error: LambdaNearTimeoutError,
): void {
  const ending =
    span && isExported(span)
      ? span
      : (tracer ?? getAutotelTracer('autotel-aws')).startSpan(
          invocation.name,
          {
            kind: invocation.kind,
            startTime: startedAt,
            attributes: {
              ...invocation.attributes,
              [AUTOTEL_SAMPLING_TAIL_EVALUATED]: true,
              [AUTOTEL_SAMPLING_TAIL_KEEP]: true,
            },
          },
          parent,
        );
  markNearTimeout(ending, error);
  ending.end();
  if (ending !== span) span?.end();
}

export interface DeadlineOptions {
  /** `timeoutMargin` from the instrumentation config. */
  margin: number | false | undefined;
  onNearTimeout: (error: LambdaNearTimeoutError) => void;
}

/**
 * Call `onNearTimeout` once, shortly before Lambda's own timeout. Returns the
 * function that cancels it. A timeout shorter than twice the margin is watched
 * from its halfway point, so a one-second function is not reported at once.
 */
export function watchDeadline(
  lambdaContext: RemainingTime,
  { margin = DEFAULT_MARGIN_MS, onNearTimeout }: DeadlineOptions,
): () => void {
  const remaining = remainingTime(lambdaContext);
  if (margin === false || remaining === undefined) return () => {};

  // `Number(process.env.UNSET)` is NaN, which would fire at once, and no margin
  // at all would fire too late. Neither says `false`.
  const kept = margin > 0 ? margin : DEFAULT_MARGIN_MS;
  const wait = Math.max(remaining - kept, remaining / 2);
  const startedAt = performance.now();
  const timer = setTimeout(() => {
    // Lambda froze the sandbox after an invocation that is over, and thawed it.
    if ((lambdaContext.getRemainingTimeInMillis?.() ?? 0) <= 0) return;
    // A busy event loop runs this late, with less time left than planned.
    const left = remaining - (performance.now() - startedAt);
    onNearTimeout(new LambdaNearTimeoutError(Math.max(left, 0)));
  }, wait);
  // Never the reason a process stays alive.
  timer.unref();
  return () => clearTimeout(timer);
}

/**
 * Wrap `deliver` so that waiting for it never costs the invocation its result:
 * a slow export is given up on just before Lambda's timeout. Create it when the
 * invocation starts. Each call also waits for the deliveries before it, which
 * Lambda would freeze halfway, but starts at once: `flush()` keeps exports apart
 * itself, and an earlier one may be waiting for a stalled event subscriber. Never rejects: a failed flush is already logged.
 */
export function deliverInTime(
  lambdaContext: RemainingTime,
  deliver: () => Promise<void>,
): () => Promise<void> {
  const remaining = remainingTime(lambdaContext);
  const expiresAt =
    remaining === undefined ? undefined : performance.now() + remaining;
  let delivered: Promise<unknown> = Promise.resolve();

  return async () => {
    delivered = Promise.all([delivered, deliver().catch(() => {})]);
    if (expiresAt === undefined) {
      await delivered;
      return;
    }
    const left = Math.max(expiresAt - performance.now(), 0);
    let timer: NodeJS.Timeout | undefined;
    const outOfTime = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, left - Math.min(RETURN_MARGIN_MS, left / 2));
    });
    await Promise.race([delivered, outOfTime]);
    clearTimeout(timer);
  };
}
