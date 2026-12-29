/**
 * OpenTelemetry MCP Semantic Conventions
 *
 * Attribute names, method names, and metric names from the
 * OpenTelemetry MCP semantic conventions specification.
 *
 * Covers both MCP eras. 2026-07-28 is stateless — no `initialize` handshake
 * and no session — so the session-scoped keys are era-dependent: they are set
 * when a 2025-era request carries them and simply absent otherwise. The
 * `mcp.*.session.duration` metrics are gone, having nothing left to measure
 * on the current revision.
 *
 * @see https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/
 */

/** Attribute names from OTel MCP semantic conventions */
export const MCP_SEMCONV = {
  // Required
  METHOD_NAME: 'mcp.method.name',

  // Conditionally required
  ERROR_TYPE: 'error.type',
  TOOL_NAME: 'gen_ai.tool.name',
  PROMPT_NAME: 'gen_ai.prompt.name',
  RESOURCE_URI: 'mcp.resource.uri',
  REQUEST_ID: 'jsonrpc.request.id',
  RPC_STATUS_CODE: 'rpc.status_code',

  // Recommended
  OPERATION_NAME: 'gen_ai.operation.name',
  // Per-request as of MCP 2026-07-28: the client stamps its protocol revision
  // into every request's `_meta` envelope, so this is read off the request
  // rather than off a handshake that no longer happens.
  PROTOCOL_VERSION: 'mcp.protocol.version',
  // 2025-era only — 2026-07-28 removed the session (SEP-2567). Read off the
  // request, so it is simply absent on a stateless connection.
  SESSION_ID: 'mcp.session.id',
  NETWORK_TRANSPORT: 'network.transport',
  SERVER_ADDRESS: 'server.address',
  SERVER_PORT: 'server.port',
  CLIENT_ADDRESS: 'client.address',
  CLIENT_PORT: 'client.port',

  // Opt-in
  TOOL_CALL_ARGUMENTS: 'gen_ai.tool.call.arguments',
  TOOL_CALL_RESULT: 'gen_ai.tool.call.result',

  // === Security & safety (autotel extensions) ===
  // These keys are not (yet) in the upstream OTel MCP semconv. They make the
  // agentic-web threat model observable at the MCP protocol boundary, aligned
  // with Chrome/Google's WebMCP security guidance (June 2026).

  // Tool annotation hints — surface the "malicious manifest" vector and let an
  // agent reason about trust. Mirror the MCP `annotations` block + WebMCP hints.
  TOOL_READ_ONLY: 'mcp.tool.read_only', // readOnlyHint
  TOOL_DESTRUCTIVE: 'mcp.tool.destructive', // destructiveHint
  TOOL_IDEMPOTENT: 'mcp.tool.idempotent', // idempotentHint
  TOOL_OPEN_WORLD: 'mcp.tool.open_world', // openWorldHint
  TOOL_UNTRUSTED_CONTENT: 'mcp.tool.untrusted_content', // untrustedContentHint
  /**
   * On the first call after a `tools/list` in the same session: how long the
   * client took to pick a tool. A few hundred milliseconds is quicker than a
   * model reads a list, so the client knew what it wanted.
   */
  TOOL_SINCE_LIST_MS: 'mcp.tool.since_list_ms',

  // Multi-round-trip (MCP 2026-07-28): the call returned `input_required`
  // instead of a result — it paused for elicitation/sampling and will be
  // retried. Without this, a latency histogram mixes "did the work" with
  // "asked a question", and the retry looks like a duplicate call.
  // Deliberately NOT under `mcp.tool.*`: `prompts/get` and `resources/read`
  // can pause too, and a tool-namespaced key on those spans splits their
  // duration series under a label nothing else there uses.
  INPUT_REQUIRED: 'mcp.input_required',
  /** The client gave up before the answer: neither a success nor a failure. */
  REQUEST_CANCELLED: 'mcp.request.cancelled',

  // MCP Events (SEP-3415). autotel extensions of the `mcp.*` namespace: the
  // OTel MCP conventions predate the extension and say nothing about it.
  /** Event type name, e.g. `email.received`. Server-defined, low cardinality. */
  EVENT_NAME: 'mcp.event.name',
  /** `eventId` of one occurrence: spans only, never a metric label. */
  EVENT_ID: 'mcp.event.id',
  /** How the occurrence travelled: `poll`, `push` or `webhook`. */
  EVENT_DELIVERY: 'mcp.event.delivery',
  /** Occurrences an `events/poll` returned. Zero is the common, cheap case. */
  EVENT_COUNT: 'mcp.event.count',
  /** The server could not serve from the cursor: events were skipped. */
  EVENT_TRUNCATED: 'mcp.event.truncated',
  /** More events wait beyond this poll's batch. */
  EVENT_HAS_MORE: 'mcp.event.has_more',

  // Tasks (MCP 2026-07-28). autotel extensions of the `mcp.*` namespace.
  /** A task's id: spans only, never a metric label (one series per task). */
  TASK_ID: 'mcp.task.id',
  /** `working`, `input_required`, `completed`, `failed` or `cancelled`. */
  TASK_STATUS: 'mcp.task.status',
  /**
   * The call returned a task instead of a result: its duration is the time to
   * accept the work, not to do it. On the span and the duration metric, so a
   * latency panel can keep the two apart, as `mcp.input_required` does for a pause.
   */
  TASK_AUGMENTED: 'mcp.task.augmented',
  /** Tasks a `tasks/list` returned. */
  TASK_COUNT: 'mcp.task.count',

  /**
   * What the user answered each elicitation a paused call asked:
   * `accept`, `decline` or `cancel`, one per answer. On the retried request.
   */
  ELICITATION_ACTION: 'mcp.elicitation.action',

  // Skills over MCP (`io.modelcontextprotocol/skills`, SEP-2640).
  /** The skill's `name` from its frontmatter. Server-defined, low cardinality. */
  SKILL_NAME: 'mcp.skill.name',
  /** URI of the skill's `SKILL.md`. */
  SKILL_URI: 'mcp.skill.uri',
  /** Skills a `skills/list` returned. */
  SKILL_COUNT: 'mcp.skill.count',

  // Payload sizes (chars) — the "contaminated output" / token-exhaustion signal.
  PAYLOAD_ARGUMENTS_SIZE: 'mcp.arguments.size',
  PAYLOAD_RESULT_SIZE: 'mcp.result.size',
  TOOL_ARGUMENTS_SIZE: 'mcp.tool.arguments.size',
  TOOL_RESULT_SIZE: 'mcp.tool.result.size',

  // Character-budget enforcement (WebMCP recommended limits).
  SECURITY_BUDGET_EXCEEDED: 'mcp.security.budget.exceeded',
  SECURITY_BUDGET_LIMIT: 'mcp.security.budget.limit',
  SECURITY_BUDGET_OBSERVED: 'mcp.security.budget.observed',

  // Prompt-injection classification signal (pluggable classifier / critic).
  SECURITY_INJECTION_SUSPECTED: 'mcp.security.injection.suspected',
  SECURITY_INJECTION_VERDICT: 'mcp.security.injection.verdict', // clean|suspicious|malicious
  SECURITY_INJECTION_SCORE: 'mcp.security.injection.score', // 0..1
  SECURITY_INJECTION_CATEGORIES: 'mcp.security.injection.categories', // csv
  SECURITY_INJECTION_SOURCE: 'mcp.security.injection.source', // arguments|result|description

  // Manifest-time classifier / budget signals (tool/prompt/resource metadata).
  SECURITY_MANIFEST_SUSPECTED: 'mcp.security.manifest.suspected',
  SECURITY_MANIFEST_VERDICT: 'mcp.security.manifest.verdict',
  SECURITY_MANIFEST_SCORE: 'mcp.security.manifest.score',
  SECURITY_MANIFEST_CATEGORIES: 'mcp.security.manifest.categories',
  SECURITY_MANIFEST_BUDGET_VIOLATION_COUNT:
    'mcp.security.manifest.budget.violation_count',
  // Fingerprint of a tool's text surface. A classifier says whether a manifest
  // looks malicious now; this says whether it is the one you trusted before.
  SECURITY_MANIFEST_DIGEST: 'mcp.security.manifest.digest',

  // Spotlighting (untrusted-content demarcation) applied to a payload.
  SECURITY_SPOTLIGHT_METHOD: 'mcp.security.spotlight.method', // delimit|base64

  // === Failure grouping (autotel extensions) ===
  // `error.type` says a call failed; these say whether it is the SAME failure
  // as the last one. The fingerprint is derived from the failure text with
  // run-specific values stripped, so two occurrences of one bug agree on it
  // even across processes — which is what makes it usable as a correlation key
  // on a stateless deployment, where there is no session to group by.
  FAILURE_CATEGORY: 'mcp.failure.category', // low cardinality, safe on metrics
  FAILURE_FINGERPRINT: 'mcp.failure.fingerprint', // span-only: one per cause

  // === Task handles (opt-in; see task-handles.ts) ===
  // A stateless server's only link between one agent's calls is a handle the
  // agent echoes back. The ids use upstream GenAI / user names; how the
  // session was resolved and what the agent said it wanted are extensions.
  CONVERSATION_ID: 'gen_ai.conversation.id',
  AGENT_ID: 'gen_ai.agent.id',
  USER_ID: 'user.id',
  SESSION_HANDLE_SOURCE: 'mcp.session_handle.source', // minted|supplied|invalid|foreign|hook|argument
  TOOL_CALL_INTENT: 'mcp.tool.call.intent',
  // The model the agent says it runs as: reported, never verified.
  AGENT_MODEL: 'mcp.agent.model',
  // The MCP client software as it names itself (clientInfo): not a user, not a credential.
  CLIENT_NAME: 'mcp.client.name',
  CLIENT_VERSION: 'mcp.client.version',
  MISSING_TOOL_DESCRIPTION: 'mcp.missing_tool.description',

  // === Call events only (`trackCalls`; see analytics.ts) ===
  // Never on spans, which have their own duration, status and resource.
  SERVER_NAME: 'mcp.server.name',
  SERVER_VERSION: 'mcp.server.version',
  CALL_STARTED_AT: 'mcp.call.started_at',
  CALL_DURATION_MS: 'mcp.call.duration_ms',
  CALL_IS_ERROR: 'mcp.call.is_error',
  EVENT_SESSION_ID: 'session.id',
  USER_AGENT: 'user_agent.original',
  CLIENT_VENDOR: 'mcp.client.vendor',
  /** ISO 3166-1 alpha-2, as the hosting platform reports it. */
  COUNTRY: 'geo.country.iso_code',
  TOOL_DESCRIPTION: 'gen_ai.tool.description',
  TOOL_ARGUMENT_NAMES: 'mcp.tool.arguments.names',
  TOOLS_LISTED: 'mcp.tools.listed',
  INPUT_REQUESTS: 'mcp.input.requests',
  INPUT_RESPONSES: 'mcp.input.responses',
  EXCEPTION_TYPE: 'exception.type',
  EXCEPTION_MESSAGE: 'exception.message',
  EXCEPTION_STACKTRACE: 'exception.stacktrace',
} as const;

/**
 * Failure channels, ordered most specific first — {@link classifyFailure}
 * returns the first that matches, so a "connection timed out" reads as a
 * timeout rather than a network fault.
 *
 * Deliberately coarse. The category answers "who should look at this?" and is
 * low-cardinality enough for a metric label; the fingerprint answers "is this
 * the same bug?" and stays on the span.
 */
export const MCP_FAILURE_CATEGORY = {
  /** Rejected credentials, scopes, or permissions. */
  AUTH: 'auth',
  /** Deadline elapsed before the work finished. */
  TIMEOUT: 'timeout',
  /** Could not reach the peer at all. */
  NETWORK: 'network',
  /** Arguments did not satisfy the tool's schema. */
  VALIDATION: 'validation',
  /** Payload could not be parsed or encoded. */
  SERIALIZATION: 'serialization',
  /** An upstream the tool depends on failed. */
  DEPENDENCY: 'dependency',
  /** Anything left: a bug in the tool itself, until proven otherwise. */
  INTERNAL: 'internal',
} as const;

export type McpFailureCategory =
  (typeof MCP_FAILURE_CATEGORY)[keyof typeof MCP_FAILURE_CATEGORY];

/**
 * `_meta` key carrying the protocol revision of a single request (MCP
 * 2026-07-28 per-request envelope). Mirrors the SDK's
 * `PROTOCOL_VERSION_META_KEY` — declared here so this package keeps its
 * duck-typed, zero-runtime-dependency relationship with the MCP SDK.
 */
export const MCP_PROTOCOL_VERSION_META_KEY =
  'io.modelcontextprotocol/protocolVersion';

/** `_meta` envelope key carrying the client's name and version (2026-07-28). Mirrors the SDK's `CLIENT_INFO_META_KEY`. */
export const MCP_CLIENT_INFO_META_KEY = 'io.modelcontextprotocol/clientInfo';

/** `_meta` envelope key carrying the client's per-request capabilities (2026-07-28). */
export const MCP_CLIENT_CAPABILITIES_META_KEY =
  'io.modelcontextprotocol/clientCapabilities';

/** The Tasks extension's identifier (SEP-2663). */
export const MCP_TASKS_EXTENSION = 'io.modelcontextprotocol/tasks';

/** The Skills extension's identifier (SEP-2640). */
export const MCP_SKILLS_EXTENSION = 'io.modelcontextprotocol/skills';

/** `_meta` key naming the task a message belongs to (`{ taskId }`). */
export const MCP_RELATED_TASK_META_KEY = 'io.modelcontextprotocol/related-task';

/** Product-analytics event names, one per request (`trackCalls`). */
export const MCP_CALL_EVENT = {
  tool: 'mcp.tool_call',
  resource: 'mcp.resource_read',
  prompt: 'mcp.prompt_get',
  initialize: 'mcp.initialize',
  toolsList: 'mcp.tools_list',
  resourcesList: 'mcp.resources_list',
  promptsList: 'mcp.prompts_list',
  unknownTool: 'mcp.unknown_tool',
} as const;

/** Security event names (emitted via ctx.track). */
export const MCP_SECURITY_EVENT = {
  INJECTION_SUSPECTED: 'mcp.security.injection_suspected',
  BUDGET_EXCEEDED: 'mcp.security.budget_exceeded',
  MANIFEST_SUSPECTED: 'mcp.security.manifest_suspected',
  MANIFEST_BUDGET_EXCEEDED: 'mcp.security.manifest_budget_exceeded',
} as const;

/**
 * WebMCP recommended character budgets (chars). Exceeding these risks tripping
 * agent guardrails or wasting context window. Source: Chrome WebMCP "secure
 * tools" guidance, June 2026.
 */
export const MCP_CHAR_BUDGETS = {
  TOOL_NAME: 30,
  PARAM_NAME: 30,
  TOOL_DESCRIPTION: 500,
  PARAM_DESCRIPTION: 150,
  TOOL_OUTPUT: 1500,
} as const;

/** Well-known MCP method names */
export const MCP_METHODS = {
  TOOLS_CALL: 'tools/call',
  TOOLS_LIST: 'tools/list',
  RESOURCES_READ: 'resources/read',
  RESOURCES_LIST: 'resources/list',
  PROMPTS_GET: 'prompts/get',
  PROMPTS_LIST: 'prompts/list',
  PING: 'ping',
  /** Replaces the `initialize` handshake removed in 2026-07-28 (SEP-2575). */
  SERVER_DISCOVER: 'server/discover',
  EVENTS_LIST: 'events/list',
  EVENTS_POLL: 'events/poll',
  EVENTS_STREAM: 'events/stream',
  EVENTS_SUBSCRIBE: 'events/subscribe',
  EVENTS_UNSUBSCRIBE: 'events/unsubscribe',
  TASKS_GET: 'tasks/get',
  TASKS_RESULT: 'tasks/result',
  TASKS_CANCEL: 'tasks/cancel',
  TASKS_LIST: 'tasks/list',
  /** Tasks extension (2026-07-28): answers a task's `inputRequests`. */
  TASKS_UPDATE: 'tasks/update',
  SKILLS_LIST: 'skills/list',
  SKILLS_GET: 'skills/get',
  /** Skills extension, optional (`directoryRead: true`). */
  RESOURCES_DIRECTORY_READ: 'resources/directory/read',
} as const;

/** Events extension notifications (SEP-3415), server to client. */
export const MCP_EVENT_NOTIFICATIONS = {
  EVENT: 'notifications/events/event',
  ACTIVE: 'notifications/events/active',
  ERROR: 'notifications/events/error',
  TERMINATED: 'notifications/events/terminated',
  HEARTBEAT: 'notifications/events/heartbeat',
} as const;

/** How an occurrence reached the client (`mcp.event.delivery`). */
export type McpEventDelivery = 'poll' | 'push' | 'webhook';

/** Metric names from OTel MCP semantic conventions */
export const MCP_METRICS = {
  CLIENT_OPERATION_DURATION: 'mcp.client.operation.duration',
  SERVER_OPERATION_DURATION: 'mcp.server.operation.duration',
  /** Security signals counter (autotel extension). */
  SECURITY_EVENTS: 'mcp.security.events',
  /** Occurrences a server handed out, by event name and delivery (autotel extension). */
  SERVER_EVENT_DELIVERED: 'mcp.server.event.delivered',
  /** Occurrences a client received, by event name and delivery (autotel extension). */
  CLIENT_EVENT_RECEIVED: 'mcp.client.event.received',
  /** Seconds from an occurrence's `timestamp` to its receipt (autotel extension). */
  CLIENT_EVENT_LAG: 'mcp.client.event.lag',
  /** Receipts that reported `truncated: true`: events were skipped (autotel extension). */
  CLIENT_EVENT_GAPS: 'mcp.client.event.gaps',
  /** Subscriptions the server ended (`notifications/events/terminated`) (autotel extension). */
  CLIENT_EVENT_TERMINATED: 'mcp.client.event.subscription.terminated',
} as const;

/** Histogram bucket boundaries from spec (seconds) */
export const MCP_DURATION_BUCKETS = [
  0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300,
];
