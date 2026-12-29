# autotel-mcp-instrumentation (Model Context Protocol)

OpenTelemetry instrumentation for Model Context Protocol (MCP) with distributed tracing.

## Your Role

You are working on the MCP instrumentation package. You understand MCP protocol, W3C Trace Context propagation, and how to instrument MCP servers and clients without modifying the SDK.

## Tech Stack

- **Runtime**: Both Node.js (autotel) and Edge (autotel-edge)
- **MCP revisions**: both eras. `2026-07-28` (stateless: no `initialize` handshake, no `Mcp-Session-Id`) and the 2025-era family.
- **MCP SDK**: `@modelcontextprotocol/server` + `@modelcontextprotocol/client` ^2 (2026-07-28) and `@modelcontextprotocol/sdk` ^1.30 (2025-era), all three **optional peers**.
- **Zero runtime SDK import**: every wrapper is duck-typed through a Proxy, so no SDK package is pulled into the bundle, and era support costs no dependency. Reserved `_meta` key literals are mirrored in `semantic-conventions.ts` rather than imported. Era is detected per request, never compiled in.
- **Bundle Size**: ~7KB total (context 2KB + server 3KB + client 2KB)
- **Build**: tsdown
- **Testing**: vitest (unit + integration)

## Key Concepts

- **Automatic Instrumentation**: One function call to instrument all tools, resources, and prompts
- **Distributed Tracing**: W3C Trace Context propagation through `_meta` (bare `traceparent`/`tracestate`/`baggage` keys, NOT the `io.modelcontextprotocol/*` envelope namespace, so they survive the SDK's envelope lift)
- **`_meta` is never in the first argument**: both SDKs validate `arguments` and hand request metadata over on the context argument. `request-facts.ts:readRequestFacts` is the single place that normalises this, locating the context **by shape, not position** (resources are `(uri, ctx)` / `(uri, variables, ctx)`, a no-input handler is just `(ctx)`). Scanning from the END is the load-bearing part: a tool's own arguments may carry a `_meta`/`requestId` key, and a forward scan would parent the span onto caller-supplied trace context — there is a test for exactly that. In all current shapes the context is last, so the loop is equivalent to `args.at(-1)` for them; it keeps scanning only so an unexpected trailing value cannot blind it. v2: `ctx.mcpReq._meta` + `ctx.mcpReq.envelope`. v1: `extra._meta` + `extra.sessionId`. Reading `_meta` off the arguments finds nothing and silently orphans every server span — covered by a test per era.
- **Era-dependent attributes come off the request, not config**: `mcp.protocol.version` from the 2026-07-28 envelope (or the client's negotiated revision); `mcp.session.id` from a 2025-era request (or, on the client, `client.transport.sessionId`). `config.sessionId` exists only as a fallback for legacy stdio, whose transport has no session at all; modern requests ignore it — the request always wins, so one instrumented server answers many callers correctly.
- **`args[0]` is not always the payload**: a handler registered without an input schema is called as `(ctx)` on both SDKs. `readCallPayload` returns `undefined` when `readRequestFacts` found the context at index 0. Skipping that check serialises the whole context — including `http.authInfo.token` — into `gen_ai.tool.call.arguments`. Covered by a test that greps the recorded attributes for the token.
- **Multi-round-trip**: a handler returning `inputRequired(...)` sets `mcp.input_required` on the span and the duration metric, and sets span status UNSET explicitly (a span left without a status is reported as OK), so a pause is counted as neither completed work nor a success. Detected via the SDK's `resultType === 'input_required'` discriminator — NOT by sniffing `inputRequests`/`requestState`, which results may legitimately carry. The key is not under `mcp.tool.*` because prompts and resources can pause too.
- **Client wrappers forward trailing arguments verbatim** (`...rest`): v1 `callTool` is `(params, resultSchema?, options?)`, v2 is `(params, options?)`. Only `params` is rewritten (to inject `_meta`), so the wrapper never has to know which era it is in. Do not re-introduce named trailing parameters.
- **Transport-Agnostic**: Works with stdio, HTTP, SSE, or any MCP transport (context in JSON payload, not headers)
- **Proxy-Based Pattern**: Similar to autotel-cloudflare bindings instrumentation (no MCP SDK modifications)
- **Runtime Support**: Both Node.js (autotel) and Edge (autotel-edge)
- **Failure grouping** (`src/failure.ts`): `error.type` says a call failed; `mcp.failure.category` + `mcp.failure.fingerprint` say whether it is the _same_ failure. Applied on every failure path, on both sides of the trace: a handler or a call that throws, and an `isError` result produced or received. On the client that means all four traced entry points, not just `callTool` — `resources/read` and `prompts/get` fail by rejecting, never by returning `isError`, so grouping only the result path would leave the most common infra failure ungrouped. `thrownFailure()` is the one place a thrown error is turned into text + category, because the span attributes are gated on `captureErrors` while the duration metric is not. `isError` arrives inside a well-formed result, so nothing throws; marking the client span OK on that basis left the caller's half of the trace claiming success while the server's said ERROR. `applyFailureGrouping` is shared by both wrappers precisely so the two ends cannot drift into different groups for one bug. The same `isError` verdict is passed to the **guard** step's `error` flag (`client.ts`), which previously hardcoded `false` — an error-loop rule could not accumulate on the failure mode MCP tools actually use. It is computed once, right after the call returns, because the guard is fed before the span status is set and the two must not disagree. The fingerprint is a hash of the failure text with run-specific values stripped (UUIDs, hex ids, **every** digit run, quoted values), so two occurrences of one bug agree on it across processes — which is what makes it usable as a correlation key on a stateless deployment, where there is no session to accumulate against. Classification runs on the **raw** text, never the normalised form: normalisation replaces digit runs and would erase the `401`/`503` the channel patterns depend on. Only the category goes on the duration metric; the fingerprint is one series per distinct bug and stays on the span. No text to group on → no attributes at all, because a fingerprint of the empty string collapses every unrelated silent failure into one group that reads as a high-frequency bug that does not exist.
- **Manifest assessment is memoised at module scope** (`src/registration.ts`; the digest is in `src/manifest-digest.ts`, schema reading in `src/schema-reader.ts`): assessment happens at registration time, and `2026-07-28` builds a server per request — so `instrumentMcpServer` runs per request, and without the memo a `securityClassifier` (potentially an LLM call) is billed on every request to re-read a description that has not changed. Module scope is the only scope that outlives the per-request server. Keyed by classifier **first**, then the normalised surface: two configs may disagree about the same text, and a shared verdict would attribute one classifier's security finding to the other. The digest is not in that memo: it covers the schemas, which a server may build per caller, so it would grow the memo and re-run the classifier. `manifestAssessmentOf` works it out on every call (well under a millisecond for an ordinary tool): a definition can be changed in place, so never cache it. `followUpdates` hooks the registration's own `update()`, the only place a rename shows, and re-wraps a replaced callback. v1 goes on serving, and listing, the name between two renames, so a call is reported, and its digest made, under the name the request used (`noteRequestedNames`, `calledAs`; a handler is not told). Zod schemas have no `properties`; read them through `zodStatement`, never through `~standard.jsonSchema`. **Never be the first to read anything of a Zod 4 schema that Zod keeps** (`UNREAD`): a `z.lazy`, a field's getter, `shape` itself. An early read changes what a later validation accepts. A `tools/list` or a validation reads it; until then there is no digest, and a server that builds such a schema per request may never have one. Zod before 4.4 does not note that it read a `z.lazy`, so there the digest says `[not told]` for what is in it, and the classifier does not see it. Before 4.1.13 the digest does not cover an output schema's metadata. Never call `isOptional()` or `parse()` on a schema: both run refinements. Of an input schema the digest does run callbacks of which nothing is kept (a default, a `.catch()`, a Zod 3 `z.lazy`, the `shape` of a Zod 3 `z.late.object` or `.extend()`), once the first call was validated, as `tools/list` does: that is deliberate. It asks a default 32 times (`TIMES_ASKED`; Zod 4 does not say whether it is a callback's) so that one made anew each time (an id, the time) is left out. Of an output schema it runs no application code at all (its metadata comes from the registry's own map, not `meta()`): those callbacks and getters are noted as `[not asked]`, and a `toJSON()` is not called. The fields of a Zod 3 `z.late.object`, or of an object made with `.extend()`, come from a callback, so there is no digest until a validation has run it (`settledFields`). Another library's output schema (ArkType, Valibot) can only be read by running its converter, so the digest notes only that there is one. A date-time in a default is always left out, fixed or not, since the two look alike.
- **Task handles** (`src/task-handles.ts`, opt-in; keep the MIT copyright header at the top of the file): `session_id` / `agent_id` / `context` parameters and a `get_more_tools` tool, for correlating one agent's calls on a stateless server. **They live on the low-level `_requestHandlers` map, not in the `registerTool` proxy**, because both SDKs validate arguments (Zod strips or rejects unknown keys) before a registered handler runs: an injected parameter must be read and removed at the request. Resolved facts reach the tool span through an OTel context value (`readTaskFacts`), which `extractOtelContextFromMeta` preserves because it extracts onto `context.active()`. McpServer registers `tools/list` / `tools/call` lazily, so `setRequestHandler` is patched to re-wrap. A per-request (2026-07-28) instance never served the listing the agent read, so `tools/call` rebuilds the injection from its own listing (bounded at 5s). A session id is only adopted if it has the issued shape; a tool that declares the parameter itself owns it (`foreign`). The agent-facing wording is eval-tuned: change it only with an eval behind the change. Tested end to end against both real SDKs in `task-handles.test.ts`.
- **Low-level `Server` API** (`traceLowLevelHandlers` in server.ts; its `LOW_LEVEL` table and the shared `patchRequestHandlers` in request-handlers.ts): a server with no `registerTool` gets its `tools/call` / `prompts/get` / `resources/read` handlers on `_requestHandlers` wrapped (`requestHook` mode: the name comes from the request). Installed **before** task handles, so their facts are in context when the span starts. The `setRequestHandler` patch wraps only methods whose handler the SDK just changed: wrapping on every call would wrap a task-handles wrapper sitting over ours and trace one call twice.
- **Whole requests** (`traceWholeRequests` in request-tracing.ts, `traceWholeRequest`, default off): the raw handlers of an `McpServer` are wrapped, so the span covers the SDK's validation. A registered callback then makes no span; it notes what it threw by request context, since the SDK answers with an `isError` result. `servedRegistration` finds the registration in the SDK's own registries, in the SDK's order. Without the option, `outputCheckOf` runs the SDK's output check inside the callback's span and marks the result as checked.
- **Cancelled requests**: `mcp.request.cancelled` comes from the request's abort signal, read once the handler settles. Status is UNSET, explicitly, on both outcomes. An error the abort did not cause still sets `error.type` and the failure grouping.
- **Client identity** (`mcp.client.name` / `mcp.client.version`): the 2026-07-28 envelope's `io.modelcontextprotocol/clientInfo` (`MCP_CLIENT_INFO_META_KEY`) first, then `getClientVersion()` on the server (`.server` for McpServer), then (only with `statelessClientIdentity`, and only on a request with no native `sessionId`) the `mcpci1.` id in `requestInfo.headers['mcp-session-id']`. The negotiated identity always beats the header. Client software, never a user or credential.
- **Stateless HTTP identity** (`src/client-identity.ts`, `statelessClientIdentity`, default on): the proxy's `connect` patches a transport (its `_webStandardTransport`, or itself) **only when `sessionIdGenerator` is undefined**, so its `initialize` response carries `Mcp-Session-Id: mcpci1.<base64url [name, version]>`. The `clientInfo` is read off the message the SDK hands `onmessage` (after its body-size limit and validation, before it builds the response in both JSON and SSE modes); never parse the request body ourselves. Stateless transports never validate the header, and their `extra.sessionId` stays undefined, so it is never `mcp.session.id`. Never replace a header the transport set.
- **Session order** (task-handles.ts call wrapper, then server.ts): application first (`resolveSessionId` → `hook`, baggage `session.id` on the server's request context → `context`, `sessionHandles.argument` → `argument`), then the agent's handle (`supplied` / `minted` / `invalid`), then the transport session (`transport`, set in `wrapHandler` only when no task fact chose one). Baggage is read in the task-handles wrapper, before `_meta` extraction, so a client cannot choose it. `inject: true` keeps `session_id` as the fallback beside a resolver or argument; when the application chose, nothing is minted or announced.
- **Content before export** (`src/content.ts`): failure text only with `captureErrorMessages` (default off), through `redact`; payloads (server and client) through `capturedPayload` / `redactPayload`; intent through `redact`. A redactor that throws records nothing. autotel's `withTracing` records whatever is thrown through it, so `wrapHandler` and the client wrappers make **one** `recordableError` copy per failure (a stateful redactor must not get a second say), record it, throw `thrownInSpan(error, recorded)` (the recordable copy preserves the type and omits the preformatted stack, which can contain an earlier version of the message) and `.catch(rethrowOriginal)` outside the span, so callers and the SDK still get the original error. Any new traced path must do the same.
- **`resolveOriginalTool`**: when set, the call wrapper injects into the caller's own tool definition to decide what to strip, instead of the last listing (caller-dependent low-level schemas). A resolver that finds nothing proves nothing injected; one that throws or takes over 5s proves nothing at all, so a `get_more_tools` call goes to the server's own handler, never the synthetic answer. A resolver that finds no `get_more_tools` gets the built-in one's injection, as a listing would.
- **Agent fields and selected arguments** (task-handles.ts): `captureIntent` / `captureModel` take `{ argument }` to read a parameter the tool already declares (not stripped, not injected there; injected under that name where missing). A field read is ours (`strip`) or selected, never a tool's own unselected field. `sessionHandles: { argument }` is an application session like `resolveSessionId` (which wins) and injects nothing unless `inject: true`. Schemas that accept any name (`acceptsAnyName`) are listed unchanged, like composed ones. `DEFAULT_MODEL_DESCRIPTION` is not eval-tuned yet.
- **MCP Events** (`src/events.ts`, SEP-3415, 2026-07-28 only, so no 2025-era branches): the SDK has no Events API, so servers register `events/*` with `setRequestHandler(method, schemas, …)` and clients use `request()`. `traceEventsHandlers` (events.ts) calls `patchRequestHandlers` (request-handlers.ts) to install a second table on the handler map's owner (`McpServer.server` or a low-level `Server`), keyed by table so it composes with the low-level tool table. `events/stream` never gets a subscription-long span: its span ends at `notifications/events/active` (raced against the handler settling, so a stream that fails first records the error). `ctx.mcpReq.notify` is proxied, not copied, to make each pushed occurrence a `send` producer span that injects its context into `_meta` unless the occurrence already names its cause. Client `process` spans **link** to `_meta`, never parent. Payloads are never recorded; event ids never label a metric. Poll receipts are counted in the poll wrapper, so `processEvent(..., { delivery: 'poll' })` counts nothing.
- **Tasks and Skills over MCP** (`src/tasks-skills.ts`): a third handler table for `patchRequestHandlers` (`tasks/get`, `tasks/update`, `tasks/cancel`, 2025's `tasks/result` / `tasks/list`, `skills/list`, `skills/get`, `resources/directory/read`) and a `client.request` wrapper composed around the Events one. Tasks has two shapes and both are read: 2026-07-28's extension (flat `resultType: "task"`, `tasks/get` carries the outcome) and 2025-11-25's nested `{ task }`. The v2 client consumes `resultType` and hands back the task's own fields beside `content: []`, so `createdTask` also accepts a flat result with a task id, a task status and `createdAt` and no `resultType`. A retry's `inputResponses` reach the handler on `ctx.mcpReq`, not in the params: `mcp.elicitation.action` is read there (server spans) and off `tasks/update` params (client). A call that ran as a task, like a pause, sets status UNSET **explicitly**: autotel reports a span left without a status as OK. Task ids never label a metric; a skill name does, only once the server answered for it.
- **JSON-RPC error codes** (`src/error-name.ts`): a failure's code goes on `rpc.status_code` and `error.type` (client spans fall back to the HTTP status, then the class name). On server spans the caller-error codes (`-32700`, `-32600`, `-32601`, `-32602`, `-32002`) are not failures: no `error.type`, status UNSET explicitly. autotel records whatever is thrown through a span, so these leave the span as a value (`callerRejection`) and `settleCallerRejection` rethrows the original outside it. Any new server-side traced path must do the same.
- **Call events** (`src/analytics.ts`, `trackCalls`, default off): `trackRequests` wraps `_requestHandlers` last, outside task handles and the low-level table, and sends one event per request. Taken at the request, not from the span, because a sampled-out call has no span and an unknown tool, bad arguments or a listing never reach a traced handler. The open event travels in the OTel context (`call-event.ts`); `recordCall` in `wrapHandler` copies every attribute set on `ctx` to it, and the task-handles wrapper leaves its facts there. A lone `traceMcpHandler` opens its own. The event goes to `track()` and, unless `otel: false`, out as an OTel log event (`emitLogEvent`). It is made after the call's span ended, so `flushRootTelemetry()` (a no-op on edge) delivers it before the answer. Content (arguments, results, failure text) is added only by `analytics.ts` under `{ content: true }`: anything new that puts content on the span under its own attribute must be added to `PAYLOADS`. Delivery follows `init()`'s `flushOnRootSpanEnd`; do not override it here, since it also governs `forceFlushOnShutdown` span export. `autotel-posthog` maps these names to `$mcp_*`: renaming one means changing `mcp-events.ts` there.
- **Security Observability** (`src/security.ts`): protocol-boundary signals for the agentic-web threat model: annotation hints (`mcp.tool.*`), payload sizes, output char budgets, a pluggable `securityClassifier` (`mcp.security.injection.*` + events), `spotlight()` and `validateToolBudget()` helpers. **This package observes and signals; it does NOT enforce.** Deterministic kill-switches live in `autotel-genai/guard`; identity/scope/policy in `autotel-genai/agent`. Do not duplicate those here.

## Entry Points

- `autotel-mcp-instrumentation` - Everything (server + client + context utilities)
- `autotel-mcp-instrumentation/server` - Server instrumentation only (~5KB)
- `autotel-mcp-instrumentation/client` - Client instrumentation only (~4KB)
- `autotel-mcp-instrumentation/context` - Context utilities only (~2KB)

## Commands

```bash
# In packages/autotel-mcp-instrumentation directory
pnpm test               # Unit tests
pnpm test:integration   # Integration tests (requires MCP SDK)
pnpm build              # Build package
pnpm lint               # Lint package
```

## File Structure

- `src/index.ts` - Main exports
- `src/server.ts` - Server instrumentation (wraps registerTool, registerResource, registerPrompt)
- `src/traced-handler.ts` - `wrapHandler`: the span, metric and security signals of one call
- `src/request-tracing.ts` - Spans that start at the raw request: the low-level `Server` and `traceWholeRequest`
- `src/request-facts.ts` - Reads session, client, `_meta` and payload off a handler's arguments, for both eras
- `src/analytics.ts`, `src/call-event.ts` - One product-analytics event per request (`trackCalls`)
- `src/client.ts` - Client instrumentation (wraps callTool, getResource, getPrompt)
- `src/context.ts` - Context utilities (extractOtelContextFromMeta, injectOtelContextToMeta)
- `src/security.ts` - Security observability (annotations, payload sizing, char budgets, injection classifier, spotlighting)
- `src/manifest-digest.ts` - Fingerprint of a definition (`mcp.security.manifest.digest`)
- `src/list-timing.ts` - Time from a `tools/list` to the first call after it (`mcp.tool.since_list_ms`)
- `src/schema-reader.ts` - Reads Zod 3, Zod 4 and Standard Schema definitions without running a first read
- `src/parameter-descriptions.ts` - The parameter text the classifier sees
- `src/registration.ts` - A live registration: renames, updates and its manifest assessment
- `src/semantic-conventions.ts` - Attribute/method/metric names + mirrored `_meta` key literals

## Code Patterns

### Proxy-Based Instrumentation

Uses Proxy pattern to wrap MCP SDK methods:

```typescript
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';

// 2026-07-28 builds a server per request, so instrument inside the factory.
// (On the v1 SDK you hold one Server and instrument it once — same call.)
function createServer() {
  const server = new McpServer(
    { name: 'my-server', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );
  // Now all registerTool(), registerResource(), registerPrompt() calls are traced
  return instrumentMcpServer(server, { networkTransport: 'tcp' });
}

export default createMcpHandler(createServer);
```

### Context Propagation

W3C Trace Context via `_meta` field (not headers):

```typescript
// Client injects context into _meta
import { injectOtelContextToMeta } from 'autotel-mcp-instrumentation/context';

await client.callTool({
  name: 'my-tool',
  arguments: {},
  _meta: injectOtelContextToMeta(), // Adds traceparent, tracestate, baggage
});

// Server extracts context from the context argument, not the arguments.
// v2: ctx.mcpReq._meta   v1: extra._meta
import { extractOtelContextFromMeta } from 'autotel-mcp-instrumentation/context';

const handler = async (args, ctx) => {
  const parentContext = extractOtelContextFromMeta(ctx.mcpReq._meta);
  // Use parentContext to create child spans
};
```

## Boundaries

- ✅ **Always do**: Use Proxy pattern, maintain transport-agnostic design, support both runtimes
- ⚠️ **Ask first**: Modifying MCP SDK usage, changing context propagation format
- 🚫 **Never do**: Modify MCP SDK, import it at runtime, break transport-agnostic design, use headers for context, drop either protocol era

## Testing

- Unit tests: mock server/client objects (the wrappers are duck-typed, so no SDK needed). Era-specific behaviour is tested by handing the wrapped handler a v2 `ServerContext` shape or a v1 `RequestHandlerExtra` shape.
- Integration tests: real SDKs
- Test context propagation across client-server boundaries
- Test all transports (stdio, Streamable HTTP)

## Why Better than Manual Instrumentation

- No need to manually wrap each tool handler
- Automatic parent-child span relationships across client-server boundaries
- Transport-agnostic (works with any MCP transport, not just HTTP)
- Consistent span naming and attributes
