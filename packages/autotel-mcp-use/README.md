# autotel-mcp-use

OpenTelemetry for [mcp-use](https://www.npmjs.com/package/mcp-use) servers and
MCP Apps. You get a span for each tool call, resource read and prompt, with the
attributes and metrics of
[`autotel-mcp-instrumentation`](../autotel-mcp-instrumentation).

## Install

```bash
npm install autotel autotel-mcp-use mcp-use
```

## Use

```typescript
import { init } from 'autotel';
import { instrumentMcpUse, mcpUseTracing } from 'autotel-mcp-use';
import { isBuilding, MCPServer } from 'mcp-use';

// `mcp-use build` loads this file too.
if (!isBuilding()) init({ service: 'my-app' }); // reads OTEL_EXPORTER_OTLP_*

const server = instrumentMcpUse(
  new MCPServer({
    name: 'my-app',
    version: '1.0.0',
    extensions: [mcpUseTracing()],
  }),
);

export default server;
```

- `mcpUseTracing(config?)` is a server extension that makes the spans. Each span
  covers argument validation, your handler and output validation, so calls that
  fail validation are traced too.
- `instrumentMcpUse(server)` sends the last spans when the server closes.

View URIs appear without their `?v=` cache key, so each view keeps one name
across builds.

When the request carries a `traceparent` in `_meta`, the span joins the caller's
trace.

## Options

`mcpUseTracing` takes the options of `instrumentMcpServer`. Turn on
`captureToolArgs`, `captureToolResults` or `captureErrorMessages` to record
content:

```typescript
mcpUseTracing({ captureToolArgs: true, captureErrorMessages: true });
```

## Who is calling, and why

Spans name the client (`mcp.client.name`, `mcp.client.version`). Calls from one
ChatGPT conversation share `gen_ai.conversation.id`, read from `openai/session`.
You can add more:

```typescript
mcpUseTracing({
  trackCalls: true, // one event per request, listings and handshakes included
  captureIntent: true, // asks the agent why it calls the tool
  reportMissingTools: true, // lets the agent report a tool it could not find
  // ChatGPT's anonymised user id, recorded as user.id
  identify: (request: any) => request.params?._meta?.['openai/subject'],
});
```

`captureIntent` adds a parameter to your tools and `reportMissingTools` adds a
tool, so agents see both. Read more in
[Product analytics per call](../autotel-mcp-instrumentation#product-analytics-per-call).

## Example

[`apps/example-mcp-use`](../../apps/example-mcp-use) is an mcp-use app with a
React view, a tool that throws, and a traced client script.

## Notes

- Runs on Node.js.
- A call has `mcp.request.cancelled` when the client closes its request.
- Clients see the extension id `dev.autotel/tracing` in the server's
  capabilities.
- mcp-use marks server extensions as experimental. The tests run a real mcp-use
  server to check each release.
