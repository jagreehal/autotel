---
name: autotel-mcp-use
description: >
  Use this skill when adding OpenTelemetry to an mcp-use server or MCP App (MCPServer from mcp-use): the mcpUseTracing() server extension, instrumentMcpUse() to flush on close, ChatGPT conversation grouping, and product analytics per request.
---

# autotel-mcp-use

`mcpUseTracing()` is an mcp-use server extension that traces `tools/call`,
`resources/read` (view resources included) and `prompts/get`. Spans, attributes
and metrics match `instrumentMcpServer` from `autotel-mcp-instrumentation`.

## Setup

```typescript
import { init } from 'autotel';
import { instrumentMcpUse, mcpUseTracing } from 'autotel-mcp-use';
import { isBuilding, MCPServer } from 'mcp-use';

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

- Pass the extension in the `MCPServer` constructor.
- Keep the `isBuilding()` check: `mcp-use build` loads the server file.
- Wrap the server in `instrumentMcpUse()` so the last spans leave when it closes.
- View URIs appear without their `?v=` cache key.

## What you get

- One `SERVER` span per call that covers argument validation, the handler and
  output validation. A call that fails validation has a span.
- The caller's `traceparent` in `_meta` parents the span. Spans you start inside
  a tool nest under it.
- Calls from one ChatGPT conversation share `gen_ai.conversation.id`, read from
  `openai/session`.
- `mcp.request.cancelled` when the client closes its request, with status UNSET.

## Options

`mcpUseTracing(config)` takes `McpInstrumentationConfig`. Content is opt-in
through `captureToolArgs`, `captureToolResults` and `captureErrorMessages`,
because payloads can carry PII. `trackCalls: true` sends one product-analytics
event per request. `captureIntent` and `reportMissingTools` change the tools
agents see. See `autotel-mcp-instrumentation`.

## Example

`apps/example-mcp-use`: an mcp-use app with a React view, a tool that throws,
and `pnpm call`, a traced client script.
