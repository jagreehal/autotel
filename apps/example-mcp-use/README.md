# mcp-use example

An [mcp-use](https://www.npmjs.com/package/mcp-use) MCP App traced with `autotel-mcp-use`: two tools (one with a React view, one that throws) and a client script that calls them through `instrumentMcpClient`, so client and server spans form one trace.

## Run

From the repo root:

```bash
pnpm install
pnpm turbo build --filter=autotel-mcp-use
cd apps/example-mcp-use
pnpm dev     # http://localhost:3000/mcp
pnpm call    # in another terminal
```

`pnpm dev` also serves an inspector at `http://localhost:3000/mcp/inspector`, where you can call `search-flights` with `LHR` and `JFK` and see its view. Use `pnpm build && pnpm start` for the production server.

Spans print in both terminals (`debug: 'pretty'`). Set `OTEL_EXPORTER_OTLP_ENDPOINT` to send them to a collector too.

## Read the code

| File                     | What it does                                     |
| ------------------------ | ------------------------------------------------ |
| `src/index.ts`           | The server: `init`, the tracing extension, tools |
| `views/flights/view.tsx` | The view `search-flights` renders                |
| `scripts/call.ts`        | The traced client                                |
| `mcp-env.d.ts`           | Written by mcp-use; types the view's tool data   |

Tracing is three parts of `src/index.ts`: `init()`, `mcpUseTracing()` in `extensions`, and `instrumentMcpUse()` around the server.

## What to look for

- `tools/call search-flights` on the server has the client's span as its parent, and `db.query flights` nests under it.
- `tools/call book-flight` fails, because the client asks for a flight that does not exist. The client gets an `isError` result, and the server span has error status, `error.type` and `mcp.failure.category`.

## Record arguments and error messages

Spans leave out tool arguments and error text, since a caller can send anything. If you turn them on, choose what to keep:

```typescript
mcpUseTracing({
  captureToolArgs: true,
  captureErrorMessages: true,
  // Arguments: record only the fields you know are safe.
  redactPayload: (value) => {
    const { from, to } = value as { from?: string; to?: string };
    return { from, to };
  },
  // Error messages: return the text to record, or undefined to drop it.
  redact: (text) => (text === 'Unknown flight' ? text : undefined),
});
```

autotel also masks emails, phone numbers, cards, tokens and fields such as `password` before a span is printed or exported. That works by pattern and field name, so it is a second line of defence: it does not catch names, street addresses or session cookies.
