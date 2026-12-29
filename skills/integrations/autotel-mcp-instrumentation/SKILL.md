---
name: autotel-mcp-instrumentation
description: >
  Use this skill when instrumenting an MCP (Model Context Protocol) server or client with OpenTelemetry — instrumentMcpServer/instrumentMcpClient, W3C trace context via _meta across tools/resources/prompts, product analytics per request (trackCalls, PostHog MCP Analytics), and MCP security signals (payload-size and char-budget limits, prompt-injection classifier, spotlighting).
---

# autotel-mcp-instrumentation

Instrument MCP servers and clients with OpenTelemetry. One call wraps tools, resources, and prompts; W3C Trace Context is propagated via the `_meta` field (traceparent, tracestate). Works with Node (autotel) or Edge (autotel-edge).

Supports **both protocol eras** from the same call: MCP `2026-07-28` (v2 SDK,
`@modelcontextprotocol/server` + `@modelcontextprotocol/client`) and the 2025-era
v1 `@modelcontextprotocol/sdk`. All three are optional peers; nothing is imported
at runtime, and the era is detected per request.

## Setup

**Server, MCP 2026-07-28.** The protocol is stateless: no `initialize`
handshake, no session, so the SDK builds a server **per request** from a
factory. Instrument inside the factory:

```typescript
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';

function createServer() {
  const server = new McpServer(
    { name: 'my-server', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );
  // Instrument BEFORE registering, so the proxy wraps the real handlers.
  return instrumentMcpServer(server, { networkTransport: 'tcp' });
}

export default createMcpHandler(createServer);
```

**Server, 2025-era.** Hold one `Server` and instrument it once — same call:

```typescript
import { Server } from '@modelcontextprotocol/sdk/server/index.js';

const server = instrumentMcpServer(new Server(...));
```

**Client:** Use `instrumentMcpClient` from `autotel-mcp-instrumentation/client`
to wrap the client so tool/resource/prompt calls create spans and propagate
context. `callTool` takes an object: `callTool({ name, arguments })`.

**Clients that hide the SDK `Client`** (`@ai-sdk/mcp`, `@tanstack/ai-mcp`):
wrap the transport with `instrumentMcpTransport(transport)` from
`autotel-mcp-instrumentation/client`. It adds the active `traceparent` to
`params._meta` on every request, so server spans join the caller's trace. It
creates no spans, and `_meta` keys the caller set take precedence.

**Frameworks with a request hook.** `traceMcpHandler(handler, { type, name, config })`
traces one handler with the same spans and metrics, for frameworks that expose
middleware in place of the SDK's `register*` methods. `autotel-skybridge` uses it.
For an mcp-use server, use `autotel-mcp-use`.

**Rejected calls.** `traceWholeRequest: true` starts each `McpServer` span before
the SDK validates the request. The span covers argument and output checks, and a
call the SDK rejects has a span. A low-level `Server` works this way already.

**Cancelled calls** have `mcp.request.cancelled` on the span, the duration metric
and the `trackCalls` event, with status UNSET.

## Entry points

- `autotel-mcp-instrumentation`: all exports
- `autotel-mcp-instrumentation/server`: server instrumentation only
- `autotel-mcp-instrumentation/client`: client instrumentation only
- `autotel-mcp-instrumentation/context`: extract/inject context from `_meta`
- `autotel-mcp-instrumentation/security`: classifier, spotlighting, budget helpers

## Core patterns

Context is carried in the JSON payload `_meta` field (traceparent, tracestate,
baggage), not in HTTP headers, so it works with any MCP transport (stdio,
Streamable HTTP, custom). Init autotel or autotel-edge before instrumenting the
server or client. Under the `workerd`, `worker` or `browser` condition the
package traces through `autotel-edge`; otherwise through `autotel`.

When the server already runs inside a traced request in the caller's trace (a
Lambda invocation or HTTP server span), tool, resource and prompt spans parent
on that host span, so the trace reads caller → host → tool. The `_meta` baggage
still applies. With no host span, or a host in another trace, `_meta` is the
parent. For Lambda, pair with `autotel-aws`'s `extractTraceContext: (event) =>
carrier` so the invocation span joins the caller's trace from the body.

The `_meta` keys are the bare `traceparent` / `tracestate` / `baggage` names,
NOT the reserved `io.modelcontextprotocol/*` envelope namespace — that is what
lets them survive the v2 SDK's envelope lift.

## MCP Events

`instrumentMcpServer` and `instrumentMcpClient` trace MCP Events (SEP-3415)
with no Events API in the SDK. Register `events/list`, `events/poll`,
`events/subscribe` and `events/unsubscribe` with `setRequestHandler` on a
low-level `Server` or on an `McpServer`'s `.server`, and each call gets a
`{method} {event name}` span. A poll records `mcp.event.count`,
`mcp.event.truncated` and `mcp.event.has_more`. Each pushed occurrence gets a
`send {event name}` producer span that writes its trace context into the
occurrence's `_meta`.

On the client, a `notifications/events/event` handler runs inside a
`process {event name}` consumer span. For polled or webhook occurrences, wrap
your reaction in `processEvent(event, react, { delivery })`. `process` spans
link to the trace in the occurrence's `_meta` and start their own trace.

## Protocol eras

`2026-07-28` dropped the `initialize` handshake (SEP-2575) and the
`Mcp-Session-Id` header (SEP-2567), so every request is self-describing and any
request can land on any instance. Propagation got _easier_: `_meta` is now the
mandatory per-request envelope, so there is always somewhere for a traceparent
to ride and no session for a trace to be orphaned from.

| Signal                 | 2026-07-28                                      | 2025-era                          |
| ---------------------- | ----------------------------------------------- | --------------------------------- |
| `mcp.protocol.version` | per request, from the `_meta` envelope          | not set (fixed at `initialize`)   |
| `mcp.session.id`       | not set — no sessions                           | from the request or the transport |
| `server/discover`      | traced as a discovery op                        | n/a — `initialize` instead        |
| `mcp.input_required`   | set when a handler returns `inputRequired(...)` | n/a — elicitation is push-style   |

A handler that returns `inputRequired(...)` paused rather than completed: the
span gets `mcp.input_required=true` and status UNSET, so a pause counts as
neither work nor a success, and the client's retry is not a duplicate. The
retried call records the user's answers as `mcp.elicitation.action`
(`accept`, `decline`, `cancel`).

### Tasks and Skills over MCP

Both are traced with no setup, server and client.

- A tool call that runs as a task (`resultType: "task"`, or 2025-11-25's
  `{ task }`) gets `mcp.task.augmented`, `mcp.task.id` and `mcp.task.status`,
  status UNSET, and `mcp.task.augmented` on its duration metric. Filter it out
  of latency panels the way you filter `mcp.input_required`.
- `tasks/get`, `tasks/update` and `tasks/cancel` carry the task id and status.
  A `tasks/get` reporting a failed task, or a tool error in its result, is an
  error span. 2025-11-25's `tasks/result` and `tasks/list` are traced too.
- `skills/get` is named after the skill served (`skills/get refunds`) and
  labels its metric with `mcp.skill.name`; `skills/list` records
  `mcp.skill.count`. Skill files are ordinary `resources/read skill://…` spans.
- Task ids are span attributes only. Never put one on a metric.

## Correlating calls on a stateless server

MCP 2026-07-28 has no session. Turn on task handles and each tool gets a `session_id` parameter the agent echoes back, recorded as `gen_ai.conversation.id`. All four options are off by default because agents see the parameters:

```typescript
instrumentMcpServer(server, {
  sessionHandles: { agentId: true }, // session_id + agent_id → gen_ai.agent.id
  captureIntent: true, // context → mcp.tool.call.intent
  reportMissingTools: true, // get_more_tools → mcp.missing_tool.description
  identify: (request, ctx) => userIdFrom(ctx), // → user.id, never awaited
});
```

The wrapper reads and removes the parameters before the SDK validates the request, so handlers never see them and strict schemas still pass. A tool that declares its own `session_id` or `context` keeps it. Already have a session id? `sessionHandles: { resolveSessionId }` uses yours and changes no schema.

The session comes from the first source that has one, recorded in `mcp.session_handle.source`:

1. Your application: `resolveSessionId` (`hook`), baggage `session.id` on the server's request context (`context`), or `sessionHandles: { argument }` naming a field your tools declare (`argument`).
2. The agent's handle: `session_id`, issued on `start` (`minted`), echoed back (`supplied`), or refused when the server did not issue it (`invalid`).
3. The transport's own session (`transport`).

`sessionHandles: { inject: true }` keeps the agent's handle as a fallback beside your resolver. `captureModel: true` adds `agent_model` (`mcp.agent.model`). `captureIntent` and `captureModel` take `{ argument }` to read a field the tool already declares.

**Low-level `Server`.** `instrumentMcpServer` accepts a `Server` with no `registerTool` and traces its `tools/call`, `prompts/get` and `resources/read` handlers. When tool schemas depend on the caller, pass `resolveOriginalTool: (name, request, ctx) => tool` so the wrapper strips only what it added to that caller's schema.

**Client identity.** Spans record `mcp.client.name` / `mcp.client.version`. On stateless 2025-era Streamable HTTP, the `initialize` answer carries an opaque `Mcp-Session-Id` holding the name and version, so later requests to fresh servers still name the client. `statelessClientIdentity: false` turns it off.

## Product analytics

`trackCalls` sends one event per request when it finishes, whatever the trace sampling rate. It is off by default.

```typescript
import { init } from 'autotel';
import { PostHogSubscriber } from 'autotel-posthog/subscriber';

init({
  service: 'orders-mcp',
  subscribers: [new PostHogSubscriber({ apiKey: process.env.POSTHOG_KEY! })],
});

instrumentMcpServer(server, {
  trackCalls: true,
  sessionHandles: true,
  captureIntent: true,
  captureModel: true,
  reportMissingTools: true,
});
```

- Events: `mcp.tool_call`, `mcp.unknown_tool`, `mcp.resource_read`, `mcp.prompt_get`, `mcp.tools_list`, `mcp.resources_list`, `mcp.prompts_list`, `mcp.initialize` (exported as `MCP_CALL_EVENT`).
- They go to the `subscribers` given to `init()` and out as OpenTelemetry log events over OTLP. `trackCalls: { otel: false }` keeps them to subscribers. On edge, register a `LoggerProvider` for the OpenTelemetry copy.
- `trackCalls: { content: true }` adds arguments, results and failure text, after `redactPayload` and `redact`, with values under credential-like names removed.
- `traceMcpHandler` and `skybridgeTracing` take the same option for the calls they trace.
- In a serverless function pass `serverless: true` to `PostHogSubscriber`. In a process that exits, call `shutdown()` from `autotel`.

## Captured content

```typescript
instrumentMcpServer(server, {
  captureToolArgs: true,
  captureToolResults: true,
  redactPayload: (value, { kind, name }) => scrub(value), // arguments and results
  redact: (text, { kind }) => text.replace(EMAIL, '[email]'), // intent and failure text
  captureErrorMessages: true, // failure text, off by default
});
```

`redactPayload` and `redact` apply on server and client. A redactor that throws records nothing for that value. Failed spans keep `error.type`, `error.code` and the failure category; the message appears only with `captureErrorMessages`. Callers and the SDK always receive the original error.

`error.type` is `_OTHER` for an `isError` result and the JSON-RPC error code when a request fails with one, and `rpc.status_code` carries that code. A server span answering `-32700`, `-32600`, `-32601`, `-32602` or `-32002` keeps the code with status UNSET and no `error.type`: the caller sent a request the server could not serve.

## Security observability

The MCP boundary is where untrusted data enters an agent. This package makes the
agentic-web threat model (Chrome/Google WebMCP guidance) observable at that edge.
It **observes and signals**. It does NOT enforce. Deterministic kill-switches
(cost/token/tool-call ceilings, loop detection) live in `autotel-genai/guard`;
identity/scope/policy in `autotel-genai/agent`. Recommend those for enforcement,
this for detection.

On by default (no config): annotation hints → `mcp.tool.*` attrs
(`read_only`, `destructive`, `idempotent`, `open_world`, `untrusted_content`);
payload sizes → `mcp.tool.{arguments,result}.size`; time from `tools/list` to the first call → `mcp.tool.since_list_ms`.

Opt-in:

```typescript
import {
  instrumentMcpServer,
  heuristicInjectionClassifier,
  MCP_CHAR_BUDGETS,
} from 'autotel-mcp-instrumentation';

instrumentMcpServer(server, {
  securityClassifier: heuristicInjectionClassifier(), // or Model Armor / LLM critic
  outputCharBudget: MCP_CHAR_BUDGETS.TOOL_OUTPUT, // emits mcp.security.budget_exceeded
});
```

Classifier scans tool args (server + client) and results (the contaminated-output
vector), recording `mcp.security.injection.*` + emitting
`mcp.security.injection_suspected`. Failures never break the traced call.
Standalone helpers: `spotlight(text, { method })` to demarcate untrusted content,
`validateToolBudget(tool)` to check descriptions against WebMCP char limits.

## Common mistakes

### HIGH Instrument MCP after the server has already registered tools

Call `instrumentMcpServer(server)` before registering tools/resources/prompts so the proxy wraps the real implementations.

Source: packages/autotel-mcp-instrumentation/CLAUDE.md

### HIGH Look for `_meta` in a handler's first argument

Neither SDK puts it there. Both validate `arguments` and hand the request
metadata over on the **context** argument: v2 `ctx.mcpReq._meta`, v1
`extra._meta`. Reading `_meta` off the arguments finds nothing and silently
orphans every server span — the trace still looks fine locally, it just never
joins the client's. `instrumentMcpServer` handles this; only hand-rolled
instrumentation gets it wrong.

Source: packages/autotel-mcp-instrumentation/src/request-facts.ts

### HIGH Assume the handler's first argument is the tool arguments

A tool registered **without** an input schema is invoked as `(ctx)` on both
SDKs, so `args[0]` is the context. Serialising it into a span attribute leaks
`http.authInfo.token`. Establish where the context is first, then treat
`args[0]` as a payload only if it is not that.

Source: packages/autotel-mcp-instrumentation/src/request-facts.ts

### MEDIUM Expect failure text on spans by default

Spans record a failure's type and category, not its message. Set `captureErrorMessages: true`, with `redact` for anything sensitive.

Source: packages/autotel-mcp-instrumentation/src/content.ts

### MEDIUM Expect trace context in HTTP headers for MCP

MCP uses `_meta` in the JSON body for context. Use the package's context helpers to extract/inject; do not rely on headers for MCP-over-HTTP.

Source: packages/autotel-mcp-instrumentation/CLAUDE.md

### MEDIUM Detect `input_required` by sniffing for `inputRequests`/`requestState`

Results are passthrough-typed, so a handler may legitimately return a field by
either name. The discriminator is `resultType === 'input_required'`.

Source: packages/autotel-mcp-instrumentation/src/server.ts

### MEDIUM Treat the built-in heuristic classifier as ground truth

`heuristicInjectionClassifier()` is a cheap tripwire. False positives and missed novel attacks are expected. Use it as a signal feeding a real classifier (Model Armor) or an LLM critic; never gate destructive actions on it alone.

Source: packages/autotel-mcp-instrumentation/security.ts

### MEDIUM Reimplement enforcement here instead of in genai

Bridged security events have `security.outcome: detected`; filter alerts on that value. To notice a tool whose definition changed, compare `mcp.security.manifest.digest` per tool: it covers the name, texts, schemas, annotations and metadata.

This package detects/signals at the MCP boundary. For enforcement use `autotel-genai/guard` (cost/token/tool-call ceilings, loop detection) and `autotel-genai/agent` (identity/scope/policy). Do not add kill-switches or scope checks to the MCP layer.

Source: packages/autotel-mcp-instrumentation/CLAUDE.md

## Version

Targets autotel-mcp-instrumentation. On Node it requires autotel 9.11.0+; on edge runtimes it brings its own autotel-edge. Either way it needs an
MCP SDK: `@modelcontextprotocol/server` / `@modelcontextprotocol/client` ^2
(protocol `2026-07-28`) and/or `@modelcontextprotocol/sdk` ^1.30 (2025-era).
All are optional peers. See packages/autotel-mcp-instrumentation/CLAUDE.md for
full patterns.
