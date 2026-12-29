/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-chained-type-assertions, anti-slop/no-runtime-typeof -- Wraps functions it did not write: any `this`, arguments, result and thrown value pass through, and only whether a result is callable or thenable is ever checked. */
import {
  SpanStatusCode,
  context,
  logs,
  trace as otelTrace,
  TraceFlags,
  type Attributes,
  type Counter,
  type Histogram,
  type Span,
  type SpanKind,
} from '@opentelemetry/api';
import { getConfig } from './config';
import { promiseFromThenable } from './is-thenable';
import { evidenceAttribute } from './evidence';
import {
  getConfig as getInitConfig,
  getConfiguredSampler,
  getSdk,
} from './init';
import { runInOperationContext } from './operation-context';
import {
  AlwaysSampler,
  AUTOTEL_SAMPLING_RATE,
  AUTOTEL_SAMPLING_TAIL_EVALUATED,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  isForceKept,
  debugCaptureRequested,
  type Sampler,
  type SamplingContext,
} from './sampling';
import {
  errorTypeOf,
  exceptionOf,
  isError as isErrorValue,
  toError,
} from './structured-error';
import { resultFailure } from './result-failure';
import { getEventQueue, track } from './track';
import {
  createTraceContext,
  getActiveContextWithBaggage,
  runWithTraceContextStorage,
  explicitSpanStatus,
  recordThrown,
  type TraceContext,
} from './trace-context';
import { withEnvParent } from './env-trace-context';
import { withLocalRoot } from './request-attributes';
import { setSpanName } from './trace-helpers';
import { flushInTurn, flushTracerProviders } from './tracer-provider';
import { inferVariableNameFromCallStack } from './variable-name-inference';
import type { UnknownRecord } from './values';
import { asString, isDevelopment } from './values';

export type WrappedFunction<TArgs extends unknown[], TReturn> = (
  ...args: TArgs
) => TReturn | Promise<TReturn>;

/**
 * Constraint alias for `instrument()` and friends. `never[]` parameters make
 * every concretely-typed function satisfy the constraint under
 * `strictFunctionTypes` while preserving its inferred call signature.
 */
export type AnyInstrumentable = ((...args: never[]) => unknown) & {
  displayName?: string;
  name?: string;
};

/** Common options for functional tracing. */
export interface TracingOptions<
  TArgs extends unknown[] = unknown[],
  TReturn = unknown,
> {
  /**
   * Span name (highest priority).
   * If provided, this is used as the span name.
   */
  name?: string;
  /**
   * Service name used to compose `${serviceName}.${functionName}` when no
   * explicit name is provided.
   */
  serviceName?: string;
  /**
   * Sampling strategy.
   * @default AlwaysSampler
   */
  sampler?: Sampler;
  /**
   * Enable call and duration metrics.
   * @default false
   */
  withMetrics?: boolean;
  /** Extract attributes from function arguments. */
  attributesFromArgs?: (args: TArgs) => Attributes;
  /** Extract attributes from the function result. */
  /** Receives the resolved value when the function returns a Promise. */
  attributesFromResult?: (result: Awaited<TReturn>) => Attributes;
  /**
   * Capture arguments on the span as the truncated JSON `autotel.input`
   * attribute. One argument is captured directly; multiple arguments are an
   * array. Avoid this for secrets/PII, or pair it with a redacting processor.
   */
  captureInput?: boolean;
  /**
   * Capture the result on the span as the truncated JSON `autotel.output`
   * attribute. The same sensitive-data caveats as {@link captureInput} apply.
   */
  captureOutput?: boolean;
  /**
   * Start a new root span instead of creating a child.
   * Useful for serverless entry points.
   * @default false
   */
  startNewRoot?: boolean;
  /**
   * Flush telemetry when a root span ends.
   * @default true
   */
  flushOnRootSpanEnd?: boolean;
  /**
   * OpenTelemetry span kind for semantic convention compliance.
   * @default SpanKind.INTERNAL
   */
  spanKind?: SpanKind;
  /**
   * Classify a thrown value as a real error. Returning false treats the throw
   * as expected control flow: the span is marked OK, no exception is recorded,
   * and the original value is rethrown. This supports framework signals such
   * as `redirect()` and `notFound()`.
   * @default every throw is treated as an error
   */
  isError?: (cause: unknown) => boolean;
  /**
   * The function returns Results. A returned `{ ok: false, error }` marks the
   * span ERROR and sets `error.type` from the error, as a throw would. A status
   * or `error.type` the function set itself wins.
   * @default false
   */
  result?: boolean;
}

/** Options for `instrument()` batch instrumentation. */
export interface InstrumentOptions<
  T extends Record<string, AnyInstrumentable> = Record<
    string,
    AnyInstrumentable
  >,
> extends TracingOptions {
  /** Object whose function properties should be instrumented. */
  functions: T;
  /** Per-function configuration overrides. */
  overrides?: Record<string, Partial<TracingOptions>>;
  /**
   * Functions to skip. Supports string keys, regular expressions, and
   * predicates. Functions whose keys start with `_` are skipped by default.
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  skip?: (string | RegExp | ((key: string, fn: Function) => boolean))[];
}

/** Options for instrumenting one function with an explicit stable key. */
export interface SingleInstrumentOptions<
  TFunction extends AnyInstrumentable = AnyInstrumentable,
> extends TracingOptions {
  /** Stable function key used for span naming. */
  key: string;
  /** Function to instrument. */
  fn: TFunction;
}

export const FUNCTIONAL_ERROR_MESSAGE_LIMIT = 500;
const AUTOTEL_INPUT_ATTR = 'autotel.input';
const AUTOTEL_OUTPUT_ATTR = 'autotel.output';
const CAPTURE_MAX_CHARS = 4096;

let unknownSpanNameWarningEmitted = false;

type InstrumentableFunction<
  TArgs extends unknown[] = unknown[],
  TReturn = unknown,
> = ((...args: TArgs) => TReturn | Promise<TReturn>) & {
  displayName?: string;
  name?: string;
};

interface SpanFinalizeContext {
  span: Span;
  spanName: string;
  duration: number;
  callCounter?: Counter;
  durationHistogram?: Histogram;
  handleTailSampling: (
    success: boolean,
    duration: number,
    error?: Error,
  ) => void;
  extraAttributes?: Attributes;
}

function inferFunctionName<
  TArgs extends unknown[] = unknown[],
  TReturn = unknown,
>(fn: InstrumentableFunction<TArgs, TReturn>): string | undefined {
  if (fn.displayName) return fn.displayName;
  if (fn.name && fn.name !== 'anonymous') return fn.name;

  const match = Function.prototype.toString
    .call(fn)
    .match(/function\s+([^(\s]+)/);
  return match?.[1] && match[1] !== 'anonymous' ? match[1] : undefined;
}

function resolveVariableName(
  named: InstrumentableFunction,
  variableName?: string,
): string | undefined {
  const suppliedFunctionName = inferFunctionName(named);
  const callStackVariableName = suppliedFunctionName
    ? undefined
    : inferVariableNameFromCallStack();
  return variableName || suppliedFunctionName || callStackVariableName;
}

function getSpanName<TArgs extends unknown[], TReturn>(
  options: TracingOptions<TArgs, TReturn>,
  fn: InstrumentableFunction<TArgs, TReturn>,
  variableName?: string,
): string {
  if (options.name) return options.name;

  const fnName = variableName || inferFunctionName(fn) || 'anonymous';
  if (options.serviceName) return `${options.serviceName}.${fnName}`;
  if (fnName !== 'anonymous') return fnName;

  const initConfig = getInitConfig();
  if (
    isDevelopment() &&
    !unknownSpanNameWarningEmitted &&
    initConfig?.logger?.warn
  ) {
    unknownSpanNameWarningEmitted = true;
    initConfig.logger.warn(
      {},
      '[autotel] Span name resolved to "unknown". Use instrument({ key: "operation.name", fn }) for a reusable named wrapper.',
    );
  }
  return 'unknown';
}

function createDummyCtx<
  TBaggage extends UnknownRecord | undefined = undefined,
>(): TraceContext<TBaggage> {
  // SAFETY: a context for a span that is not recording. Every method is a
  // no-op and every id is empty, which is what each caller sees when
  // sampling has decided against the span - the shape is TraceContext's, the
  // hop is only because a bag of no-ops cannot be inferred as one.
  return {
    traceId: '',
    spanId: '',
    correlationId: '',
    setAttribute: () => {},
    setAttributes: () => {},
    setStatus: () => {},
    recordException: () => {},
    recordError: () => {},
    event: () => {},
    // Product analytics: counted whether or not the trace is sampled.
    track,
    addEvent: () => {},
    addLink: () => {},
    addLinks: () => {},
    updateName: () => {},
    isRecording: () => false,
    getBaggage: () => {},
    setBaggage: () => '',
    deleteBaggage: () => {},
    getAllBaggage: () => new Map(),
    getTypedBaggage: () => {},
    setTypedBaggage: () => {},
  } as unknown as TraceContext<TBaggage>;
}

/**
 * Serialize a captured value, and say whether the ceiling cut it. The flag is
 * separate from the text because `…[truncated]` inside the value is only
 * legible to a human reading one span — a backend cannot filter on it.
 */
function serializeCapture(
  value: unknown,
): { text: string; truncated: boolean } | undefined {
  if (value === undefined) return undefined;
  try {
    const json = asString(value) ?? JSON.stringify(value);
    if (json === undefined) return undefined;
    return json.length > CAPTURE_MAX_CHARS
      ? {
          text: `${json.slice(0, CAPTURE_MAX_CHARS)}…[truncated]`,
          truncated: true,
        }
      : { text: json, truncated: false };
  } catch {
    return undefined;
  }
}

function captureAttrs(
  value: unknown,
  valueAttr: string,
  field: string,
  enabled?: boolean,
): Attributes {
  if (!enabled) return {};
  const serialized = serializeCapture(value);
  if (serialized === undefined) return {};
  return {
    [valueAttr]: serialized.text,
    ...(serialized.truncated && { [evidenceAttribute(field)]: 'truncated' }),
  };
}

function captureInputAttrs(args: unknown[], enabled?: boolean): Attributes {
  return captureAttrs(
    args.length === 1 ? args[0] : args,
    AUTOTEL_INPUT_ATTR,
    'input',
    enabled,
  );
}

function captureOutputAttrs(result: unknown, enabled?: boolean): Attributes {
  return captureAttrs(result, AUTOTEL_OUTPUT_ATTR, 'output', enabled);
}

function truncateErrorMessage(message: string): string {
  return message.length <= FUNCTIONAL_ERROR_MESSAGE_LIMIT
    ? message
    : `${message.slice(0, FUNCTIONAL_ERROR_MESSAGE_LIMIT)}... (truncated)`;
}

/** Nothing for an explicit UNSET: a cancelled or paused operation is neither. */
function outcomeAttributes(
  explicitStatus: SpanStatusCode | undefined,
  success: boolean,
): Attributes {
  return explicitStatus === SpanStatusCode.UNSET
    ? {}
    : { 'operation.success': success };
}

function finalizeThrownSpan(
  error: unknown,
  isError: ((cause: unknown) => boolean) | undefined,
  finalizeContext: SpanFinalizeContext,
): void {
  const {
    span,
    spanName,
    duration,
    callCounter,
    durationHistogram,
    handleTailSampling,
    extraAttributes,
  } = finalizeContext;
  const baseAttributes: Attributes = {
    ...extraAttributes,
    'operation.name': spanName,
    'code.function': spanName,
    'operation.duration': duration,
  };

  // The thrown value can carry throwing getters. The span always ends and the
  // caller rethrows the original value; an isError that throws counts as a failure.
  let failed = true;
  try {
    failed = isError === undefined || isError(error);
  } catch {
    // Stays a failure.
  }

  try {
    if (!failed) {
      // Keep a status the code chose, such as UNSET for a cancelled request.
      // An explicit ERROR decides the outcome, as on the return path.
      const explicitStatus = explicitSpanStatus(span);
      const success = explicitStatus !== SpanStatusCode.ERROR;
      const status = success ? 'success' : 'error';
      callCounter?.add(1, { operation: spanName, status });
      durationHistogram?.record(duration, { operation: spanName, status });
      if (explicitStatus === undefined) {
        span.setStatus({ code: SpanStatusCode.OK });
      }
      span.setAttributes({
        ...baseAttributes,
        ...outcomeAttributes(explicitStatus, success),
      });
      if (!success) span.setAttribute('error', true);
      handleTailSampling(success, duration);
      return;
    }

    callCounter?.add(1, { operation: spanName, status: 'error' });
    durationHistogram?.record(duration, {
      operation: spanName,
      status: 'error',
    });
    span.setStatus({ code: SpanStatusCode.ERROR, message: 'Unknown error' });
    span.setAttributes({
      ...baseAttributes,
      'operation.success': false,
      error: true,
    });

    const thrown = toError(error);
    const errorType = errorTypeOf(error);
    // Each field read on its own, so the tail-sampling verdict below still runs.
    const exception = exceptionOf(thrown, errorType);
    const { message, stack } = exception;
    const truncatedMessage = truncateErrorMessage(
      (isErrorValue(error) ? message : undefined) ?? 'Unknown error',
    );

    span.setStatus({ code: SpanStatusCode.ERROR, message: truncatedMessage });
    span.setAttributes({
      'exception.type': errorType,
      'exception.message': truncatedMessage,
    });
    setErrorType(span, errorType);
    if (isErrorValue(error) && stack) {
      span.setAttribute(
        'exception.stack',
        stack.slice(0, FUNCTIONAL_ERROR_MESSAGE_LIMIT),
      );
    }
    recordThrown(span, error, exception);
    // The original error, so a sampler can check its class or code.
    handleTailSampling(false, duration, thrown);
  } catch {
    // The error status set above stands.
  } finally {
    span.end();
  }
}

/** An error.type the function set itself wins, as with ctx.recordError(). */
function setErrorType(span: Span, errorType: string): void {
  // SAFETY: an SDK span (and the test collector's) exposes the attributes set
  // so far; a span that does not reads as undefined and gets error.type set.
  const setSoFar = (span as { attributes?: Attributes }).attributes;
  if (setSoFar?.['error.type'] === undefined) {
    span.setAttribute('error.type', errorType);
  }
}

/**
 * Deliver what a finished root operation queued, as `init()`'s
 * `flushOnRootSpanEnd` and `forceFlushOnShutdown` say. `trace()` does this
 * itself; call it after a `track()` that runs once the root span has ended.
 * Never throws.
 *
 * `withinRateLimit` is for a server about to answer a request: events over the
 * queue's rate limit go out in the background instead of holding the answer.
 */
export async function flushRootTelemetry(
  options: Pick<TracingOptions, 'flushOnRootSpanEnd'> & {
    withinRateLimit?: boolean;
  } = {},
): Promise<void> {
  const initConfig = getInitConfig();
  if (!(options.flushOnRootSpanEnd ?? initConfig?.flushOnRootSpanEnd ?? true))
    return;
  try {
    const queue = getEventQueue();
    if (queue && queue.size() > 0)
      await (options.withinRateLimit
        ? queue.flushWithinRateLimit()
        : queue.flush());
    if (initConfig?.forceFlushOnShutdown) {
      await Promise.all([
        flushTracerProviders(getSdk()),
        // `ctx.event` and the like leave as log records.
        flushInTurn(logs.getLoggerProvider()),
      ]);
    }
  } catch (error) {
    initConfig?.logger?.error?.(
      { err: error instanceof Error ? error : undefined },
      `[autotel] Auto-flush failed${error instanceof Error ? '' : `: ${String(error)}`}`,
    );
  }
}

/** Used when neither the wrapper nor `init()` chose a sampler. */
const FALLBACK_SAMPLER = new AlwaysSampler();

function wrapWithTracingSync<TArgs extends unknown[], TReturn>(
  fnFactory: (
    ctx: TraceContext,
    // PromiseLike, not just Promise: see promiseFromThenable.
  ) => (...args: TArgs) => TReturn | PromiseLike<TReturn>,
  options: TracingOptions<TArgs, TReturn>,
  variableName?: string,
): WrappedFunction<TArgs, TReturn> {
  const { meter } = getConfig();
  // Resolved per call, not here: a wrapper is usually created at module load,
  // which for most apps is before `init()` has run. Reading the configured
  // sampler at wrap time would freeze in whatever was true too early. The
  // tracer is read per call for the same reason: `configure({ tracer })`,
  // which `createTraceCollector()` calls, must reach wrappers that already exist.
  const resolveSampler = (): Sampler =>
    options.sampler ?? getConfiguredSampler() ?? FALLBACK_SAMPLER;
  // SAFETY: getSpanName reads only `name` and `displayName` off the function
  // it is given, to infer a span name. A factory has those too - it is the
  // caller's own function - and nothing else about it is read.
  const spanName = getSpanName(
    options,
    fnFactory as unknown as InstrumentableFunction<TArgs, TReturn>,
    variableName,
  );
  const callCounter = options.withMetrics
    ? meter.createCounter(`${spanName}.calls`, {
        description: `Call count for ${spanName}`,
        unit: '1',
      })
    : undefined;
  const durationHistogram = options.withMetrics
    ? meter.createHistogram(`${spanName}.duration`, {
        description: `Duration for ${spanName}`,
        unit: 'ms',
      })
    : undefined;

  function wrappedFunction(
    this: unknown,
    ...args: TArgs
  ): TReturn | Promise<TReturn> {
    const samplingContext: SamplingContext = {
      operationName: spanName,
      args,
      metadata: {},
    };
    const sampler = resolveSampler();
    const activeSpan = otelTrace.getActiveSpan();
    const parent = options.startNewRoot ? undefined : activeSpan?.spanContext();
    // A sampled parent in this process has decided for its trace, so the
    // child is kept with it. The sampler still runs: AdaptiveSampler records
    // its baseline here for the tail decision.
    const parentSampled =
      parent !== undefined &&
      !parent.isRemote &&
      (parent.traceFlags & TraceFlags.SAMPLED) !== 0;
    const shouldSample = sampler.shouldSample(samplingContext) || parentSampled;
    const sampleRate = sampler.sampleRate?.(samplingContext);
    const needsTailSampling = sampler.needsTailSampling?.() ?? false;

    if (!shouldSample && !needsTailSampling) {
      const unsampled = fnFactory(createDummyCtx()).call(this, ...args);
      // A thenable becomes a real Promise here so the unsampled path hands back
      // the same shape as the sampled one. Synchronous results stay synchronous.
      // SAFETY: promiseFromThenable() returns undefined only for a non-thenable, so the
      // fallback is a plain TReturn — a narrowing the compiler cannot see.
      return (promiseFromThenable(unsampled) ?? unsampled) as
        TReturn | Promise<TReturn>;
    }

    const startTime = performance.now();
    // A span with a remote parent (an incoming traceparent) is this process's root.
    const isRootSpan =
      options.startNewRoot ||
      activeSpan === undefined ||
      activeSpan.spanContext().isRemote === true;
    const flushWhenRoot = async () => {
      if (isRootSpan) await flushRootTelemetry(options);
    };
    const spanOptions: import('@opentelemetry/api').SpanOptions = {};
    if (options.startNewRoot) spanOptions.root = true;
    if (options.spanKind !== undefined) spanOptions.kind = options.spanKind;

    const { tracer } = getConfig();
    return tracer.startActiveSpan(
      spanName,
      spanOptions,
      options.startNewRoot
        ? getActiveContextWithBaggage()
        : withEnvParent(getActiveContextWithBaggage()),
      (span) =>
        runInOperationContext(spanName, () =>
          runWithTraceContextStorage(() => {
            let shouldKeepSpan = true;
            setSpanName(span, spanName);
            if (sampleRate !== undefined && sampleRate > 1) {
              span.setAttribute(AUTOTEL_SAMPLING_RATE, sampleRate);
            }

            const fn = fnFactory(createTraceContext(span));
            const argsAttributes: Attributes = {
              ...captureInputAttrs(args, options.captureInput),
              ...options.attributesFromArgs?.(args),
            };
            const handleTailSampling = (
              success: boolean,
              duration: number,
              error?: Error,
            ) => {
              if (
                needsTailSampling &&
                sampler.shouldKeepTrace &&
                !isForceKept(span)
              ) {
                // A debug request is a verdict too: an unevaluated span leaves
                // the trace to the processor, which would sample it out.
                shouldKeepSpan =
                  debugCaptureRequested() ||
                  sampler.shouldKeepTrace(
                    { ...samplingContext, traceId: span.spanContext().traceId },
                    { success, duration, error },
                  );
                span.setAttribute(AUTOTEL_SAMPLING_TAIL_KEEP, shouldKeepSpan);
                span.setAttribute(AUTOTEL_SAMPLING_TAIL_EVALUATED, true);
              }
            };
            const onSuccess = (result: Awaited<TReturn>) => {
              const duration = performance.now() - startTime;
              // An explicit ERROR status marks the operation failed.
              const explicitStatus = explicitSpanStatus(span);
              const failure = options.result
                ? resultFailure(result)
                : undefined;
              const success =
                explicitStatus === undefined
                  ? failure === undefined
                  : explicitStatus !== SpanStatusCode.ERROR;
              const status = success ? 'success' : 'error';
              callCounter?.add(1, { operation: spanName, status });
              durationHistogram?.record(duration, {
                operation: spanName,
                status,
              });
              const resultAttributes: Attributes = {
                ...captureOutputAttrs(result, options.captureOutput),
                ...options.attributesFromResult?.(result),
              };
              if (explicitStatus === undefined) {
                span.setStatus(
                  failure
                    ? {
                        code: SpanStatusCode.ERROR,
                        message: truncateErrorMessage(
                          failure.message ?? 'Unknown error',
                        ),
                      }
                    : { code: SpanStatusCode.OK },
                );
              }
              span.setAttributes({
                ...argsAttributes,
                ...resultAttributes,
                'operation.name': spanName,
                'code.function': spanName,
                'operation.duration': duration,
                ...outcomeAttributes(explicitStatus, success),
              });
              if (!success) span.setAttribute('error', true);
              if (failure && !success) setErrorType(span, failure.type);
              handleTailSampling(
                success,
                duration,
                success ? undefined : failure?.error,
              );
              span.end();
              return result;
            };
            const onError = (cause: unknown): never => {
              finalizeThrownSpan(cause, options.isError, {
                span,
                spanName,
                duration: performance.now() - startTime,
                callCounter,
                durationHistogram,
                handleTailSampling,
                extraAttributes: argsAttributes,
              });
              throw cause;
            };

            try {
              callCounter?.add(1, {
                operation: spanName,
                status: 'started',
              });
              const spanContext = otelTrace.setSpan(
                getActiveContextWithBaggage(),
                span,
              );
              const result = context.with(
                isRootSpan ? withLocalRoot(spanContext, span) : spanContext,
                () => fn.call(this, ...args),
              );
              // Anything thenable, not just native Promises.
              const resultPromise = promiseFromThenable(result);
              if (resultPromise) {
                return resultPromise.then(
                  async (value) => {
                    // SAFETY: Promise fulfillment is the awaited function result.
                    const completed = onSuccess(value as Awaited<TReturn>);
                    await flushWhenRoot();
                    return completed;
                  },
                  async (error) => {
                    try {
                      return onError(error);
                    } finally {
                      await flushWhenRoot();
                    }
                  },
                );
              }
              // SAFETY: this branch established that the result is synchronous.
              const completed = onSuccess(result as Awaited<TReturn>);
              void flushWhenRoot();
              return completed;
            } catch (error) {
              try {
                return onError(error);
              } finally {
                void flushWhenRoot();
              }
            }
          }),
        ),
    );
  }

  Object.defineProperty(wrappedFunction, 'name', {
    value: variableName || 'trace',
    configurable: true,
  });
  return wrappedFunction;
}

/** Wrap an explicit `(ctx) => (...args) => result` context factory. */
export function wrapFactoryWithTracing<TArgs extends unknown[], TReturn>(
  factory: (
    ctx: TraceContext,
    // PromiseLike, not just Promise: see promiseFromThenable.
  ) => (...args: TArgs) => TReturn | PromiseLike<TReturn>,
  options: TracingOptions<TArgs, TReturn>,
  variableName?: string,
): WrappedFunction<TArgs, TReturn> {
  return wrapWithTracingSync(
    factory,
    options,
    // SAFETY: resolveVariableName reads the function's own name, which every
    // function has.
    resolveVariableName(factory as InstrumentableFunction, variableName),
  );
}

/** Wrap a plain function without injecting a context argument. */
export function wrapPlainWithTracing<TArgs extends unknown[], TReturn>(
  fn: (...args: TArgs) => TReturn | Promise<TReturn>,
  options: TracingOptions<TArgs, TReturn>,
  variableName?: string,
): WrappedFunction<TArgs, TReturn> {
  const effectiveVariableName = resolveVariableName(
    // SAFETY: as above - only the function's own name is read.
    fn as InstrumentableFunction,
    variableName,
  );
  const checked = warnOnCtxFactory(fn, options.name ?? effectiveVariableName);
  return wrapWithTracingSync(
    (_ctx: TraceContext) => checked,
    options,
    effectiveVariableName,
  );
}

/**
 * Say so when `trace()` is handed a context factory, the `withTracing` form.
 *
 * `trace(name, ctx => async () => ...)` compiles, and calling the wrapper
 * returns the inner function unrun while the span ends OK. The signature is a callback that declares a
 * parameter, called with none, returning a function. A curried function called
 * with its argument does not match. This only observes; what runs is unchanged.
 */
function warnOnCtxFactory<TArgs extends unknown[], TReturn>(
  fn: (...args: TArgs) => TReturn | Promise<TReturn>,
  name: string | undefined,
): (...args: TArgs) => TReturn | Promise<TReturn> {
  if (fn.length === 0) return fn;
  let warned = false;
  return function (this: unknown, ...args: TArgs) {
    const result = fn.apply(this, args);
    if (!warned && args.length === 0 && typeof result === 'function') {
      warned = true;
      console.warn(
        `[autotel] trace('${name ?? 'anonymous'}') returned a function without running it. ` +
          'trace(name, fn) wraps fn itself; for the (ctx) => async () => ... factory form use ' +
          'withTracing({ name })(ctx => ...), or trace.run(name, ctx => ...) to run it now.',
      );
    }
    return result;
  };
}

/** Run one operation immediately with its span-bound context. */
export function runWithTraceContext<TReturn>(
  operation: (ctx: TraceContext) => TReturn | Promise<TReturn>,
  options: TracingOptions<[], TReturn>,
): TReturn | Promise<TReturn> {
  const wrapped = wrapFactoryWithTracing<[], TReturn>(
    (ctx) => () => operation(ctx),
    options,
  );
  return wrapped();
}
