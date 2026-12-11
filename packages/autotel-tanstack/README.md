# autotel-tanstack

OpenTelemetry instrumentation for TanStack Start applications. Automatic tracing for server functions, middleware, and route loaders using TanStack's native patterns.

## Features

- **TanStack-Native** - Uses `createMiddleware().server()` builder pattern
- **Zero Boilerplate** - Global middleware traces all server functions automatically
- **Full Coverage** - Server functions, loaders, beforeLoad, HTTP requests
- **Tree-Shakeable** - Only bundle what you use
- **Type-Safe** - Full TypeScript support
- **Vendor-Agnostic** - Works with any OTLP-compatible backend (Honeycomb, Datadog, Jaeger, etc.)

## Installation

```bash
npm install autotel-tanstack autotel
# or
pnpm add autotel-tanstack autotel
```

### Bundling

`autotel` is Node-only and should stay a runtime dependency of the server bundle rather than be bundled. Externalize it in the **`ssr` environment only**. A top-level `build.rollupOptions.external` also applies to the client build, where an external is left as a bare specifier the browser cannot resolve. Browser-safe subpaths such as `autotel/feature-flags` (pulled in by `autotel-posthog`) must be bundled on the client.

```ts
// vite.config.ts
export default defineConfig({
  environments: {
    ssr: {
      build: {
        rollupOptions: {
          external: (id) => id === 'autotel' || id.startsWith('autotel/'),
        },
      },
    },
  },
});
```

## Quick Start

### TanStack-Native Setup (Recommended)

Configure global middleware in `start.ts` using TanStack's native patterns:

```typescript
// src/start.ts
import { createStart, createMiddleware } from '@tanstack/react-start';
import { createTracingServerHandler } from 'autotel-tanstack/middleware';
import { getRouter } from './router';
import './instrumentation'; // Initialize autotel

// Global request tracing middleware
const requestTracingMiddleware = createMiddleware().server(
  createTracingServerHandler({
    captureHeaders: ['x-request-id', 'user-agent'],
    excludePaths: ['/health', '/metrics'],
    router: getRouter(), // name requests after their route
  }),
);

// Global server function tracing middleware
const functionTracingMiddleware = createMiddleware({ type: 'function' }).server(
  createTracingServerHandler({ type: 'function' }),
);

export const startInstance = createStart(() => ({
  requestMiddleware: [requestTracingMiddleware],
  functionMiddleware: [functionTracingMiddleware],
}));
```

```typescript
// src/instrumentation.ts
import { init } from 'autotel';

init({
  service: 'my-app',
  endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
});
```

That's it! All server functions and requests are now automatically traced.

### Zero-Config Alternative

For quick setup using environment variables:

```typescript
// src/start.ts
import 'autotel-tanstack/auto';
import { createStart } from '@tanstack/react-start';

// Set env vars: OTEL_SERVICE_NAME, OTEL_EXPORTER_OTLP_ENDPOINT
export const startInstance = createStart(() => ({}));
```

## Usage

### Server Functions (Auto-Traced)

With global `functionMiddleware` configured in `start.ts`, server functions are automatically traced:

```typescript
import { createServerFn } from '@tanstack/react-start';

// Automatically traced - no middleware needed per-function!
export const getUser = createServerFn({ method: 'GET' }).handler(
  async ({ data: id }) => {
    return await db.users.findUnique({ where: { id } });
  },
);

export const createUser = createServerFn({ method: 'POST' })
  .validator((d: UserInput) => d)
  .handler(async ({ data }) => {
    return await db.users.create({ data });
  });
```

### Per-Function Middleware (When Needed)

For function-specific middleware, use TanStack's `.middleware()` chaining:

```typescript
import { createServerFn, createMiddleware } from '@tanstack/react-start';
import { createTracingServerHandler } from 'autotel-tanstack/middleware';

// Custom middleware for this function only
const customTracing = createMiddleware({ type: 'function' }).server(
  createTracingServerHandler({
    type: 'function',
    captureArgs: true,
    captureResults: true, // Capture results for this specific function
  }),
);

export const sensitiveOperation = createServerFn({ method: 'POST' })
  .middleware([customTracing])
  .handler(async ({ data }) => {
    // ...
  });
```

`captureArgs` records the input as JSON in `tanstack.server_function.args`. Redaction matches attribute names, not keys inside that JSON, so `{"password":"hunter2"}` is exported as sent. Turn it on only where the input holds no secrets, or redact the whole attribute with `init({ attributeRedactor: { paths: ['tanstack.server_function.args'] } })` (a custom config replaces the preset, so add `keyPatterns: [REDACTOR_PATTERNS.sensitiveKey]` back).

### Route Loaders

Use `traceLoader` and `traceBeforeLoad` for route-level tracing. Call them from inside the route's own `beforeLoad` / `loader`, passing the context through:

```typescript
import { createFileRoute, redirect } from '@tanstack/react-router';
import { traceLoader, traceBeforeLoad } from 'autotel-tanstack/loaders';

export const Route = createFileRoute('/users/$userId')({
  beforeLoad: (ctx) =>
    traceBeforeLoad(ctx, async ({ context }) => {
      if (!context.auth.isAuthenticated) {
        throw redirect({ to: '/login' });
      }
    }),
  loader: (ctx) =>
    traceLoader(ctx, async ({ params }) => {
      return await getUser(params.userId);
    }),
});
```

TanStack Router types each route's `beforeLoad` and `loader` from the function you write. Passing `ctx` through keeps that inference, so `params`, `search` and the context `beforeLoad` returns stay typed inside the traced function.

## Configuration

### createTracingServerHandler Options

```typescript
import { createTracingServerHandler } from 'autotel-tanstack/middleware';

const handler = createTracingServerHandler({
  // Type: 'request' for global middleware, 'function' for server functions
  type: 'request',

  // Headers to capture as span attributes
  captureHeaders: ['x-request-id', 'user-agent'],

  // Whether to record server function input (default: false; it is whatever
  // the client sent, passwords included)
  captureArgs: false,

  // Whether to capture function results (default: false - PII concern)
  captureResults: false,

  // Paths to exclude from tracing
  excludePaths: ['/health', '/metrics', '/api/internal/*'],

  // A router built from your route tree. Requests are named after the route
  // they match (`GET /posts/$postId`), which becomes `http.route` on this span
  // and on the HTTP server span. Without it, requests are named after the path.
  // A router mounted with `basepath: '/app'` matches `/app/posts/1` and
  // records `/app/posts/$postId`.
  router: getRouter(),

  // Custom attributes function
  customAttributes: ({ type, name, request }) => ({
    'custom.attribute': 'value',
  }),
});
```

### Request span names

Server-function requests are named `METHOD /_serverFn`, with the function id
in `tanstack.server_function.name`; the function's own span, named after it,
is the request span's child. Other requests take the route `router`
matches, in TanStack's own syntax, and keep their path when they match none:

| Request             | With `router`        | Without           |
| ------------------- | -------------------- | ----------------- |
| `GET /posts/123`    | `GET /posts/$postId` | `GET /posts/123`  |
| `POST /_serverFn/x` | `POST /_serverFn`    | `POST /_serverFn` |
| `GET /nope`         | `GET /nope`          | `GET /nope`       |

`createTracedHandler` and `wrapStartHandler` take the same `router` option.

## Environment Variables

| Variable                      | Description                        | Example                     |
| ----------------------------- | ---------------------------------- | --------------------------- |
| `OTEL_SERVICE_NAME`           | Service name for spans             | `my-app`                    |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | OTLP collector URL                 | `https://api.honeycomb.io`  |
| `OTEL_EXPORTER_OTLP_HEADERS`  | Auth headers (key=value,key=value) | `x-honeycomb-team=YOUR_KEY` |
| `AUTOTEL_DEBUG`               | Enable debug logging               | `true`                      |

## Span Attributes

### HTTP Request Spans

- `http.request.method` - GET, POST, etc.
- `url.path` - Request path
- `url.query` - Query string, without the `?`, with values masked (`token=REDACTED`)
- `http.response.status_code` - Response status. A 5xx marks the span as an error; a 4xx leaves the status unset
- `tanstack.request.duration_ms` - Request duration
- `tanstack.request.aborted` - `true` when the client closed the connection before the response finished; autotel records no error for it and leaves the span status unset

Request spans have kind `SERVER`.

### Server Function Spans

- `rpc.system.name` - "tanstack-start"
- `rpc.method` - Function name
- `tanstack.server_function.name` - Function name
- `tanstack.server_function.method` - HTTP method
- `tanstack.server_function.args` - Serialized arguments (if enabled)

### Loader Spans

- `tanstack.loader.route_id` - Route identifier
- `tanstack.loader.type` - "loader" or "beforeLoad"
- `tanstack.loader.params` - Route params (if enabled)

## Context Propagation

For distributed tracing across services:

```typescript
import {
  createTracedHeaders,
  extractContextFromRequest,
} from 'autotel-tanstack/context';

// Outgoing requests - inject trace context
const headers = createTracedHeaders({ 'Content-Type': 'application/json' });
await fetch('https://api.example.com', { headers, method: 'POST', body });

// Incoming requests - extract parent context
const parentContext = extractContextFromRequest(request);
```

## Testing

```typescript
import { describe, it, expect } from 'vitest';
import { createTestCollector } from 'autotel-tanstack/testing';

describe('MyServerFunction', () => {
  it('should trace the server function', async () => {
    const collector = createTestCollector();

    await myServerFunction({ id: '123' });

    const spans = collector.getSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].name).toContain('myServerFunction');
  });
});
```

### End-to-end: `E2E=1`

With `E2E=1` in the server's environment, `instrument()` replaces the OTLP exporter with an `InMemorySpanExporter` on `globalThis.__testSpanExporter`, and `createTestSpansHandlers()` from `autotel-tanstack/testing` serves it as a route:

```typescript
// src/routes/api/test-spans.ts
import { createFileRoute } from '@tanstack/react-router';
import { createTestSpansHandlers } from 'autotel-tanstack/testing';

const { GET, DELETE } = createTestSpansHandlers();
export const Route = createFileRoute('/api/test-spans')({
  server: { handlers: { GET, DELETE } },
});
```

A spec `DELETE`s before acting and `GET`s after to assert on the spans a browser interaction produced. Start the app under test with `E2E=1` from Playwright's `webServer`; a dev server that is already running on the port has the OTLP exporter, not the in-memory one, and `reuseExistingServer` will pick it.

`instrument()` is idempotent and `init` runs once per process, so a change to its options needs the dev server restarted rather than saved.

## Supported Frameworks

- **@tanstack/react-start** ^1.139.14
- **@tanstack/solid-start** ^1.139.14

## License

Apache-2.0
