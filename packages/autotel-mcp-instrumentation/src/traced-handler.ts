import { context, SpanStatusCode } from '@opentelemetry/api';
import { withTracing, SpanKind, type TraceContext } from '#runtime';
import { recordCall } from './analytics';
import { currentCall } from './call-event';
import {
  callerRejection,
  capturedPayload,
  failureMessage,
  recordableError,
  rethrowOriginal,
  settleCallerRejection,
  thrownInSpan,
} from './content.js';
import { serverParentContext } from './context';
import { errorType, isCallerError, rpcStatusCode } from './error-name.js';
import {
  applyFailureGrouping,
  classifyFailure,
  extractFailureText,
  failureTextFromError,
  type McpFailureCategory,
} from './failure';
import { sinceToolList } from './list-timing.js';
import { recordServerOperationDuration } from './metrics';
import {
  type CurrentRegistration,
  type RegisteredType,
  unlessItThrows,
} from './registration.js';
import {
  clientOf,
  isAbortOf,
  isCancelled,
  readCallPayload,
  readRequestFacts,
  type RequestFacts,
} from './request-facts';
import { requestedName } from './request-handlers';
import {
  applyManifestAssessment,
  applyToolAnnotations,
  enforceOutputBudget,
  recordPayloadSize,
  runClassifier,
  safeStringify,
} from './security.js';
import { MCP_METHODS, MCP_SEMCONV } from './semantic-conventions';
import { applyTaskFacts, readTaskFacts } from './task-handles';
import {
  createdTask,
  elicitationActions,
  relatedTaskId,
  taskAttributes,
} from './tasks-skills';
import { type resolveConfig, resolveSecurityEventBridge } from './types';
import type { McpMetricAttributes } from './types.js';
import { asString, readProperty } from './values.js';

export type ResolvedConfig = ReturnType<typeof resolveConfig> & {
  /** The connection's client, for a 2025-era request (the SDK's getClientVersion). */
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the SDK's getClientVersion result; its shape varies by SDK version and is read by the client-attribute code.
  connectionClient?: () => unknown;
};

function securityBridge(
  config: ResolvedConfig,
  toolName?: string,
):
  | {
      bridge: NonNullable<ReturnType<typeof resolveSecurityEventBridge>>;
      toolName?: string;
    }
  | undefined {
  const bridge = resolveSecurityEventBridge(config);
  if (!bridge) return undefined;
  return { bridge, toolName };
}

/** Run the configured classifier over one payload, swallowing absence/errors. */
async function classify(
  ctx: TraceContext,
  config: ResolvedConfig,
  source: 'arguments' | 'result',
  type: RegisteredType,
  name: string,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a tool's arguments or result: any payload the caller or handler supplies, handed to the user's classifier as is.
  value: unknown,
): Promise<void> {
  if (!config.securityClassifier) return;
  if (source === 'arguments' && !config.classifyArguments) return;
  if (source === 'result' && !config.classifyResults) return;
  if (value === undefined) return;
  await runClassifier(
    ctx,
    config.securityClassifier,
    {
      source,
      type,
      name,
      text: safeStringify(value),
      value,
    },
    securityBridge(config, name),
  );
}

function getPayloadSizeAttribute(
  type: RegisteredType,
  phase: 'arguments' | 'result',
): string {
  if (type === 'tool') {
    return phase === 'arguments'
      ? MCP_SEMCONV.TOOL_ARGUMENTS_SIZE
      : MCP_SEMCONV.TOOL_RESULT_SIZE;
  }
  return phase === 'arguments'
    ? MCP_SEMCONV.PAYLOAD_ARGUMENTS_SIZE
    : MCP_SEMCONV.PAYLOAD_RESULT_SIZE;
}

function getEntityAttributes(
  type: RegisteredType,
  name: string,
  resourceUri?: string,
) {
  switch (type) {
    case 'tool': {
      return { [MCP_SEMCONV.TOOL_NAME]: name };
    }
    case 'resource': {
      return { [MCP_SEMCONV.RESOURCE_URI]: resourceUri ?? name };
    }
    case 'prompt': {
      return { [MCP_SEMCONV.PROMPT_NAME]: name };
    }
  }
}

/**
 * The handler returned `input_required` (MCP 2026-07-28 multi-round-trip)
 * rather than a result: it paused for elicitation/sampling/roots and the client
 * will retry. Applies to prompts and resources as well as tools.
 *
 * Uses the SDK's own discriminator. The `inputRequests` / `requestState`
 * members are NOT reliable tells — results are passthrough-typed, so a handler
 * may legitimately return a field by either name.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a handler's result, passthrough-typed by the SDK; only its discriminator is read.
function isInputRequired(result: unknown): boolean {
  return readProperty(result, 'resultType') === 'input_required';
}

/** Map operation type to MCP method name */
export function getMethodName(type: RegisteredType): string {
  switch (type) {
    case 'tool': {
      return MCP_METHODS.TOOLS_CALL;
    }
    case 'resource': {
      return MCP_METHODS.RESOURCES_READ;
    }
    case 'prompt': {
      return MCP_METHODS.PROMPTS_GET;
    }
  }
}

/** Build spec-compliant span name. Resources use method only (cardinality risk). */
function getSpanName(type: RegisteredType, name: string): string {
  if (type === 'resource') {
    return getMethodName(type);
  }
  return `${getMethodName(type)} ${name}`;
}

/** One call, as its span, metric and custom attributes describe it. */
interface TracedCall {
  type: RegisteredType;
  name: string;
  resourceUri?: string;
  payload?: ReturnType<typeof readCallPayload>;
}

/** What the request says about itself: its task, protocol, session and client. */
function applyRequestAttributes(
  ctx: TraceContext,
  config: ResolvedConfig,
  request: RequestFacts,
  { type, name }: TracedCall,
  task: ReturnType<typeof readTaskFacts>,
): void {
  // A request made on behalf of a task names it in _meta.
  const relatedTask = relatedTaskId(request.meta);
  if (relatedTask) ctx.setAttribute(MCP_SEMCONV.TASK_ID, relatedTask);
  // A retry after a pause: what the user answered.
  const actions = elicitationActions(request.inputResponses);
  if (actions.length > 0)
    ctx.setAttribute(MCP_SEMCONV.ELICITATION_ACTION, actions);

  // Recommended: network transport, plus whatever the request itself
  // told us. On 2026-07-28 that is the protocol revision (per-request,
  // no handshake to pin it); on a 2025-era connection it is the session
  // ID (which 2026-07-28 has no such thing as). Both come off the
  // request rather than from config, so one instrumented server can
  // answer many callers correctly.
  if (config.networkTransport) {
    ctx.setAttribute(MCP_SEMCONV.NETWORK_TRANSPORT, config.networkTransport);
  }
  const protocolVersion = asString(request.protocolVersion);
  if (protocolVersion !== undefined) {
    ctx.setAttribute(MCP_SEMCONV.PROTOCOL_VERSION, protocolVersion);
  }
  // Request first, config only as a legacy fallback. A modern request is
  // sessionless even over stdio, so never attach a transport or configured
  // v1 ID when its per-request protocol envelope is present.
  const sessionId =
    request.protocolVersion === undefined
      ? (request.sessionId ?? config.sessionId)
      : undefined;
  const sessionIdText = asString(sessionId);
  if (sessionIdText !== undefined) {
    ctx.setAttribute(MCP_SEMCONV.SESSION_ID, sessionIdText);
  }

  if (task) applyTaskFacts(ctx, task, config, name);
  // Last in the session order: the MCP transport's own session, when
  // nothing chose one (an application session, the agent's handle).
  if (type === 'tool' && !task?.conversationId && request.sessionId) {
    const transportSession = asString(request.sessionId);
    if (transportSession) {
      ctx.setAttribute(MCP_SEMCONV.CONVERSATION_ID, transportSession);
      ctx.setAttribute(MCP_SEMCONV.SESSION_HANDLE_SOURCE, 'transport');
    }
  }

  const client = clientOf(request, config);
  if (client.name) ctx.setAttribute(MCP_SEMCONV.CLIENT_NAME, client.name);
  if (client.version)
    ctx.setAttribute(MCP_SEMCONV.CLIENT_VERSION, client.version);
}

/** The size, classifier verdict and opt-in content of the arguments. */
async function inspectArguments(
  ctx: TraceContext,
  config: ResolvedConfig,
  { type, name, payload }: TracedCall,
): Promise<void> {
  if (payload === undefined) return;
  if (config.recordPayloadSize)
    recordPayloadSize(ctx, getPayloadSizeAttribute(type, 'arguments'), payload);
  await classify(ctx, config, 'arguments', type, name, payload);
  if (type !== 'tool' || !config.captureToolArgs) return;
  const captured = capturedPayload(config, payload, {
    kind: 'input',
    type,
    name,
  });
  if (captured !== undefined)
    ctx.setAttribute(MCP_SEMCONV.TOOL_CALL_ARGUMENTS, captured);
}

/** The size, budget, classifier verdict and opt-in content of the result. */
async function inspectResult(
  ctx: TraceContext,
  config: ResolvedConfig,
  { type, name, resourceUri }: TracedCall,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a handler's result, passthrough-typed by the SDK; measured and handed on as is.
  result: unknown,
): Promise<void> {
  if (result === undefined) return;
  const size = config.recordPayloadSize
    ? recordPayloadSize(ctx, getPayloadSizeAttribute(type, 'result'), result)
    : safeStringify(result).length;
  if (config.outputCharBudget !== undefined)
    enforceOutputBudget(
      ctx,
      size,
      config.outputCharBudget,
      getEntityAttributes(type, name, resourceUri),
      securityBridge(config, name),
    );
  await classify(ctx, config, 'result', type, name, result);
  if (type !== 'tool' || !config.captureToolResults) return;
  const captured = capturedPayload(config, result, {
    kind: 'output',
    type,
    name,
  });
  if (captured !== undefined)
    ctx.setAttribute(MCP_SEMCONV.TOOL_CALL_RESULT, captured);
}

/** The application's own attributes. A callback that throws adds none. */
function applyCustomAttributes(
  ctx: TraceContext,
  config: ResolvedConfig,
  { type, name, payload }: TracedCall,
  outcome: { result?: unknown } = {},
): void {
  const custom = unlessItThrows(() =>
    config.customAttributes?.({ type, name, args: payload, ...outcome }),
  );
  if (custom) {
    // SAFETY: custom attributes are the caller's own, already declared as
    // span-attribute values by the options type they came from.
    ctx.setAttributes(custom as Record<string, string | number | boolean>);
  }
}

/** A view's URI without its query, a cache key that changes on every build. */
function withoutCacheKey(uri: string | undefined): string | undefined {
  return uri?.startsWith('ui://') ? uri.split('?')[0] : uri;
}

/**
 * Wrap a handler function with spec-compliant OpenTelemetry tracing
 */
export function wrapHandler<T extends (...args: any[]) => any>(
  type: RegisteredType,
  registeredName: string,
  handler: T,
  config: ResolvedConfig,
  registeredUri?: string,
  { live, annotations, manifestAssessment }: CurrentRegistration = {},
  /**
   * True for a request hook that runs before the SDK validates the request:
   * the name comes from the client, and `resourceUri` may expand a template.
   */
  requestHook = false,
): T {
  const methodName = getMethodName(type);

  // SAFETY: the wrapper forwards every argument to handler and resolves with
  // its result; the SDK awaits whatever a handler returns, so it stands in for T.
  // A function with a `this`, for the SDKs call some as a method.
  return async function (this: any, ...args: any[]) {
    // What the request asked for, where that is this registration.
    const requested = requestedName(args);
    const sinceList = type === 'tool' ? sinceToolList() : undefined;
    const alias =
      requested !== undefined && live?.calledAs?.has(requested)
        ? requested
        : undefined;
    const uriAlias = type === 'resource' ? alias : undefined;
    const name =
      (type === 'resource'
        ? // Changed in place too, for its URI is what it is served by.
          asString(unlessItThrows(() => readProperty(live?.registered, 'name')))
        : alias) ??
      live?.name ??
      registeredName;
    const resourceUri = withoutCacheKey(
      uriAlias ?? live?.resourceUri ?? registeredUri,
    );
    const spanName = getSpanName(type, name);
    // A request hook's URI may expand a template, so it labels no metric.
    const metricLabels =
      requestHook && type === 'resource'
        ? {}
        : getEntityAttributes(type, name, resourceUri);
    // The request `_meta` (where traceparent rides) lives on the handler's
    // context argument, never in the validated arguments. Establishing where
    // the context is also tells us whether there is a payload at all.
    const request = readRequestFacts(args);
    const call: TracedCall = {
      type,
      name,
      resourceUri,
      payload: readCallPayload(args, request),
    };
    const task = type === 'tool' ? readTaskFacts() : undefined;

    // Parent: the caller's context from _meta, or the host's span when the
    // host has already joined that trace (see serverParentContext).
    const parentContext = serverParentContext(request.meta);

    // Run handler in parent context
    return context.with(parentContext, async () => {
      const run = async (ctx: TraceContext) => {
        const startTime = performance.now();

        const recordDuration = (
          outcome: McpMetricAttributes,
          labels: McpMetricAttributes = metricLabels,
        ) => {
          if (!config.enableMetrics) return;
          recordServerOperationDuration(
            (performance.now() - startTime) / 1000,
            { [MCP_SEMCONV.METHOD_NAME]: methodName, ...labels, ...outcome },
          );
        };
        const noteCancelled = () => {
          const cancelled = isCancelled(request);
          if (cancelled) ctx.setAttribute(MCP_SEMCONV.REQUEST_CANCELLED, true);
          return cancelled;
        };

        ctx.setAttribute(MCP_SEMCONV.METHOD_NAME, methodName);
        for (const [key, value] of Object.entries(
          getEntityAttributes(type, name, resourceUri),
        ))
          ctx.setAttribute(key, value);
        if (type === 'tool') {
          ctx.setAttribute(MCP_SEMCONV.OPERATION_NAME, 'execute_tool');
          if (sinceList !== undefined)
            ctx.setAttribute(MCP_SEMCONV.TOOL_SINCE_LIST_MS, sinceList);
        }
        applyRequestAttributes(ctx, config, request, call, task);

        // Security: annotation hints (tool trust profile / malicious-manifest
        // vector). Before the wait below, in which the definition may change.
        if (type === 'tool' && config.captureToolAnnotations)
          unlessItThrows(() => applyToolAnnotations(ctx, annotations?.()));

        if (manifestAssessment) {
          applyManifestAssessment(
            ctx,
            await manifestAssessment(name, uriAlias),
            getEntityAttributes(type, name, resourceUri),
            securityBridge(config, type === 'tool' ? name : undefined),
          );
        }

        await inspectArguments(ctx, config, call);
        applyCustomAttributes(ctx, config, call);

        try {
          // `identify` runs beside the handler; whatever it settled by now
          // is recorded, and it is never waited for.
          const result = await Promise.resolve(
            // oxlint-disable-next-line anti-slop/no-reflect-apply -- the handler is the application's: it may have no `apply` of its own.
            Reflect.apply(handler, this, args),
          ).finally(() => {
            if (task?.userId)
              ctx.setAttribute(MCP_SEMCONV.USER_ID, task.userId);
          });

          await inspectResult(ctx, config, call, result);

          // Multi-round-trip: a paused call is neither a success nor an
          // error, so its status is left UNSET rather than claiming OK — a
          // success-rate panel must not count a pause as completed work.
          const paused = isInputRequired(result);
          if (paused) {
            ctx.setAttribute(MCP_SEMCONV.INPUT_REQUIRED, true);
          }
          const cancelled = noteCancelled();
          const failed = result?.isError && !cancelled;
          // Ran as a task: the call only accepted the work, which tasks/* then
          // report on. Status stays UNSET, as for a pause: nothing completed yet.
          const createdAsTask = createdTask(result);
          if (createdAsTask) {
            ctx.setAttributes(taskAttributes(createdAsTask));
            ctx.setAttribute(MCP_SEMCONV.TASK_AUGMENTED, true);
          }

          // Error handling: tool error via isError
          let failureCategory: McpFailureCategory | undefined;
          if (failed) {
            ctx.setAttribute(MCP_SEMCONV.ERROR_TYPE, '_OTHER');
            const failureText = extractFailureText(result);
            failureCategory = applyFailureGrouping(ctx, failureText);
            ctx.setStatus({
              code: SpanStatusCode.ERROR,
              message: config.captureErrors
                ? failureMessage(config, failureText, name)
                : undefined,
            });
          } else if (paused || createdAsTask || cancelled) {
            // Set, not left: an unset status is reported as OK when the span ends.
            ctx.setStatus({ code: SpanStatusCode.UNSET });
          } else {
            ctx.setStatus({ code: SpanStatusCode.OK });
          }

          applyCustomAttributes(ctx, config, call, { result });
          recordDuration({
            // Keeps "asked a question" out of the did-the-work latency bucket.
            ...(paused && { [MCP_SEMCONV.INPUT_REQUIRED]: true }),
            ...(createdAsTask && { [MCP_SEMCONV.TASK_AUGMENTED]: true }),
            ...(cancelled && { [MCP_SEMCONV.REQUEST_CANCELLED]: true }),
            ...(failed && { [MCP_SEMCONV.ERROR_TYPE]: '_OTHER' }),
            ...(failureCategory && {
              [MCP_SEMCONV.FAILURE_CATEGORY]: failureCategory,
            }),
          });

          return result;
        } catch (error) {
          // In a request hook, -32602 / -32601 means the SDK found no handler
          // for the requested name. That name came from the client, so it stays
          // off the span name and the duration metric.
          const code = readProperty(error, 'code');
          const rejected =
            requestHook && (code === -32_602 || code === -32_601);
          if (rejected) ctx.updateName(methodName);
          const statusCode = rpcStatusCode(error);
          if (statusCode)
            ctx.setAttribute(MCP_SEMCONV.RPC_STATUS_CODE, statusCode);
          const cancelled = noteCancelled();
          const callerError = cancelled || isCallerError(error);
          // Neither the caller's mistake nor the cancellation itself.
          const ownError =
            !isCallerError(error) && !(cancelled && isAbortOf(request, error));
          const thrownText = failureTextFromError(error);
          const thrownCategory =
            thrownText && !callerError
              ? classifyFailure(thrownText)
              : undefined;

          // What the span may say about it: the text only with
          // captureErrorMessages, through redact.
          const recorded = recordableError(config, error, name);

          // Record exception if configured
          if (config.captureErrors && ownError) {
            // recordError() sets ERROR, which a later UNSET cannot replace.
            if (!cancelled) ctx.recordError(recorded);
            ctx.setAttribute(MCP_SEMCONV.ERROR_TYPE, errorType(error));
            applyFailureGrouping(ctx, thrownText);
          }

          recordDuration(
            {
              ...(statusCode && { [MCP_SEMCONV.RPC_STATUS_CODE]: statusCode }),
              ...(cancelled && { [MCP_SEMCONV.REQUEST_CANCELLED]: true }),
              ...(!callerError && {
                [MCP_SEMCONV.ERROR_TYPE]: errorType(error),
              }),
              ...(thrownCategory && {
                [MCP_SEMCONV.FAILURE_CATEGORY]: thrownCategory,
              }),
            },
            rejected ? {} : undefined,
          );

          // The caller's request could not be served: not a server failure.
          // Set, not left: an unset status is reported as OK when the span ends.
          if (callerError) {
            ctx.setStatus({ code: SpanStatusCode.UNSET });
            return callerRejection(error);
          }

          // The span records what it throws, so it throws the recordable
          // copy; the SDK gets the original back below.
          throw thrownInSpan(error, recorded);
        }
      };
      return withTracing({
        name: spanName,
        spanKind: SpanKind.SERVER,
        // The request's event comes after this span and delivers both.
        ...(currentCall() && { flushOnRootSpanEnd: false }),
      })(
        (span: TraceContext) => () =>
          config.trackCalls ? recordCall(span, run) : run(span),
      )().then(settleCallerRejection, rethrowOriginal);
    });
  } as T;
}
