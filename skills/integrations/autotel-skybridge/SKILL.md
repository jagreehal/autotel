---
name: autotel-skybridge
description: >
  Use this skill when adding OpenTelemetry to a Skybridge MCP App (skybridge/server): the skybridgeTracing() middleware for tool, resource and prompt spans, trace context from _meta, thrown tool errors on the span, view errors through viewErrorTool(), and deploying the app to Vercel with spans flushed per request.
---

# autotel-skybridge

`skybridgeTracing()` is a Skybridge `mcpMiddleware` that traces `tools/call`,
`resources/read` (view resources included) and `prompts/get`. Spans, attributes
and metrics match `instrumentMcpServer` from `autotel-mcp-instrumentation`.

## Setup

Init autotel in its own module and import it first:

```typescript
// src/instrumentation.ts
import { init } from 'autotel';

init({ service: 'my-app' }); // reads OTEL_EXPORTER_OTLP_ENDPOINT / _HEADERS
```

```typescript
// src/index.ts
import './instrumentation.js';
import { app } from './server.js';

export default await app.run();
```

Register the middleware on the server inside the `Skybridge` handler:

```typescript
import { skybridgeTracing } from 'autotel-skybridge';
import { Skybridge } from 'skybridge/server';

export const app = new Skybridge({
  name: 'my-app',
  version: '1.0.0',
  handler: (server) =>
    server
      .registerTool({ name: 'search', inputSchema: { q: z.string() } }, handler)
      .mcpMiddleware(skybridgeTracing()),
});
```

`skybridgeTracing(config)` takes `McpInstrumentationConfig`. `captureToolArgs`
and `captureToolResults` stay off by default because payloads can carry PII.
`trackCalls: true` also sends one product-analytics event per traced call; see
`autotel-mcp-instrumentation`.

## What you get

- One `SERVER` span per call: `tools/call search`, `resources/read`,
  `prompts/get <name>`, with `mcp.method.name`, `gen_ai.tool.name`,
  `mcp.resource.uri`, payload sizes and `mcp.server.operation.duration`.
- The caller's `traceparent` in `_meta` parents the span. An
  `instrumentMcpClient` caller and the server share one trace, and spans you
  start inside a tool nest under the tool span.
- Skybridge returns a thrown tool error as an `isError` result. The span gets
  `ERROR`, `error.type=_OTHER`, `mcp.failure.*`, and the original exception
  with `error.message`, `error.stack`, and the `why` / `fix` / `code` fields of a
  `createStructuredError`.

The middleware runs before the SDK validates the request, so captured
arguments are the ones the client sent. A call to an unknown tool gets the
bare method name and no metric label, and
resource URIs stay off the metric because a URI can expand a template. Tool annotations and manifest
classification come from `instrumentMcpServer`, which sees each registration.

## View errors

Register `viewErrorTool()` to trace errors your views throw. The tool is visible
to the view and hidden from the model. `linkViews` gives the view the trace to
link its report to:

```typescript
import { skybridgeTracing, viewErrorTool } from 'autotel-skybridge';

server
  .registerTool(...viewErrorTool())
  .mcpMiddleware(skybridgeTracing({ linkViews: true }));
```

```tsx
// src/helpers.ts
import { useCallTool, useToolInfo } from 'skybridge/web';

type ViewError = {
  name: string;
  message: string;
  stack?: string;
  traceparent?: string;
};

export function useReportError() {
  const { responseMetadata } = useToolInfo<{
    responseMetadata: { traceparent?: string };
  }>();
  const { callTool } = useCallTool<ViewError>('report-view-error');
  return ({ name, message, stack }: Error) =>
    callTool({
      name,
      message,
      stack,
      traceparent: responseMetadata?.traceparent,
    });
}
```

Call `useReportError()` in the view and pass the returned function the errors you
catch, for example from an error boundary.

Each report is a failed `tools/call report-view-error` span with
`mcp.view.error`, linked to the call that rendered the view. Set
`captureErrorMessages` to record the message and stack.

## Vercel

`skybridge build` writes Vercel's prebuilt output. Turn on per-request flushing
so spans leave before the function freezes, and keep the bundled JSON exporter:

```typescript
init({
  service: 'my-app',
  protocol: 'http',
  forceFlushOnShutdown: process.env.VERCEL === '1',
});
```

Set `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS` as Vercel
environment variables, then `vercel deploy --prebuilt`.

Skybridge sends its own usage telemetry unless `SKYBRIDGE_TELEMETRY_DISABLED=1`.
Set it in the environment or at the top of `src/instrumentation.ts`.

## Example

`apps/example-skybridge`: a Skybridge app with a React view, a tool that throws,
and `pnpm call`, a traced client script.
