/**
 * autotel's MCP call events (`trackCalls` in autotel-mcp-instrumentation) in
 * the shape PostHog's MCP Analytics reads. PostHog documents it for any sender:
 * https://posthog.com/docs/mcp-analytics/events
 */
import type { EventAttributes } from 'autotel/event-subscriber';
import type { EventPayload } from 'autotel-subscribers';
import { asString } from '../values.js';
import { parseStackBasic } from './error-formatter.js';

/** PostHog's own browser session ids, which its replays are keyed on. */
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A session id of the form PostHog's own MCP SDKs issue, and autotel's. */
export const MCP_SESSION_ID = /^ses_[0-9a-f]{32}$/;

const EVENT_NAMES = new Map([
  ['mcp.tool_call', '$mcp_tool_call'],
  ['mcp.unknown_tool', '$mcp_unknown_tool'],
  ['mcp.resource_read', '$mcp_resource_read'],
  ['mcp.prompt_get', '$mcp_prompt_get'],
  ['mcp.initialize', '$mcp_initialize'],
  ['mcp.tools_list', '$mcp_tools_list'],
  ['mcp.resources_list', '$mcp_resources_list'],
  ['mcp.prompts_list', '$mcp_prompts_list'],
]);

const PROPERTY_NAMES = new Map([
  ['mcp.server.name', '$mcp_server_name'],
  ['mcp.server.version', '$mcp_server_version'],
  ['mcp.client.name', '$mcp_client_name'],
  ['mcp.client.version', '$mcp_client_version'],
  ['mcp.client.vendor', '$mcp_vendor_client'],
  ['user_agent.original', '$mcp_client_user_agent'],
  ['mcp.protocol.version', '$mcp_protocol_version'],
  ['mcp.call.duration_ms', '$mcp_duration_ms'],
  ['mcp.call.is_error', '$mcp_is_error'],
  ['exception.message', '$mcp_error_message'],
  ['mcp.agent.model', '$mcp_llm_model'],
  ['mcp.tool.call.intent', '$mcp_intent'],
  ['mcp.missing_tool.description', '$mcp_intent'],
  ['gen_ai.tool.name', '$mcp_tool_name'],
  ['gen_ai.tool.description', '$mcp_tool_description'],
  ['mcp.tool.arguments.names', '$mcp_input_keys'],
  ['mcp.tools.listed', '$mcp_listed_tool_names'],
  ['gen_ai.prompt.name', '$mcp_resource_name'],
  ['mcp.resource.uri', '$mcp_resource_name'],
]);

/** JSON text on the event, sent as the object it holds. */
const JSON_PROPERTY_NAMES = new Map([
  ['gen_ai.tool.call.arguments', '$mcp_parameters'],
  ['gen_ai.tool.call.result', '$mcp_response'],
  ['mcp.input.requests', '$mcp_input_requests'],
  ['mcp.input.responses', '$mcp_input_responses'],
]);

/** Sent hashed, as the session, since these could identify someone. */
const RAW_SESSION_IDS: ReadonlySet<string> = new Set([
  'gen_ai.conversation.id',
  'mcp.session.id',
]);

/** What describes the call rather than its failure: left off `$exception`. */
const CALL_ONLY: ReadonlySet<string> = new Set([
  '$mcp_source',
  '$mcp_is_error',
  '$mcp_error_type',
  '$mcp_error_message',
  '$mcp_duration_ms',
  '$mcp_intent',
  '$mcp_intent_source',
  '$mcp_llm_model',
  '$mcp_llm_model_source',
  '$mcp_parameters',
  '$mcp_response',
]);

/** PostHog's name for the event, or undefined for one that is not its to count. */
function eventName(
  name: string,
  attributes: EventAttributes,
): string | undefined {
  if (name === 'mcp.tool_call') {
    if (attributes['mcp.missing_tool.description'] !== undefined)
      return '$mcp_missing_capability';
    if (attributes['mcp.input_required']) return '$mcp_input_required';
    // A task was accepted, not completed: PostHog asks for no tool call.
    if (attributes['mcp.task.augmented']) return undefined;
  }
  return EVENT_NAMES.get(name);
}

/**
 * The call's session as PostHog may hold it. It becomes the distinct id of an
 * anonymous call, so an id that could identify someone is hashed; so is a
 * transport's UUID, which would pass for a session replay.
 */
async function sessionId(attributes: EventAttributes): Promise<string> {
  const id =
    asString(attributes['session.id']) ??
    asString(attributes['gen_ai.conversation.id']);
  if (!id) return `ses_${crypto.randomUUID().replaceAll('-', '')}`;
  if (MCP_SESSION_ID.test(id)) return id;
  const source = attributes['mcp.session_handle.source'];
  const fromBrowser =
    id !== attributes['mcp.session.id'] &&
    source !== 'hook' &&
    source !== 'argument';
  if (fromBrowser && UUID.test(id)) return id;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(id),
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `ses_${hex.slice(0, 32)}`;
}

/** Where the session came from, in PostHog's words. */
function sessionFacts(attributes: EventAttributes): EventAttributes {
  const id = attributes['session.id'];
  const handle = attributes['gen_ai.conversation.id'];
  const source = attributes['mcp.session_handle.source'];
  const issued = source === 'minted' || source === 'supplied';
  let from = 'generated';
  if (id !== undefined && id === attributes['mcp.session.id'])
    from = 'transport';
  else if (handle !== undefined && (id ?? handle) === handle)
    from = issued ? 'conversation' : 'host';
  return {
    $mcp_session_source: from,
    ...(issued && { $mcp_conversation_id: handle }),
  };
}

/** The object in a JSON string, or the string when a length limit cut it. */
function parsed(text: string): EventAttributes[string] {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function properties(attributes: EventAttributes): EventAttributes {
  const mapped: EventAttributes = {
    // Its dashboards select events by this exact value, whoever sends them.
    $mcp_source: 'posthog_mcp_analytics',
    $mcp_interface: 'mcp',
    ...sessionFacts(attributes),
  };
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith('exception.') && key !== 'exception.message') continue;
    if (RAW_SESSION_IDS.has(key)) continue;
    const json = JSON_PROPERTY_NAMES.get(key);
    if (json) mapped[json] = parsed(String(value));
    else mapped[PROPERTY_NAMES.get(key) ?? key] = value;
  }
  if (mapped.$mcp_tool_name !== undefined)
    mapped.$mcp_resource_name = mapped.$mcp_tool_name;
  // An agent that asked for a missing tool may not have said why.
  if (mapped.$mcp_intent === '') delete mapped.$mcp_intent;
  if (mapped.$mcp_intent !== undefined)
    mapped.$mcp_intent_source = 'context_parameter';
  if (mapped.$mcp_llm_model !== undefined)
    mapped.$mcp_llm_model_source = 'self_reported';
  if (mapped.$mcp_input_requests !== undefined)
    mapped.$mcp_input_request_methods = Object.values(
      mapped.$mcp_input_requests ?? {},
    ).map((asked) => asString(Object(asked).method));
  if (mapped.$mcp_is_error) {
    const category = attributes['mcp.failure.category'];
    mapped.$mcp_error_type =
      category === 'auth'
        ? 'permission'
        : (category ?? attributes['exception.type']);
  }
  return mapped;
}

/** The failure as Error Tracking reads it, beside the event that counts it. */
function exceptionOf(
  attributes: EventAttributes,
  mapped: EventAttributes,
): EventAttributes {
  const stack = asString(attributes['exception.stacktrace']);
  const exception: EventAttributes = {
    type: attributes['exception.type'] ?? 'Error',
    value:
      attributes['exception.message'] ??
      `${mapped.$mcp_resource_name ?? 'MCP request'} returned an error`,
    mechanism: { type: 'generic', handled: true, synthetic: !stack },
  };
  if (stack)
    exception.stacktrace = {
      type: 'raw',
      // PostHog wants the failing call last.
      frames: parseStackBasic(stack)
        .toReversed()
        .map((frame) => ({ ...frame, platform: 'node:javascript' })),
    };
  return {
    ...Object.fromEntries(
      Object.entries(mapped).filter(([key]) => !CALL_ONLY.has(key)),
    ),
    $exception_list: [exception],
    $exception_level: 'error',
  };
}

/**
 * What to send PostHog for one event: its own MCP event for an MCP call, with
 * an `$exception` beside a failed one. Anything else is sent as it is.
 */
export async function asMcpAnalytics(
  payload: EventPayload,
): Promise<EventPayload[]> {
  const received = payload.attributes ?? {};
  if (!EVENT_NAMES.has(payload.name)) return [payload];

  const session = { 'session.id': await sessionId(received) };
  const sent = {
    ...payload,
    timestamp: asString(received['mcp.call.started_at']) ?? payload.timestamp,
  };
  const name = eventName(payload.name, received);
  if (!name) {
    const own = Object.entries(received).filter(
      ([key]) => !RAW_SESSION_IDS.has(key),
    );
    return [
      { ...sent, attributes: { ...Object.fromEntries(own), ...session } },
    ];
  }

  const mapped: EventAttributes = { ...properties(received), ...session };
  const events: EventPayload[] = [{ ...sent, name, attributes: mapped }];
  if (received['mcp.call.is_error'] && name !== '$mcp_unknown_tool')
    events.push({
      ...sent,
      name: '$exception',
      attributes: exceptionOf(received, mapped),
    });
  return events;
}
