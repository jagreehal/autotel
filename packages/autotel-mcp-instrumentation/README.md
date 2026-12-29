# autotel-mcp-instrumentation

OpenTelemetry instrumentation for [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) with automatic distributed tracing.

Automatically instrument MCP servers and clients with OpenTelemetry tracing. Uses W3C Trace Context propagation via the `_meta` field to enable distributed tracing across MCP boundaries.

## Features

- **Automatic instrumentation** - One function call to instrument all tools, resources, and prompts
- **Distributed tracing** - W3C Trace Context propagation via `_meta` field
- **Transport-agnostic** - Works with stdio, HTTP, SSE, or any MCP transport
- **Node.js runtime** - Full support for Node.js applications with `autotel`
- **Tree-shakeable** - Import only what you need (~7KB total, 2-5KB per module)
- **Zero MCP modifications** - Uses Proxy pattern, no changes to MCP SDK required
- **Security observability** - Annotation hints, payload-size & character-budget signals, a pluggable prompt-injection classifier, and spotlighting helpers: the protocol-boundary half of the agentic-web defense-in-depth model ([see below](#security-observability))

## Installation

```bash
npm install autotel-mcp-instrumentation @modelcontextprotocol/server @modelcontextprotocol/client autotel
```

**Both MCP eras are supported from one call.** The v2 SDK
(`@modelcontextprotocol/server` / `@modelcontextprotocol/client`, protocol
`2026-07-28`) and the v1 `@modelcontextprotocol/sdk` (2025-era, still what most
shipped MCP clients use) are all optional peers — install whichever you build
against. Nothing is imported at runtime: the wrappers are duck-typed Proxies,
so era differences are read off each request rather than compiled in.

## Quick Start

### Server-Side Instrumentation

On `2026-07-28` there is no handshake and no session, so a server instance holds
nothing between requests: the SDK builds one per request from a factory.
Instrument inside that factory. (On the v1 SDK you hold a single `Server` and
instrument it once — same call, same attributes.)

```typescript
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';
import { init } from 'autotel';
import { z } from 'zod';

// Telemetry first: OpenTelemetry must be initialised before anything traced
// is constructed.
init({
  service: 'mcp-weather-server',
  endpoint: 'http://localhost:4318',
});

function createServer() {
  const server = new McpServer(
    { name: 'weather', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // Automatic tracing for all tools/resources/prompts registered below.
  const traced = instrumentMcpServer(server, {
    networkTransport: 'tcp',
    captureToolArgs: true, // opt-in: arguments on the span
    captureToolResults: false, // off by default: results may carry PII
  });

  traced.registerTool(
    'get_weather',
    {
      title: 'Get weather',
      description: 'Get current weather for a location',
      inputSchema: z.object({ location: z.string() }),
      annotations: { readOnlyHint: true },
    },
    async ({ location }) => {
      // Traced, and parented to the caller's span via ctx.mcpReq._meta.
      const weather = await fetchWeather(location);
      return {
        content: [
          {
            type: 'text',
            text: `Temperature in ${location}: ${weather.temp}F`,
          },
        ],
      };
    },
  );

  return traced;
}

export default createMcpHandler(createServer);
```

### Client-Side Instrumentation

```typescript
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { instrumentMcpClient } from 'autotel-mcp-instrumentation/client';
import { init } from 'autotel';

init({
  service: 'mcp-weather-client',
  endpoint: 'http://localhost:4318',
});

const client = new Client({ name: 'weather-client', version: '1.0.0' });

// Instrument the client (automatic trace context injection)
const traced = instrumentMcpClient(client, {
  networkTransport: 'tcp',
  captureToolArgs: true,
});

await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL)));

// Tool calls create a span and inject _meta with traceparent/tracestate/baggage
const result = await traced.callTool({
  name: 'get_weather',
  arguments: { location: 'New York' },
});
```

### Behind an HTTP gateway or proxy

`instrumentMcpClient` carries trace context in `_meta`, which only the MCP
server reads. A gateway in between (agentgateway, an API gateway, a service
mesh) traces off the HTTP `traceparent` header, so without it the gateway
starts a new trace and the hop is lost. Hand the transport a `fetch` that adds
the header:

```typescript
import { injectTraceContext } from 'autotel/http';

const tracedFetch: typeof fetch = (url, init = {}) => {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(injectTraceContext())) headers.set(k, v);
  return fetch(url, { ...init, headers });
};

await client.connect(
  new StreamableHTTPClientTransport(new URL(MCP_URL), { fetch: tracedFetch }),
);
```

With both in place, one trace runs client → gateway → upstream server.

## Protocol eras

MCP `2026-07-28` dropped the `initialize`/`initialized` handshake (SEP-2575) and
the `Mcp-Session-Id` header (SEP-2567). Every request is self-describing, so any
request can land on any instance behind a plain round-robin balancer. Instrument
the same way for either era — the differences below are handled for you.

**Propagation got easier, not harder.** `traceparent` always rode in `_meta`,
never in the session or the transport. `2026-07-28` makes `_meta` the mandatory
per-request envelope, so there is now always somewhere for it to ride, and no
session for a trace to be orphaned from.

**Where `_meta` lives.** Neither era puts it in the handler's first argument:
both SDKs validate `arguments` and hand the request metadata over on the context
argument. v2 nests it at `ctx.mcpReq._meta`; v1 has it at `extra._meta`. This
package finds the context by shape, so it also works for resource handlers,
which are `(uri, ctx)` or `(uri, variables, ctx)`.

| Signal                 | 2026-07-28                                                                   | 2025-era                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `mcp.protocol.version` | per-request, from the `io.modelcontextprotocol/protocolVersion` envelope key | not set (fixed at `initialize`)                                                               |
| `mcp.session.id`       | not set — there are no sessions                                              | from `extra.sessionId` (server) or the transport (client), falling back to `config.sessionId` |
| `server/discover`      | traced as a discovery operation                                              | n/a — `initialize` instead                                                                    |
| `mcp.input_required`   | set when a handler returns `inputRequired(...)`                              | n/a — elicitation is push-style                                                               |

Both come off the request rather than from config, so one instrumented server
answers many callers correctly, and neither can go stale across a reconnect.

**Multi-round-trip pauses are visible.** A `2026-07-28` handler that returns
`inputRequired(...)` instead of a result gets `mcp.input_required=true` on the
span and on the duration metric, and its span status is left UNSET rather than
OK. So "asked the user a question" neither lands in the same latency bucket as
"did the work" nor counts as a success, and the client's retry does not read as
a duplicate call. The key is deliberately not under `mcp.tool.*`: `prompts/get`
and `resources/read` can pause too.

The `mcp.*.session.duration` metrics are gone: they have nothing left to measure
on the current revision.

## API Reference

### Server Instrumentation

#### `instrumentMcpServer(server, config?)`

Wraps an MCP server to automatically trace all registered tools, resources, and
prompts. Call it on each instance your factory builds.

It also takes a low-level `Server` (both SDKs): its `tools/call`,
`prompts/get` and `resources/read` request handlers get the same spans, set
before or after instrumenting. The tool or prompt name then comes from the
request, as with `traceMcpHandler`.

**Parameters:**

- `server` - `McpServer` or low-level `Server` instance
- `config` - Optional instrumentation configuration

**Returns:** Instrumented server (Proxy)

**Configuration Options:**

```typescript
interface McpInstrumentationConfig {
  captureToolArgs?: boolean; // Arguments as gen_ai.tool.call.arguments (default: false)
  captureToolResults?: boolean; // Results - may contain PII (default: false)
  captureErrors?: boolean; // Failures: status, error.type, exception event (default: true)
  captureErrorMessages?: boolean; // The failure's text on the span (default: false)
  redactPayload?: (value, { kind, type, name }) => unknown; // Captured arguments and results
  redact?: (text, { kind, name }) => string | undefined; // Intent and failure text
  statelessClientIdentity?: boolean; // Client name across stateless HTTP requests (default: true)
  resolveOriginalTool?: (name, request, ctx) => tool; // Caller-dependent low-level schemas
  trackCalls?: boolean | { content?: boolean; otel?: boolean }; // One product-analytics event per request (default: false)
  enableMetrics?: boolean; // Operation-duration histograms (default: true)
  captureDiscoveryOperations?: boolean; // tools/list, server/discover, ... (default: true)
  traceWholeRequest?: boolean; // span covers the SDK's validation, and rejected calls (default: false)
  // Read per request in preference to this, so it stays correct on a server
  // handling many callers. Set it only for legacy stdio, whose transport has
  // no session at all. Modern requests ignore it because they are sessionless.
  sessionId?: string;
  networkTransport?: 'pipe' | 'tcp' | string; // network.transport
  customAttributes?: (context) => Attributes; // Custom span attributes
  // ...plus the security options documented below
}
```

Set `traceWholeRequest: true` to start each `McpServer` span before the SDK validates the request. The span covers argument and output checks, and calls the SDK rejects get a span too.

**Span Attributes Set** (per the
[OTel MCP semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/)):

- `mcp.method.name` - `tools/call`, `resources/read`, `prompts/get`
- `gen_ai.tool.name` / `gen_ai.prompt.name` / `mcp.resource.uri` - the entity
- `gen_ai.operation.name` - `execute_tool` on tool spans
- `mcp.protocol.version` - the revision this request declared (2026-07-28)
- `mcp.session.id` - the connection's session (2025-era only)
- `gen_ai.conversation.id` - the session the call belongs to, chosen in order
  (see [Correlating calls](#correlating-calls-on-a-stateless-server)), with
  `mcp.session_handle.source` saying where it came from
- `mcp.client.name` / `mcp.client.version` - the client software as it names
  itself: per request on 2026-07-28 (the `clientInfo` envelope), from
  `initialize` on a 2025-era connection. Not a user and not a credential
- `error.type` - `_OTHER` when the result carries `isError`, the JSON-RPC
  error code (`-32603`) when a request fails with one, on the client the HTTP
  status when an HTTP response ends the call without one, otherwise the error's
  class name
- `rpc.status_code` - the JSON-RPC error code of a failed request. A server
  answering `-32700`, `-32600`, `-32601`, `-32602` or `-32002` served a
  request the caller sent malformed, so its span keeps the code with status UNSET
  and no `error.type`, and its duration metric carries no `error.type`
- `mcp.input_required` - the call paused for input instead of completing (span
  status is left UNSET, since a pause is neither success nor failure)
- `mcp.request.cancelled` - the client cancelled the request (status UNSET)
- `gen_ai.tool.call.arguments` / `gen_ai.tool.call.result` - opt-in only

#### `traceMcpHandler(handler, options)`

Traces one handler with the spans, attributes and metrics `instrumentMcpServer`
produces. Use it in a framework that exposes a request hook in place of the
SDK's `register*` methods. [`autotel-skybridge`](../autotel-skybridge) builds
its middleware on it.

```typescript
import { traceMcpHandler } from 'autotel-mcp-instrumentation';

const traced = traceMcpHandler(() => next(), {
  type: 'tool', // 'tool' | 'resource' | 'prompt'
  name: 'search',
  config: { captureToolArgs: true },
});

await traced(args, ctx); // ctx: the request context, so `_meta` parents the span
```

The wrapper returns a Promise, whether `handler` is sync or async. A resource
URI goes on the span and stays off the duration metric, since a request hook
cannot tell a template expansion from a fixed URI.

### Client Instrumentation

#### `instrumentMcpClient(client, config?)`

Wraps an MCP client to create spans and inject trace context into every request.

**Parameters:**

- `client` - `Client` instance
- `config` - Optional instrumentation configuration

**Returns:** Instrumented client (Proxy)

**Traced methods:** `callTool`, `readResource`, `getPrompt`, and (when
`captureDiscoveryOperations` is on) `listTools`, `listResources`, `listPrompts`,
`ping`, `discover`.

Client spans carry the same attributes as server spans, with `SpanKind.CLIENT`.

**Hosted servers.** When the server runs inside a request that is already traced in the caller's trace (a Lambda invocation, an HTTP server span), tool, resource and prompt spans parent on that host span: caller → host → tool. Baggage from `_meta` still applies. With no host span, or a host in another trace, the `_meta` context is the parent.

#### `instrumentMcpTransport(transport)`

Adds the active trace context to `params._meta` on every request a transport sends, so the server's spans join the caller's trace. Use it when the MCP client keeps its SDK `Client` private and `instrumentMcpClient` can't reach it: `@ai-sdk/mcp`, `@tanstack/ai-mcp` and similar.

```typescript
import { createMCPClient } from '@ai-sdk/mcp';
import { Experimental_StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio';
import { instrumentMcpTransport } from 'autotel-mcp-instrumentation/client';

const mcp = await createMCPClient({
  transport: instrumentMcpTransport(
    new Experimental_StdioMCPTransport({
      command: 'node',
      args: ['server.js'],
    }),
  ),
});
```

It creates no spans. Whatever span is active when the tool runs becomes the parent of the server span: with `autotel-genai` that is the agent's `execute_tool` span, giving `execute_tool → tools/call → (server work)` across the process boundary. `_meta` keys the caller already set take precedence, so it composes with `instrumentMcpClient`. Responses and notifications pass through unchanged. It patches `send` in place and returns the same transport.

### Context Utilities

#### `extractOtelContextFromMeta(meta?)`

Extract OpenTelemetry context from MCP `_meta`.

```typescript
import { extractOtelContextFromMeta } from 'autotel-mcp-instrumentation/context';
import { context } from '@opentelemetry/api';

const handler = async (args, ctx) => {
  const parentContext = extractOtelContextFromMeta(ctx.mcpReq._meta);
  return context.with(parentContext, async () => {
    // Your traced code with parent context
  });
};
```

#### `injectOtelContextToMeta(ctx?)`

Inject OpenTelemetry context into MCP `_meta`.

```typescript
import { injectOtelContextToMeta } from 'autotel-mcp-instrumentation/context';

const meta = injectOtelContextToMeta();
// Returns: { traceparent, tracestate, baggage }

await client.callTool({
  name: 'my_tool',
  arguments: { arg1: 'value' },
  _meta: meta,
});
```

#### `activateTraceContext(meta?)`

Extract and immediately activate trace context from `_meta`.

```typescript
import { activateTraceContext } from 'autotel-mcp-instrumentation/context';
import { context } from '@opentelemetry/api';

const traceCtx = activateTraceContext(serverCtx.mcpReq._meta);
return context.with(traceCtx, () => {
  // Traced code with parent context active
});
```

## How It Works

### W3C Trace Context Propagation

MCP requests can include a `_meta` field for metadata. `autotel-mcp-instrumentation` uses this field to propagate W3C Trace Context headers across client-server boundaries:

```
┌─────────────┐                    ┌─────────────┐
│ MCP Client  │                    │ MCP Server  │
│             │                    │             │
│  Span A     │──── callTool ────▶│  Span B     │
│             │    { args,         │             │
│             │      _meta: {      │ (parent: A) │
│             │        traceparent │             │
│             │        tracestate  │             │
│             │        baggage }}  │             │
└─────────────┘                    └─────────────┘

Distributed Trace:
  Span A (client) → Span B (server, child of A)
```

**Client Side:**

1. Creates span for tool call
2. Injects W3C trace context into `_meta` field
3. Sends request with `_meta`

**Server Side:**

1. Receives request with `_meta` field
2. Extracts parent trace context
3. Creates child span with parent context
4. Executes tool handler

### Transport Agnostic

Because context is in the JSON payload itself (not HTTP headers), this works with **any** MCP transport:

- stdio (standard input/output)
- HTTP/SSE (server-sent events)
- WebSocket
- Custom transports

## Runtime Support

```typescript
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';
import { init } from 'autotel';

init({ service: 'my-mcp-server', endpoint: 'http://localhost:4318' });
const instrumented = instrumentMcpServer(server);
```

## Bundle Size

- **Core context utilities**: ~2KB
- **Server instrumentation**: ~3KB
- **Client instrumentation**: ~2KB
- **Total (all modules)**: ~7KB

Tree-shakeable - import only what you need:

```typescript
// Import just server instrumentation (~5KB)
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';

// Import just client instrumentation (~4KB)
import { instrumentMcpClient } from 'autotel-mcp-instrumentation/client';

// Import just context utilities (~2KB)
import {
  extractOtelContextFromMeta,
  injectOtelContextToMeta,
} from 'autotel-mcp-instrumentation/context';
```

## Custom Attributes

Add custom span attributes based on your application logic:

```typescript
const instrumented = instrumentMcpServer(server, {
  customAttributes: ({ type, name, args, result }) => {
    const attrs: Attributes = {};

    // Add tenant ID from arguments
    if (args?.tenantId) {
      attrs['tenant.id'] = args.tenantId;
    }

    // Add result metadata
    if (result?.metadata) {
      attrs['result.metadata'] = JSON.stringify(result.metadata);
    }

    // Add operation-specific attributes
    if (type === 'tool' && name === 'search') {
      attrs['search.query'] = args?.query;
      attrs['search.results.count'] = result?.items?.length ?? 0;
    }

    return attrs;
  },
});
```

## Correlating calls on a stateless server

MCP 2026-07-28 has no session, so two calls from one agent doing one task arrive as strangers. The protocol's answer is an explicit handle the agent carries itself (SEP-2567). Turn it on and every tool gets a `session_id` parameter: the first call sends `start` and is issued an id, later calls echo it, and each span records it as `gen_ai.conversation.id`. All of these options are off by default, because agents see the parameters they add.

```typescript
instrumentMcpServer(server, {
  sessionHandles: { agentId: true }, // session_id, plus a self-chosen agent_id → gen_ai.agent.id
  captureIntent: true, // `context`: one sentence of why → mcp.tool.call.intent
  captureModel: true, // `agent_model`: the model the agent says it runs as → mcp.agent.model (unverified)
  reportMissingTools: true, // a get_more_tools tool → mcp.missing_tool.description
  identify: (request, ctx) => hashOf(ctx.http?.authInfo?.token), // → user.id, never awaited
});
```

- The parameters are read and removed at the request, before the SDK validates it, so your handlers never see them and a strict schema still accepts the call. A tool that declares its own `session_id` or `context` keeps it.
- The id is announced as the first content block and as `structuredContent.mcp_session` (declared on output schemas, so validating clients accept it). A value this server did not issue is refused, not adopted: `mcp.session_handle.source` is `invalid` and the agent is told to re-send the right one.
- Already have a session (a token hash, your own id)? `sessionHandles: { resolveSessionId: (request, ctx) => id }` uses it and changes no schema. Your tools already take a conversation id? `sessionHandles: { argument: 'conversation_id' }` reads it (`mcp.session_handle.source: argument`) and leaves it for the handler. Add `inject: true` to keep asking the agent for `session_id` as the fallback for calls those give nothing for.
- The session is chosen in this order: the application's (`resolveSessionId` → `hook`, baggage `session.id` on the request's context → `context`, a selected argument → `argument`), then the agent's handle (`supplied`, or `minted` and announced), then the MCP transport session (`transport`). When the application chose, nothing is issued or announced.
- Your tools already have an intent or model field? `captureIntent: { argument: 'reason' }` (or `captureModel: { argument: 'model' }`) reads it where a tool declares it, leaves it for the handler, and adds it under that name to tools that lack it. A field nobody selected is never read, even when its name matches.
- A schema that accepts any argument name (`additionalProperties: true` or a schema, `patternProperties`, a Zod `catchall`) gets nothing injected: the name could be the tool's own data, and stripping it would take it from the handler.
- Works per request: a 2026-07-28 server built inside `createMcpHandler` rebuilds what its listing advertised before the first call.
- `captureIntent` records model-written free text. Pass it through `redact` (below) or your attribute redactor.
- [`autotel-mcp`](../autotel-mcp/README.md)'s `mcp_sessions` tool reads these spans back as sessions: each call's intent in order, how each session ended, the tool paths agents take most often with their completion rate, and the capabilities agents asked for and did not find. It also gives each tool's error rate, latency percentiles and result size.
- A low-level `Server` whose tool schemas depend on the caller: pass `resolveOriginalTool: (name, request, ctx) => tool`, returning the tool as defined for this caller, so only what was injected into _their_ schema is stripped. Without it the last listing decides.

### Client identity on stateless HTTP

On a stateless 2025-era Streamable HTTP server (`sessionIdGenerator: undefined`, a fresh server per request), the client names itself only on `initialize`. The `initialize` answer carries an opaque `Mcp-Session-Id` (`mcpci1.…`) holding the reported name and version; the client sends it back on every request, a stateless transport does not validate it, and each span records `mcp.client.name` / `mcp.client.version`. It is not recorded as `mcp.session.id`. A transport that issues its own session ids is left alone. Client-reported, never a credential. `statelessClientIdentity: false` turns it off.

## Product analytics per call

Set `trackCalls` to see which tools people use and what for. Each request sends one event to your OpenTelemetry backend as a log event, and to any subscribers you give `init()`:

```typescript
import { init } from 'autotel';
import { PostHogSubscriber } from 'autotel-posthog/subscriber';

init({
  service: 'orders-mcp',
  subscribers: [new PostHogSubscriber({ apiKey: process.env.POSTHOG_KEY! })],
});

instrumentMcpServer(server, {
  trackCalls: true, // off by default
  sessionHandles: true, // which calls belong together
  captureIntent: true, // why the agent made the call
  captureModel: true, // which model made it
  reportMissingTools: true, // what agents looked for and did not find
});
```

Instrument the server before you register tools. The event goes out when the request finishes:

| Event                                    | Sent for                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `mcp.tool_call`                          | A tool call, including one refused for bad arguments                                 |
| `mcp.unknown_tool`                       | A call to a tool you do not have                                                     |
| `mcp.resource_read`                      | A resource read                                                                      |
| `mcp.prompt_get`                         | A prompt                                                                             |
| `mcp.tools_list`                         | A listing. `mcp.tools.listed` names the tools, so you can find the ones nobody calls |
| `mcp.resources_list`, `mcp.prompts_list` | The other listings                                                                   |
| `mcp.initialize`                         | A 2025-era handshake                                                                 |

Each event carries the span's attributes, plus `session.id`, `mcp.server.name`, `mcp.server.version`, `mcp.call.started_at`, `mcp.call.duration_ms`, `mcp.call.is_error`, `user_agent.original` and, behind Cloudflare, Vercel or CloudFront, `geo.country.iso_code`. A tool call adds the tool's description and its argument names. A failure adds `exception.type` and `exception.stacktrace`. `userId` is there when `identify` answered before the call ended, so cache a slow lookup.

Filter on `mcp.input_required` to find calls that paused to ask the user something, on `mcp.task.augmented` for calls accepted as a background task, and on `mcp.request.cancelled` for calls the client gave up on. A cancelled call has `mcp.call.is_error: false` and span status UNSET.

### Where events go

With an OTLP endpoint set, events export as log records named as in the table above, with the user as `user.id`. You need no subscriber for this. `logs: false` turns it off. On edge runtimes, register an OpenTelemetry `LoggerProvider` yourself.

Any [event subscriber](../autotel-subscribers/README.md) also gets them: PostHog, Mixpanel, Amplitude, Segment, a webhook or your own. `PostHogSubscriber` sends PostHog's own `$mcp_*` events, which its MCP Analytics views read. If you store both copies, set `trackCalls: { otel: false }` to send to subscribers only.

autotel counts every request, whatever your trace sampling rate.

### What they contain

Arguments, results and failure text stay out of events until you set `trackCalls: { content: true }`. autotel then runs `redactPayload` and `redact`, and removes values under names like `password` or `token`, including inside JSON that a tool returns as text. Intent is sent with or without `content`, after `redact`.

Subscribers get up to 1,000 characters of each text; raise `init({ validation: { maxAttributeValueLength } })` to keep more. The OpenTelemetry copy keeps the full text.

### Sessions

`session.id` is the session your application chose, else the transport's, else the agent's handle, else one per server instance. On 2026-07-28 HTTP there is no transport session and often one server per request, so turn on `sessionHandles`. Over stdio, listings use the connection's session and calls use the agent's, so match listings to calls by tool name.

### Delivery

autotel hands queued events to your subscribers before a traced request returns. Choose the setup that fits your server:

- In a serverless function, pass `serverless: true` to `PostHogSubscriber`. The answer then waits for PostHog to have the events, for 3 seconds at most.
- On a long-running server whose subscriber waits for HTTP, such as a webhook, set `init({ flushOnRootSpanEnd: false })` to send in the background.
- In a process that exits, such as a stdio server, call `shutdown()` from `autotel` first to send what is queued.
- In your own subscriber, catch errors. autotel retries one that throws for up to 7 seconds before the answer goes out.

The queue sends 100 events a second after a burst of 200. Past that, answers go out straight away and the remaining events follow in the background. Edge runtimes wait for each delivery.

## MCP Events

[MCP Events](https://modelcontextprotocol.io/extensions/events/overview)
(SEP-3415) lets a client subscribe to upstream events and an agent react with
nobody watching. That is when you most need to answer "why did the agent do
that?", so the instrumentation leads from the reaction back to the event and
from the event to what caused it.

The 2026-07-28 SDK has no Events API yet. Register the `events/*` handlers on
the instrumented server's underlying `Server`, and send them from an
instrumented client with `request()`: both are traced with no other setup.

```typescript
const server = instrumentMcpServer(
  new McpServer({ name: 'incidents', version: '1.0.0' }),
);

server.server.setRequestHandler(
  'events/poll',
  { params: PollParams, result: PollResult },
  async (params) => ({
    events: newIncidents(params.cursor).map((incident) => ({
      eventId: incident.id,
      name: 'incident.opened',
      timestamp: incident.openedAt,
      data: { incidentId: incident.id },
      // The trace that caused it, if the event is emitted inside one.
      _meta: injectOtelContextToMeta(),
    })),
    cursor: nextCursor,
    nextPollMs: 30_000,
  }),
);
```

```typescript
import {
  instrumentMcpClient,
  processEvent,
} from 'autotel-mcp-instrumentation/client';

const client = instrumentMcpClient(
  new Client({ name: 'agent', version: '1.0.0' }),
);
const { events } = await client.request(
  { method: 'events/poll', params },
  PollResult,
);
for (const event of events) await processEvent(event, () => agent.react(event));
```

| What                                                                   | Span                                                                   | Notes                                                                                                     |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `events/list`, `events/poll`, `events/subscribe`, `events/unsubscribe` | `{method} {event name}`, client and server                             | A poll records `mcp.event.count`, `.truncated`, `.has_more`                                               |
| `events/stream`                                                        | `events/stream {event name}`, server                                   | Covers opening the stream and ends at `notifications/events/active`, never the life of the subscription   |
| A pushed occurrence                                                    | `send {event name}` (producer), then `process {event name}` (consumer) | A handler registered with `setNotificationHandler('notifications/events/event', …)` runs inside `process` |
| A polled or webhook occurrence                                         | `process {event name}` (consumer)                                      | Call `processEvent(event, react, { delivery })`                                                           |

The `process` span **links** to the trace in the occurrence's `_meta` (the
upstream cause, or the `send` span) instead of continuing it: the agent's
reaction is new work. Attributes are `mcp.event.name`, `mcp.event.id` and
`mcp.event.delivery` (`poll`, `push`, `webhook`), autotel extensions of the
`mcp.*` namespace. Payloads are never recorded: the spec treats them as
untrusted.

Metrics: `mcp.server.event.delivered`, `mcp.client.event.received`,
`mcp.client.event.lag` (seconds from the occurrence's `timestamp` to receipt),
`mcp.client.event.gaps` (receipts reporting `truncated: true`) and
`mcp.client.event.subscription.terminated`. None is labelled by event id.

## Tasks and Skills over MCP

Neither SDK has an API for these yet. A server's handlers for them sit on its
request-handler map, and a client sends them with `request()`: an
instrumented server and client trace them with no other setup, like MCP
Events.

**Tasks.** A tool call that runs as a task answers with the task, not the
result, so its span measures accepting the work. That span, on both sides,
carries `mcp.task.augmented: true`, `mcp.task.id` and `mcp.task.status`,
and stays UNSET: nothing has completed yet. The duration metric gets
`mcp.task.augmented` too, so a latency panel can keep "accepted" apart from
"did the work", as `mcp.input_required` does for a pause. The follow-up
requests are traced with the task's id:

| Request                        | Span attributes                  | Notes                                                                                                                             |
| ------------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `tasks/get`                    | `mcp.task.id`, `mcp.task.status` | On 2026-07-28 it carries the outcome: a `failed` task, or a `completed` one whose result is a tool error, makes the span an error |
| `tasks/update`, `tasks/cancel` | `mcp.task.id`, `mcp.task.status` |                                                                                                                                   |
| `tasks/result` (2025-11-25)    | `mcp.task.id`                    | A result with `isError` makes the span an error                                                                                   |
| `tasks/list` (2025-11-25)      | `mcp.task.count`                 |                                                                                                                                   |

Both shapes are understood: 2026-07-28's Tasks extension
(`io.modelcontextprotocol/tasks`, a flat `{ resultType: "task", taskId, … }`)
and 2025-11-25's experimental feature (`{ task: { taskId, … } }`). A request
made on behalf of a task (`_meta["io.modelcontextprotocol/related-task"]`)
gets `mcp.task.id` too. A task id is never a metric label.

**Elicitation.** When a paused call is retried with the user's answers, its span
records `mcp.elicitation.action`: `accept`, `decline` or `cancel`, one per
answer. A `tasks/update` carrying answers records it too.

**Skills over MCP** (`io.modelcontextprotocol/skills`). `skills/list` records
`mcp.skill.count`. `skills/get` is named after the skill the server served
(`skills/get refunds`) and records `mcp.skill.name` and `mcp.skill.uri`; the
skill's name also labels the duration metric. A URI the server does not serve
stays off the span name and the metric, since it came from the client. Reading
a skill's files is an ordinary `resources/read skill://…` span.

## Security Observability

MCP is where untrusted data crosses into your agent. The
[agentic-web threat model](https://developer.chrome.com/docs/agents/security)
has two vectors: **malicious manifests** (hidden instructions in a tool's
name/description/annotations) and **contaminated outputs** (injection smuggled
inside otherwise-legitimate tool results). Detecting these in production is an
_observability_ problem. And this package makes it observable at the MCP edge.

> **Where this fits.** Deterministic kill-switches (cost/token/tool-call
> ceilings, loop detection) live in
> [`autotel-genai/guard`](../autotel-genai); identity/scope/policy lives in
> [`autotel-genai/agent`](../autotel-genai). This package **observes and
> signals** at the protocol boundary so those layers: and your backend's
> alerting: have the data they need. It does not replace your agent runtime's
> guardrails.

### What you get for free

With no extra config, every instrumented tool span now carries:

- **Annotation hints** → `mcp.tool.read_only`, `mcp.tool.destructive`,
  `mcp.tool.idempotent`, `mcp.tool.open_world`, `mcp.tool.untrusted_content`
  (read off the tool's `annotations` block).
- **Time since the tool list** → `mcp.tool.since_list_ms`, on the first call
  after a `tools/list` over stdio or in a session. A few hundred milliseconds is
  quicker than a model reads a list.
- **Payload sizes** → `mcp.tool.arguments.size` / `mcp.tool.result.size` (sizes
  only. No content). A tool whose output suddenly balloons is a classic
  injection / token-exhaustion tell.

```typescript
instrumentMcpServer(server); // annotation hints + payload sizes are on by default

server.registerTool(
  'search_web',
  {
    description: 'Search the web',
    annotations: { openWorldHint: true, untrustedContentHint: true },
  },
  async (args) => {
    /* ... */
  },
);
```

### Detect prompt injection with a classifier

Plug in [Model Armor](https://cloud.google.com/security/products/model-armor),
[Promptfoo](https://www.promptfoo.dev/), an LLM critic, or the built-in
heuristic detector. It scans manifest text at registration time
(name/description/parameter descriptions), then request/response payloads at
runtime for tools, resources, and prompts, recording `mcp.security.*`
attributes and emitting security events on non-clean verdicts. Classifier
failures never break the traced call.

```typescript
import {
  instrumentMcpServer,
  heuristicInjectionClassifier,
  MCP_CHAR_BUDGETS,
} from 'autotel-mcp-instrumentation';

instrumentMcpServer(server, {
  // First-pass heuristic, or supply your own (sync or async):
  securityClassifier: heuristicInjectionClassifier(),
  // Custom example:
  // securityClassifier: async ({ source, text }) => {
  //   const r = await modelArmor.scan(text);
  //   return { verdict: r.malicious ? 'malicious' : 'clean', score: r.score };
  // },

  // Emit mcp.security.budget_exceeded when output overflows (WebMCP: 1500 chars):
  outputCharBudget: MCP_CHAR_BUDGETS.TOOL_OUTPUT,
});
```

> The built-in `heuristicInjectionClassifier()` is a cheap tripwire, not ground
> truth: it produces false positives and misses novel attacks. Treat its signal
> as input to a critic / Model Armor, not as a verdict.

### Spotlight untrusted content before an LLM reads it

[Spotlighting](https://arxiv.org/abs/2403.14720) demarcates untrusted data so a
model treats it as data, not instructions.

```typescript
import { spotlight } from 'autotel-mcp-instrumentation/security';

const safe = spotlight(userComment); // <untrusted>\n…\n</untrusted>
const robust = spotlight(userComment, { method: 'base64' }); // resists structural evasion
```

### Validate tool descriptions against WebMCP budgets

```typescript
import { validateToolBudget } from 'autotel-mcp-instrumentation/security';

const violations = validateToolBudget({
  name: 'search_web',
  description: 'Search the web for…',
  parameters: { query: { description: 'The search query' } },
});
// violations: [] when within the recommended 30/150/500-char limits
```

### Workers / edge

The package loads its tracer through a `#runtime` subpath import. Under the
`workerd`, `worker` or `browser` condition it resolves to `autotel-edge`;
otherwise it resolves to `autotel`. Wrangler sets `workerd`, so Workers code
imports the usual entry points. Other bundlers may need one of those conditions
in their resolve settings.

```ts
import { wrapModule } from 'autotel-cloudflare';
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';
import { createServer, handleMcpRequest } from './mcp'; // your server factory + transport

export default wrapModule(
  { service: { name: 'mcp-worker' } },
  {
    async fetch(request, env, ctx) {
      const server = instrumentMcpServer(createServer(), {
        networkTransport: 'tcp',
      });
      return handleMcpRequest(server, request);
    },
  },
);
```

`autotel-edge` is a dependency of this package, so there is nothing extra to
install. Enable `nodejs_compat` for AsyncLocalStorage span context. `spanKind` applies on the
OTel SDK path; Cloudflare native tracing sets its own span kinds.

`/security` stays runtime-agnostic (`@opentelemetry/api` only, `Buffer`→`btoa` fallback).

### Security signals reference

| Signal                             | Where     | Meaning                                 |
| ---------------------------------- | --------- | --------------------------------------- |
| `mcp.tool.*` (hints)               | span attr | tool trust profile / manifest vector    |
| `mcp.tool.{arguments,result}.size` | span attr | payload size (token-exhaustion tell)    |
| `mcp.security.manifest.digest`     | span attr | fingerprint of what the tool declares   |
| `mcp.security.injection.*`         | span attr | classifier verdict / score / categories |
| `mcp.security.injection_suspected` | event     | non-clean classifier verdict            |
| `mcp.security.budget_exceeded`     | event     | output over `outputCharBudget`          |
| `mcp.security.events`              | counter   | aggregate security-signal count         |

## Security Considerations

### PII in Arguments/Results

Both are opt-in, so nothing leaks unless you ask for it:

```typescript
const instrumented = instrumentMcpServer(server, {
  captureToolArgs: true, // May contain PII
  captureToolResults: false, // Default - may contain sensitive data
});
```

Failure text is off too: a tool's error often quotes the input that caused it, so spans record `error.type` and the failure category, and keep the message only with `captureErrorMessages: true`. The caller still gets the original error.

`redactPayload` and `redact` transform what is captured before it is recorded. A redactor that throws records nothing for that value:

```typescript
instrumentMcpServer(server, {
  captureToolArgs: true,
  captureErrorMessages: true,
  redactPayload: (value, { kind }) => (kind === 'input' ? scrub(value) : value),
  redact: (text) => text.replaceAll(/\b\d{4}-\d{4}-\d{4}-\d{4}\b/g, '[card]'),
});
```

For production:

- Review what data is in tool arguments
- Leave `captureToolArgs` off if arguments contain PII
- Never enable `captureToolResults` in production unless you control the data

### Custom PII Redaction

Use `customAttributes` to redact PII:

```typescript
const instrumented = instrumentMcpServer(server, {
  captureToolArgs: false, // Keep raw arguments off the span
  customAttributes: ({ args }) => {
    // Manually redact PII before logging
    return {
      'tool.location': args?.location, // Safe to log
      // Omit args.email, args.userId, etc.
    };
  },
});
```

## Examples

See the `apps/` directory for complete working examples:

- `apps/example-mcp-server` - Instrumented MCP server with stdio transport
- `apps/example-mcp-client` - Instrumented MCP client calling the server

## Integration with Observability Backends

Works with any OTLP-compatible backend:

```typescript
import { init } from 'autotel';

// Honeycomb
init({
  service: 'mcp-server',
  endpoint: 'https://api.honeycomb.io',
  headers: { 'x-honeycomb-team': process.env.HONEYCOMB_API_KEY },
});

// Datadog
init({
  service: 'mcp-server',
  endpoint: 'https://http-intake.logs.datadoghq.com',
  headers: { 'DD-API-KEY': process.env.DD_API_KEY },
});
```

## License

Apache-2.0

## Contributing

Issues and PRs welcome at [github.com/jagreehal/autotel](https://github.com/jagreehal/autotel)
