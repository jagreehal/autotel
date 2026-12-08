# autotel-edge

**Vendor-agnostic OpenTelemetry for edge runtimes** - the foundation for Cloudflare Workers, Vercel Edge, Netlify Edge, Deno Deploy, and more.

[![npm version](https://badge.fury.io/js/autotel-edge.svg)](https://www.npmjs.com/package/autotel-edge)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/autotel-edge)](https://bundlephobia.com/package/autotel-edge)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

## Overview

`autotel-edge` is a lightweight (~20KB), vendor-agnostic OpenTelemetry implementation designed specifically for edge runtimes. It provides the core functionality for tracing, sampling, events, and logging without any vendor-specific dependencies.

### For Cloudflare Workers Users

If you're using Cloudflare Workers, use **[autotel-cloudflare](../autotel-cloudflare)** instead, which includes complete Cloudflare bindings instrumentation (KV, R2, D1, etc.) and handler wrappers.

### When to Use autotel-edge Directly

Use this package directly if you're:

- Building for Vercel Edge Functions
- Building for Netlify Edge Functions
- Building for Deno Deploy
- Building a custom edge runtime
- Creating a vendor-specific package (like `autotel-vercel`)

## Features

- ✅ **Zero-boilerplate functional API** - `trace()`, `span()`, `instrument()`
- ✅ **Advanced sampling strategies** - Adaptive, error-only, slow-only, custom
- ✅ **Events integration** - Product analytics with trace correlation
- ✅ **Zero-dependency logger** - Trace-aware logging
- ✅ **Tree-shakeable** - Import only what you need
- ✅ **Bundle size optimized** - ~20KB minified (~8KB gzipped)
- ✅ **OpenTelemetry compliant** - Works with any OTLP backend
- ✅ **Native-tracing bridge** - `trace()`/`span()` can route to a platform-native tracer (e.g. Cloudflare's `tracing.enterSpan()`) instead of OTLP, automatically
- ✅ **TypeScript native** - Full type safety

## Installation

```bash
npm install autotel-edge
# or
pnpm add autotel-edge
# or
yarn add autotel-edge
```

## Quick Start

### Basic Usage

There is no `init()`. Parse a config once per isolate, register a
`WorkerTracerProvider`, and give its tracer the parsed head sampler. `trace()`
and `span()` then use the global tracer.

```typescript
import { resourceFromAttributes } from '@opentelemetry/resources'; // add as a direct dependency
import { parseConfig, WorkerTracerProvider, trace } from 'autotel-edge';

// Once at module scope, not per request
const config = parseConfig({
  service: { name: 'my-edge-function' },
  exporter: {
    url: process.env.OTEL_ENDPOINT || 'http://localhost:4318/v1/traces',
  },
});

const provider = new WorkerTracerProvider(
  config.spanProcessors,
  resourceFromAttributes({ 'service.name': config.service.name }),
);
provider.register(); // also installs the AsyncLocalStorage context manager
// Applies sampling.headSampler; without it every trace is head-sampled.
provider.getTracer('autotel-edge').setHeadSampler(config.sampling.headSampler);

// Zero-boilerplate function tracing
export const handler = trace(async (request: Request) => {
  return new Response('Hello World');
});
```

Without `exporter` or `spanProcessors`, `parseConfig` warns once and spans are
dropped. A trace is exported when its local root span ends; for a trace that
continues a remote parent, call
`await provider.getTracer('autotel-edge').forceFlush(traceId)` (e.g. inside
`waitUntil`). On Cloudflare Workers, `autotel-cloudflare` does all of this for
you.

The examples below show only the object passed to `parseConfig()`; the provider
setup stays the same.

### Factory Pattern (for context access)

```typescript
import { withTracing } from 'autotel-edge';

// Factory pattern - receives context, returns handler
export const processOrder = withTracing({ name: 'order.process' })(
  (ctx) => async (orderId: string) => {
    ctx.setAttribute('order.id', orderId);

    // Your business logic
    const order = await getOrder(orderId);

    return order;
  },
);
```

For a failure you handle without rethrowing, `ctx.recordError(error)` marks the
span failed: ERROR status, `error.type` and the exception, as in `autotel`. It
takes whatever a `catch` caught and never throws.

## Entry Points (Tree-Shaking)

The package provides multiple entry points for optimal tree-shaking:

```typescript
// Core API and setup
import {
  trace,
  span,
  withTracing,
  parseConfig,
  WorkerTracerProvider,
} from 'autotel-edge';

// Tail sampling strategies
import {
  createAdaptiveTailSampler,
  SamplingPresets,
} from 'autotel-edge/sampling';

// Events system
import { createEdgeSubscribers, getEdgeSubscribers } from 'autotel-edge/events';

// Logger
import { createEdgeLogger, getExecutionLogger } from 'autotel-edge/logger';
```

`autotel-edge/testing` currently exports types only; see [Testing](#testing).

## Sampling Strategies

### Adaptive Sampling (Recommended for Production)

```typescript
import { SamplingPresets } from 'autotel-edge/sampling';

const config = parseConfig({
  service: { name: 'my-app' },
  exporter: { url: '...' },
  sampling: {
    tailSampler: SamplingPresets.production(),
    // 10% baseline, 100% errors, 100% slow requests (>1s)
  },
});
```

### Available Presets

```typescript
import { SamplingPresets } from 'autotel-edge/sampling';

// Development - 100% sampling
SamplingPresets.development();

// Production - 10% baseline, all errors, slow >1s
SamplingPresets.production();

// High traffic - 1% baseline, all errors, slow >1s
SamplingPresets.highTraffic();

// Debugging - errors only
SamplingPresets.debugging();
```

### Custom Sampling

```typescript
import { createCustomTailSampler } from 'autotel-edge/sampling';

const customSampler = createCustomTailSampler((trace) => {
  const span = trace.localRootSpan;

  // Sample all /api/* requests
  if (span.attributes['http.route']?.toString().startsWith('/api/')) {
    return true;
  }

  // Sample errors
  if (span.status.code === SpanStatusCode.ERROR) {
    return true;
  }

  // Drop everything else
  return false;
});
```

## Events Integration

Track product events with automatic trace correlation:

```typescript
import { createEdgeSubscribers } from 'autotel-edge/events';

const events = createEdgeSubscribers({
  service: 'my-edge-function',
  transport: async (event) => {
    await fetch('https://analytics.example.com/events', {
      method: 'POST',
      body: JSON.stringify(event),
    });
  },
});

// Includes the current trace and span IDs by default
events.trackEvent('order.completed', { orderId: 'abc', amount: 99.99 });
```

## Logger

Zero-dependency logger with trace context:

```typescript
import { createEdgeLogger } from 'autotel-edge/logger';

const log = createEdgeLogger('my-service');

log.info('Processing request', { userId: '123' });
log.error('Request failed', { error });
// Automatically includes trace ID, span ID
```

## Testing

`autotel-edge/testing` has no runtime helpers yet. Pass an in-memory exporter
to `parseConfig()` and read the finished spans back:

```typescript
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';

const exporter = new InMemorySpanExporter();
const config = parseConfig({ service: { name: 'test' }, exporter });
// ...register the provider and set the head sampler as in Quick Start

await myFunction();

expect(exporter.getFinishedSpans().map((s) => s.name)).toContain('myFunction');
```

## Supported Runtimes

- ✅ Cloudflare Workers (use [autotel-cloudflare](../autotel-cloudflare))
- ✅ Vercel Edge Functions
- ✅ Netlify Edge Functions
- ✅ Deno Deploy
- ✅ AWS Lambda@Edge (with caveats)
- ✅ Any edge runtime with `fetch()` and `AsyncLocalStorage` support

## Configuration

### Service Configuration

```typescript
parseConfig({
  service: {
    name: 'my-edge-function',
    version: '1.0.0',
    namespace: 'production',
  },
});
```

### Exporter Configuration

```typescript
parseConfig({
  service: { name: 'my-edge-function' },
  exporter: {
    url: 'https://api.honeycomb.io/v1/traces',
    headers: {
      'x-honeycomb-team': process.env.HONEYCOMB_API_KEY,
    },
  },
});
```

### Dynamic Configuration

```typescript
import { createInitialiser } from 'autotel-edge';

// Configuration can be a function of the runtime env
const initialise = createInitialiser((env) => ({
  service: { name: env.SERVICE_NAME },
  exporter: { url: env.OTEL_ENDPOINT },
}));

const config = initialise(env, trigger); // a parsed config, same as parseConfig()
```

### Fetch Route Controls

Use fetch handler route controls to include/exclude paths and set per-route service names. Handler wrappers (such as `autotel-cloudflare`'s) read these; plain `trace()` does not. To apply them yourself, use `shouldInstrumentPath` and `getServiceForPath`.

```typescript
parseConfig({
  service: { name: 'edge-app' },
  exporter: { url: 'https://otlp.example.com/v1/traces' },
  handlers: {
    fetch: {
      include: ['/api/**'],
      exclude: ['/api/internal/**', '/health'],
      routes: {
        '/api/auth/**': { service: 'auth-service' },
        '/api/**': { service: 'api-service' },
      },
    },
  },
});
```

## API Reference

### Core Functions

#### `trace(fn)` / `trace(name, operation)`

`trace(fn)` wraps a reusable inferred-name function. `trace(name, operation)`
runs one operation immediately with an injected context.

```typescript
// Simple function
const handler = trace(async (request: Request) => {
  return new Response('OK');
});

// Reusable function with a stable name and options
const handler = instrument({
  key: 'custom-name',
  fn: async (request: Request) => new Response('OK'),
  attributesFromArgs: ([request]) => ({
    'http.request.method': request.method,
  }),
});

// One immediate named operation with context
const result = await trace('cache.refresh', async (ctx) => {
  ctx.setAttribute('cache.region', 'eu');
  return refreshCache();
});

// Factory pattern (for context access)
const handler = withTracing({ name: 'http.request' })(
  (ctx) => async (request: Request) => {
    ctx.setAttribute('custom', 'value');
    return new Response('OK');
  },
);
```

#### `span(options, fn)`

Create a named span for a code block.

```typescript
const result = await span(
  { name: 'database.query', attributes: { table: 'users' } },
  async (span) => {
    const data = await db.query('SELECT * FROM users');
    span.setAttribute('rows', data.length);
    return data;
  },
);
```

#### `parseConfig(config)` / `WorkerTracerProvider`

`parseConfig()` validates an `EdgeConfig` and builds its span processors;
`new WorkerTracerProvider(config.spanProcessors, resource).register()`
installs the global tracer. See [Quick Start](#basic-usage).

```typescript
const config = parseConfig({
  service: { name: 'my-app' },
  exporter: { url: '...' },
  sampling: { tailSampler: SamplingPresets.production() },
});
```

## Native tracing bridge

`trace()` / `span()` / `enterSpan()` can transparently emit _platform-native_
spans instead of going through autotel's OTLP exporter. A runtime adapter (e.g.
[autotel-cloudflare](../autotel-cloudflare), wrapping Cloudflare's
`tracing.enterSpan()`) installs a `NativeTracer` into the active context with
`withNativeTracer()`; the functional API reads it via `getActiveNativeTracer()`
and routes to it when present. autotel-edge never imports any runtime module.
The seam (`NativeTracer` / `NativeSpanHandle`, degradation adapters) only depends
on `@opentelemetry/api` and is tree-shaken away when unused.

This is what lets the _same_ instrumented code light up Cloudflare's native
trace waterfall in production and export over OTLP locally. Config:
`nativeTracing: 'auto' | 'on' | 'off'` (default `'auto'`). See
[docs/CLOUDFLARE-NATIVE-TRACING.md](../../docs/CLOUDFLARE-NATIVE-TRACING.md).

### Console signals

Handler wrappers patch `console` once (the original always runs) and record on
the active span, native or OTLP:

- `console.error(...)` → an exception event, status untouched (handled error).
  The Error argument if there is one, else the message (max 500 chars).
  `captureConsoleErrors: false` opts out.
- Logging in a loop → one `autotel.LogFlood` exception per invocation and
  template once a template passes `logFloodThreshold` (default `100`; `0`
  disables).

autotel's own `[autotel…]` messages are never counted or recorded.

## Bundle Size

- **Core:** ~20KB minified (~8KB gzipped)
- **With all entry points:** ~25KB minified (~10KB gzipped)
- **Tree-shakeable:** Import only what you need

## Vendor Packages

- **[autotel-cloudflare](../autotel-cloudflare)** - Cloudflare Workers (with KV, R2, D1, etc.)
- **autotel-vercel** - Coming soon
- **autotel-netlify** - Coming soon

## See also

- [autotel-cloudflare](../autotel-cloudflare): Cloudflare Workers wrappers + bindings (KV, R2, D1, DO)
- [autotel](../autotel): Node SDK with auto-instrumentation
- [autotel-drizzle](../autotel-drizzle): Drizzle ORM spans (Node only)

## License

Apache-2.0 © [Jag Reehal](https://github.com/jagreehal)

## Links

- [GitHub Repository](https://github.com/jagreehal/autotel)
- [Documentation](https://github.com/jagreehal/autotel#readme)
- [Issues](https://github.com/jagreehal/autotel/issues)
