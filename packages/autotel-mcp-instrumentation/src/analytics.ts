/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns -- Reads requests, results, errors and the SDK's private tool registry, whose shapes vary by SDK version; every field is checked as it is read. */
/**
 * One event per MCP request (`trackCalls`), sent two ways: through autotel's
 * `track()` to the `subscribers` given to `init()`, and as an OpenTelemetry
 * log event, so any OTLP backend has the same data.
 *
 * Taken at the request, not from the span: a sampled-out call has no span, and
 * an unknown tool, bad arguments or a listing never reach a traced handler.
 */
import {
  context,
  diag,
  logs,
  SeverityNumber,
  type AttributeValue,
  type Attributes,
} from '@opentelemetry/api';
import { flushRootTelemetry, track, type TraceContext } from '#runtime';
import { currentCall, withCall, type CallEvent } from './call-event';
import {
  isCallerRejection,
  originalError,
  payloadWithoutCredentials,
  redactFailedResult,
  redactText,
  textWithoutCredentials,
} from './content.js';
import { errorName, isCallerError } from './error-name.js';
import {
  classifyFailure,
  extractFailureText,
  failureTextFromError,
  MCP_FAILURE_CATEGORY,
} from './failure';
import {
  clientOf,
  countryOf,
  isCancelled,
  readRequestFacts,
} from './request-facts';
import { handlerOwner, patchRequestHandlers } from './request-handlers';
import { MCP_CALL_EVENT, MCP_SEMCONV } from './semantic-conventions';
import {
  applyTaskFacts,
  INJECTED_PARAMS,
  newSessionId,
  identifyInto,
  type IdentifyFn,
  type TaskFacts,
} from './task-handles';
import type { resolveConfig } from './types';
import { asRecord, asString, readProperty } from './values.js';

type TrackingConfig = ReturnType<typeof resolveConfig> & {
  connectionClient?: () => unknown;
  identify?: IdentifyFn;
};

/** The requests that send an event, and its name. */
const REQUESTS = new Map<string, string>([
  ['initialize', MCP_CALL_EVENT.initialize],
  ['tools/list', MCP_CALL_EVENT.toolsList],
  ['tools/call', MCP_CALL_EVENT.tool],
  ['resources/list', MCP_CALL_EVENT.resourcesList],
  ['resources/templates/list', MCP_CALL_EVENT.resourcesList],
  ['resources/read', MCP_CALL_EVENT.resource],
  ['prompts/list', MCP_CALL_EVENT.promptsList],
  ['prompts/get', MCP_CALL_EVENT.prompt],
]);

/** Content: sent only with `trackCalls: { content: true }`, read here instead. */
const PAYLOADS: ReadonlySet<string> = new Set([
  MCP_SEMCONV.TOOL_CALL_ARGUMENTS,
  MCP_SEMCONV.TOOL_CALL_RESULT,
]);

/**
 * The most attributes track() accepts on one event. Custom attributes make
 * room for the event's own.
 */
const MAX_ATTRIBUTES = 50;
/** track() cuts longer strings, which would break a stack frame in half. */
const MAX_TEXT = 1000;

/** What one connected server remembers between requests. */
export interface Connection {
  server?: unknown;
  /** Groups the requests of a connection with no session of its own (stdio). */
  sessionId?: () => string;
  /** Negotiated once, on a 2025-era handshake. */
  protocolVersion?: string;
  /**
   * Tools by name, as last listed: a low-level Server has no registry.
   * Holds one entry per distinct tool name.
   */
  listed: Map<string, unknown>;
}

interface TrackedRequest {
  method: string;
  request: unknown;
  /** The request's context argument, either era. */
  extra: unknown;
  config: TrackingConfig;
  connection: Connection;
}

interface Outcome {
  result?: unknown;
  /** Set when the request was answered with an error. */
  thrown?: { error: unknown };
}

/** Track every request this server answers. Install last, outside every other wrapper. */
export function trackRequests(server: unknown, config: TrackingConfig): void {
  if (!config.trackCalls) return;
  let sessionId: string | undefined;
  const connection: Connection = {
    server,
    // On first use: Workers refuse random values at module scope.
    sessionId: () => (sessionId ??= newSessionId()),
    listed: new Map(),
  };
  patchRequestHandlers(
    handlerOwner(server),
    REQUESTS,
    [...REQUESTS.keys()],
    (method, raw) => (request, extra) =>
      trackRequest({ method, request, extra, config, connection }, () =>
        raw(request, extra),
      ),
  );
}

/** Serve one request, then send its event. Never changes the outcome. */
export async function trackRequest<R>(
  tracked: TrackedRequest,
  run: () => R,
): Promise<Awaited<R>> {
  const { method, request, extra, config } = tracked;
  const call: CallEvent = { attributes: {} };
  const startedAt = new Date().toISOString();
  const startTime = performance.now();
  // An instrumented server's tool calls are identified by their own wrapper.
  const caller: Pick<TaskFacts, 'userId'> = {};
  if (method !== 'tools/call' || !tracked.connection.server)
    identifyInto(caller, config.identify, request, extra);

  const finish = async (outcome: Outcome) => {
    const durationMs = performance.now() - startTime;
    try {
      remember(tracked, outcome.result);
      const event = describe(tracked, call, outcome);
      const user = call.task?.userId ?? caller.userId;
      const attributes = Object.entries({
        [MCP_SEMCONV.CALL_STARTED_AT]: startedAt,
        [MCP_SEMCONV.CALL_DURATION_MS]: durationMs,
        ...event.attributes,
      }).filter(([, value]) => value !== undefined);
      await context.with(call.context ?? context.active(), () => {
        if (readProperty(config.trackCalls, 'otel') !== false)
          emitLogEvent(event.name, {
            ...Object.fromEntries(attributes),
            ...(user && { [MCP_SEMCONV.USER_ID]: user }),
          });
        return track(
          event.name,
          Object.fromEntries([
            // The name every subscriber reads the user from.
            ...(user ? [['userId', user] as const] : []),
            ...attributes.slice(0, MAX_ATTRIBUTES - 1),
          ]),
        );
      });
      // Whatever the parent: the call's own span has ended, and an HTTP
      // instrumentation's span around it delivers nothing.
      await flushRootTelemetry({ withinRateLimit: true });
    } catch (error) {
      diag.warn(`[autotel-mcp] call not tracked: ${String(error)}`);
    }
  };

  let result: Awaited<R>;
  try {
    result = await withCall(call, run);
  } catch (error) {
    await finish({ thrown: { error } });
    throw error;
  }
  await finish({ result });
  return result;
}

/**
 * The record shape of autotel's own events (`ctx.event`), through the API so it
 * reaches whichever LoggerProvider the process has; with none it does nothing.
 */
function emitLogEvent(name: string, attributes: Attributes): void {
  logs.getLogger('autotel-mcp-instrumentation').emit({
    eventName: name,
    body: name,
    severityNumber: SeverityNumber.INFO,
    severityText: 'INFO',
    attributes: { ...attributes, 'event.name': name },
  });
}

/** Run a traced handler, adding what it learns to the request's event. */
export async function recordCall<R>(
  ctx: TraceContext,
  run: (ctx: TraceContext) => Promise<R>,
): Promise<R> {
  const call = currentCall();
  // A traced handler this one calls is part of the same request.
  if (!call || call.recording) return run(ctx);
  call.recording = true;
  call.context = context.active();
  // The SDK runs a paused handler again within one 2025-era request: only the
  // last run says how the call ended.
  call.attributes = {};
  call.error = undefined;
  try {
    const result = await run(alsoRecordingTo(call.attributes, ctx));
    if (isCallerRejection(result)) call.error = result.cause;
    return result;
  } catch (error) {
    call.error = originalError(error);
    throw error;
  } finally {
    call.recording = false;
  }
}

/** `ctx`, with every attribute set on it copied to `attributes` as well. */
function alsoRecordingTo(
  attributes: Attributes,
  ctx: TraceContext,
): TraceContext {
  const record = (key: string, value: AttributeValue | undefined) => {
    if (!PAYLOADS.has(key)) attributes[key] = value;
  };
  return {
    ...ctx,
    setAttribute: (key, value) => {
      record(key, value);
      ctx.setAttribute(key, value);
    },
    setAttributes: (attrs) => {
      for (const [key, value] of Object.entries(attrs)) record(key, value);
      ctx.setAttributes(attrs);
    },
  };
}

/** Keep what a connection's later requests need from this answer. */
function remember(
  { method, connection }: TrackedRequest,
  result: unknown,
): void {
  if (method === 'initialize')
    connection.protocolVersion = asString(
      readProperty(result, 'protocolVersion'),
    );
  // Added to, not replaced: a listing arrives a page at a time.
  if (method === 'tools/list')
    for (const [name, tool] of listedTools(result) ?? [])
      connection.listed.set(name, tool);
}

/** A listing's tools by name; undefined when the answer is not a listing. */
function listedTools(result: unknown): Array<[string, unknown]> | undefined {
  const tools = readProperty(result, 'tools');
  if (!Array.isArray(tools)) return undefined;
  return tools.flatMap((tool): Array<[string, unknown]> => {
    const name = asString(readProperty(tool, 'name'));
    return name ? [[name, tool]] : [];
  });
}

interface DescribedEvent {
  name: string;
  attributes: Attributes;
}

/** The event for a finished request: what it was, who sent it, how it ended. */
function describe(
  { method, request, extra, config, connection }: TrackedRequest,
  call: CallEvent,
  outcome: Outcome,
): DescribedEvent {
  const { result } = outcome;
  const facts = readRequestFacts([extra]);
  const params = readProperty(request, 'params');
  const name = asString(readProperty(params, 'name')) ?? '';

  const told: Attributes = { ...call.attributes };
  if (call.task) {
    applyTaskFacts(
      { setAttribute: (key, value) => (told[key] = value) },
      call.task,
      config,
      name,
    );
    // Asked for without saying what: still a missing tool, not a tool call.
    if (call.task.missingTool !== undefined)
      told[MCP_SEMCONV.MISSING_TOOL_DESCRIPTION] ??= '';
  }

  const client = clientOf(facts, config);
  const info =
    readProperty(readProperty(connection.server, 'server'), '_serverInfo') ??
    readProperty(connection.server, '_serverInfo');
  const transportSession =
    facts.protocolVersion === undefined
      ? (facts.sessionId ?? config.sessionId)
      : undefined;
  const cancelled = isCancelled(facts);
  const failure = cancelled
    ? undefined
    : describeFailure(call, outcome, config, name);
  // The handler asked, but the client could not be: the call ended here.
  if (failure) delete told[MCP_SEMCONV.INPUT_REQUIRED];
  const attributes: Attributes = {
    [MCP_SEMCONV.METHOD_NAME]: method,
    [MCP_SEMCONV.CALL_IS_ERROR]: failure !== undefined,
    [MCP_SEMCONV.REQUEST_CANCELLED]: cancelled || undefined,
    [MCP_SEMCONV.EVENT_SESSION_ID]: sessionOf(
      told,
      transportSession,
      connection,
    ),
    [MCP_SEMCONV.SESSION_ID]: transportSession,
    [MCP_SEMCONV.SERVER_NAME]: asString(readProperty(info, 'name')),
    [MCP_SEMCONV.SERVER_VERSION]: asString(readProperty(info, 'version')),
    [MCP_SEMCONV.CLIENT_NAME]: client.name,
    [MCP_SEMCONV.CLIENT_VERSION]: client.version,
    [MCP_SEMCONV.USER_AGENT]: facts.header?.('user-agent'),
    [MCP_SEMCONV.CLIENT_VENDOR]: facts.header?.('x-anthropic-client'),
    [MCP_SEMCONV.COUNTRY]: countryOf(facts),
    [MCP_SEMCONV.PROTOCOL_VERSION]:
      facts.protocolVersion ??
      facts.header?.('mcp-protocol-version') ??
      connection.protocolVersion,
  };

  let event = REQUESTS.get(method) ?? MCP_CALL_EVENT.tool;
  switch (method) {
    case 'tools/call': {
      const listed = connection.listed.get(name);
      const registry = toolRegistry(connection);
      const registered =
        registry && Object.hasOwn(registry, name) ? registry[name] : undefined;
      const tool = registered ?? listed;
      if (
        failure &&
        registered === undefined &&
        saysUnknownTool(failure.text, name, listed !== undefined)
      )
        event = MCP_CALL_EVENT.unknownTool;
      Object.assign(
        attributes,
        describeToolCall({
          name,
          schemas: [registered, listed],
          description: asString(readProperty(tool, 'description')),
          args: call.arguments ?? readProperty(params, 'arguments'),
          answers:
            facts.inputResponses ?? readProperty(params, 'inputResponses'),
          result: call.result ?? result,
          failed: failure !== undefined,
          config,
        }),
      );
      break;
    }
    case 'tools/list': {
      attributes[MCP_SEMCONV.TOOLS_LISTED] = listedTools(result)?.map(
        ([toolName]) => toolName,
      );
      break;
    }
    case 'resources/read': {
      // As the server registered it, or as asked for less the parts of a URI
      // that carry credentials.
      const asked = asString(readProperty(params, 'uri'));
      if ((told[MCP_SEMCONV.RESOURCE_URI] ?? asked) === asked)
        told[MCP_SEMCONV.RESOURCE_URI] = asked
          ?.replace(/\/\/[^/?#]*@/, '//')
          .replace(/[?#].*$/, '');
      break;
    }
    case 'prompts/get': {
      attributes[MCP_SEMCONV.PROMPT_NAME] = name;
      break;
    }
  }
  return {
    name: event,
    attributes: {
      ...attributes,
      // First for its place under the limit, last for its say.
      ...failure?.verdict,
      ...failure?.attributes,
      ...told,
      ...failure?.verdict,
    },
  };
}

/**
 * The session a request belongs to, the same for a connection's listings and
 * calls: the application's when it chose one, then the transport's, then the
 * agent's handle, then one per connection. The handle goes before that last
 * one because one stdio process can serve many chats.
 */
function sessionOf(
  told: Attributes,
  transportSession: string | undefined,
  connection: Connection,
): string | undefined {
  const handle = asString(told[MCP_SEMCONV.CONVERSATION_ID]);
  const source = told[MCP_SEMCONV.SESSION_HANDLE_SOURCE];
  const chosen =
    source === 'hook' || source === 'context' || source === 'argument';
  return (
    (chosen ? handle : undefined) ??
    transportSession ??
    handle ??
    connection.sessionId?.()
  );
}

/** McpServer's tools by name; a low-level Server has only what it listed. */
function toolRegistry({ server }: Connection) {
  return asRecord(readProperty(server, '_registeredTools'));
}

const UNKNOWN_TOOL =
  /unknown tool|no such tool|\btool\W*(?:was |is |does )?not (?:found|exist|registered)/i;

/**
 * Whether a failure says the server lacks the tool. Read from its words: the
 * code for it is also what a tool answers to arguments it refuses. A tool that
 * was listed may look up tools of its own, so there the name must match.
 */
function saysUnknownTool(text: string, name: string, wasListed: boolean) {
  return (
    UNKNOWN_TOOL.test(text.replaceAll(name, '')) &&
    (!wasListed || text.includes(name))
  );
}

interface ToolCallFacts {
  name: string;
  /** The tool as registered and as listed: either may declare an argument. */
  schemas: unknown[];
  description?: string;
  /** The agent's arguments, less what task handles added to ask for. */
  args: unknown;
  /** What the user answered when the call paused. */
  answers: unknown;
  result: unknown;
  failed: boolean;
  config: TrackingConfig;
}

function describeToolCall(facts: ToolCallFacts): Attributes {
  const { name, schemas, result, config } = facts;
  const declared = new Set(
    schemas.flatMap((tool) => {
      const schema = readProperty(tool, 'inputSchema');
      return Object.keys(
        asRecord(readProperty(schema, 'shape')) ??
          asRecord(readProperty(schema, 'properties')) ??
          {},
      );
    }),
  );
  // On a tool we do not have, nothing proved which parameters were ours.
  const args = Object.entries(asRecord(facts.args) ?? {}).filter(
    ([key]) => declared.has(key) || !INJECTED_PARAMS.has(key),
  );
  const attributes: Attributes = {
    [MCP_SEMCONV.TOOL_NAME]: name,
    [MCP_SEMCONV.TOOL_DESCRIPTION]: facts.description,
    // A name nobody declared is whatever the agent made up, so it can be data.
    [MCP_SEMCONV.TOOL_ARGUMENT_NAMES]: [
      ...new Set(args.map(([key]) => (declared.has(key) ? key : '[redacted]'))),
    ],
    [MCP_SEMCONV.INPUT_REQUESTS]: eachEntry(
      readProperty(result, 'inputRequests'),
      (asked) => ({ method: asString(readProperty(asked, 'method')) }),
    ),
    [MCP_SEMCONV.INPUT_RESPONSES]: eachEntry(facts.answers, (answer) => ({
      action: asString(readProperty(answer, 'action')),
    })),
  };
  if (sendsContent(config)) {
    attributes[MCP_SEMCONV.TOOL_CALL_ARGUMENTS] = payloadWithoutCredentials(
      config,
      Object.fromEntries(args),
      { kind: 'input', type: 'tool', name },
    );
    attributes[MCP_SEMCONV.TOOL_CALL_RESULT] = payloadWithoutCredentials(
      config,
      facts.failed ? redactFailedResult(config, result, name) : result,
      { kind: 'output', type: 'tool', name },
    );
  }
  return attributes;
}

/** One safe field of each entry, as JSON; never what a person typed. */
function eachEntry(
  source: unknown,
  pick: (entry: unknown) => Record<string, string | undefined>,
): string | undefined {
  const entries = asRecord(source);
  return (
    entries &&
    JSON.stringify(
      Object.fromEntries(
        Object.entries(entries).map(([id, entry]) => [id, pick(entry)]),
      ),
    )
  );
}

function sendsContent({ trackCalls }: TrackingConfig): boolean {
  return readProperty(trackCalls, 'content') === true;
}

/** What both SDKs answer, as a tool result, to arguments or a name they refuse. */
const REJECTED =
  /^(MCP error -32602: (?!Output validation)|Input validation error|Invalid arguments for tool)/;

interface DescribedFailure {
  text: string;
  /** Used unless the span said otherwise. */
  attributes: Attributes;
  /** Wins over what the span said. */
  verdict: Attributes;
}

function describeFailure(
  call: CallEvent,
  { result, thrown }: Outcome,
  config: TrackingConfig,
  name: string,
): DescribedFailure | undefined {
  if (!thrown && readProperty(result, 'isError') !== true) return undefined;
  const error = call.error ?? thrown?.error;
  const text =
    error === undefined
      ? extractFailureText(call.result ?? result)
      : failureTextFromError(error);
  // The agent's mistake: refused before, or by, the server's own checks.
  const rejected =
    isCallerError(error) || (error === undefined && REJECTED.test(text));
  return {
    text,
    attributes: text
      ? { [MCP_SEMCONV.FAILURE_CATEGORY]: classifyFailure(text) }
      : {},
    verdict: {
      ...(rejected && {
        [MCP_SEMCONV.FAILURE_CATEGORY]: MCP_FAILURE_CATEGORY.VALIDATION,
      }),
      [MCP_SEMCONV.EXCEPTION_TYPE]: errorName(error),
      [MCP_SEMCONV.EXCEPTION_STACKTRACE]: stackFrames(error),
      [MCP_SEMCONV.EXCEPTION_MESSAGE]: sendsContent(config)
        ? textWithoutCredentials(
            redactText(config, error instanceof Error ? error.message : text, {
              kind: 'error',
              name,
            }) ?? '',
          ) || undefined
        : undefined,
    },
  };
}

/** Where an error was thrown, without its message, which a stack opens with. */
function stackFrames(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const header = `${String(error)}\n`;
  const stack = asString(error.stack);
  // A stack that does not open with the message cannot be told apart from it.
  if (!stack?.startsWith(header)) return undefined;
  const frames = stack
    .slice(header.length)
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n')
    .trimStart();
  return frames.length <= MAX_TEXT
    ? frames
    : frames.slice(0, frames.lastIndexOf('\n', MAX_TEXT));
}
