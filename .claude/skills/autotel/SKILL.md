---
name: autotel
description: Use when instrumenting with trace/span/track, reviewing code for logging and observability patterns, converting console.log to wide events, adding structured errors, setting up canonical log lines, configuring init(), adding subscribers, or working in the autotel monorepo.
---

# Autotel

Philosophy: "Write once, observe everywhere" - instrument once, stream to any OTLP-compatible backend.

`trace()` wraps functions. `getRequestLogger()` accumulates context. `createStructuredError()` adds why/fix/link to errors. Canonical log lines emit one wide event per request automatically.

## When to Use

- Instrumenting functions with tracing
- Code uses `console.log` / `console.error` for observability
- Error handling lacks structured context (no why, fix, or link)
- Adding tracing to any Node.js or edge runtime handler
- Reviewing code for observability anti-patterns
- Setting up observability in Cloudflare Workers, Hono, or Next.js
- Working in the autotel monorepo

## Quick Reference

| Task                               | Reference                                               |
| ---------------------------------- | ------------------------------------------------------- |
| Convert console.log to wide events | [wide-events.md](references/wide-events.md)             |
| Add structured errors              | [structured-errors.md](references/structured-errors.md) |
| Accumulate request context         | [request-logger.md](references/request-logger.md)       |
| Review code for anti-patterns      | [code-review.md](references/code-review.md)             |
| Add attribute redaction            | (use `init({ attributeRedactor: 'default'               | 'strict' | 'pci-dss' })` or custom config) |
| Lock init from re-initialization   | (use `lockLogger()` in framework plugins)               |          |

## Tracing API

```typescript
import { trace, ctx, span } from 'autotel';

// trace(name, fn) wraps a reusable function under a stable span name
export const createUser = trace('user.create', async (data) => {
  // The ambient ctx reads the active span from anywhere inside a traced body
  ctx.setAttribute('user.id', data.id);
  return await db.users.create(data);
});

// trace(fn) infers the name from the function or const
export const getUser = trace(async (id) => {
  return await db.users.findById(id);
});

// Nested span
span('db.insert', async () => {
  await db.insert(record);
});
```

`ctx` is a live view of the active span, not a value captured at import time.
Read it inside a traced body and it answers from that span. With nothing traced

- an uninstrumented test run, or a plain `node server.js` - `ctx.traceId` reads
  `undefined` and the methods no-op, so instrumentation is never what throws.

Attribute values can be as rich as the data: an object, `Map`, `Set` or `Date`
is flattened to dot-notation keys, so `ctx.setAttribute('user', user)` records
`user.id`, `user.plan`. Never flatten by hand before the call.

`requestCtx` is the same ambient view aimed at the **request** span. Framework
instrumentation opens a span per middleware and per route handler, so context
describing the whole request - the authenticated user, the tenant, the plan -
set from a shared middleware belongs there rather than on a layer span that ends
at `next()`:

```typescript
import { ctx, requestCtx } from 'autotel';

app.use((req, _res, next) => {
  requestCtx.setAttributes({ user: req.user }); // on GET /users/:id
  ctx.setAttribute('auth.cache_hit', cached); // on the middleware's own span
  next();
});
```

`withTracing({ name })((ctx) => fn)` hands the context in as an argument
instead. Both forms are supported: prefer the ambient `ctx` in application
code, and the factory when a wrapper needs an explicit context handle.

### Recording Errors

**Default: throw, don't catch.** `trace()` records status, exception, and structured attributes when the wrapped function rejects.

```typescript
import { trace, createStructuredError } from 'autotel';

export const charge = trace('cart.charge', async (cart) => {
  if (!cart.items.length) {
    throw createStructuredError({
      message: 'Cart is empty',
      why: 'User submitted checkout with no items',
      fix: 'Validate cart on the client before submit',
      link: 'https://docs.example.com/errors/empty-cart',
    });
  }
  return await processCart(cart);
});
```

Fallbacks, in order:

1. **Attach call-site context, then rethrow**: `getRequestLogger(ctx).error(err, { step })`. Use when the rethrown error needs context only known at the catch site.
2. **Writing instrumentation/middleware that wraps user handlers**: `ctx.recordError(err)` from inside a `withTracing({})((ctx) => ...)` callback. Sets ERROR status, structured `error.*` attributes, and (during the back-compat window) records the exception. Accepts `unknown` so no `as Error` cast is needed in catch blocks. For code that doesn't have a `ctx` handle, use the standalone form `recordStructuredError(ctx, err)`.

```typescript
// Instrumentation wrapping a user handler. trace.run() is the immediate form:
// it runs now and hands the callback the span's ctx. trace(name, fn) returns a
// wrapper instead, and passes fn the caller's arguments, never a ctx.
return trace.run(name, async (ctx) => {
  try {
    return await userHandler(args);
  } catch (err) {
    ctx.recordError(err); // ergonomic replacement for ctx.recordException
    throw err;
  }
});
```

`ctx.recordException(...)` and `ctx.addEvent(...)` are intentionally hidden from the `TraceContext` type per OTEP 4430 (March 2026. Span Event API deprecation). The runtime methods exist for back-compat only; new code MUST go through `createStructuredError`, `ctx.recordError(err)` / `recordStructuredError(ctx, err)`, or the request logger.

### Request Logger

```typescript
import { trace, getRequestLogger } from 'autotel';

// getRequestLogger() with no args reads the active span
export const handleOrder = trace('order.handle', async (req) => {
  const log = getRequestLogger();
  log.set({ feature: 'checkout', tier: req.user.tier });

  const cart = await loadCart(req.cartId);
  log.set({ cart_items: cart.items.length, cart_total: cart.total });

  try {
    const payment = await processPayment(cart);
    log.set({ payment_method: payment.method });
  } catch (error) {
    // Fallback pattern: attach call-site context, then rethrow.
    // Default is to let the error propagate and let trace() record it.
    log.error(error, { step: 'payment' });
    throw error;
  }
});
```

### Event Tracking

```typescript
import { trace, ctx, getEventQueue } from 'autotel';

// Inside a traced body — use ctx.track for ergonomic, ctx-bound emission:
export const signup = trace('user.signup', async (data) => {
  ctx.track('user.signup', { userId: data.id, plan: data.plan });
  return await db.users.create(data);
});

// Outside trace() — use the standalone track():
import { track } from 'autotel';
track('user.signup', { userId: '123', plan: 'pro' });

// MUST flush before assertions or shutdown
await getEventQueue()?.flush();
```

### Experiments and Cohorts

```typescript
import { experiment, getRequestLogger, trace } from 'autotel';
import { bucket } from 'autotel/analysis';

export const checkout = trace('checkout', async (order) => {
  // Names the guess: stamps experiment.name / .variant / .expectation on the
  // active span and puts the first two in baggage, so child spans and the
  // services behind this one carry the same answer.
  experiment({
    name: 'checkout-cache',
    variant: useCache ? 'cached' : 'direct',
    expect: 'cached should cut p95 by 200ms',
  });

  // compareCohorts skips fields whose values never repeat, so bucket numbers
  // at instrumentation time. Non-finite values give 'unknown'.
  getRequestLogger().set({
    'payload.size_bucket': bucket(order.bytes, [1024, 65_536]),
  });

  return submitOrder(order);
});
```

`experiment()` is ambient: call it at any depth inside a traced body, and it
no-ops when nothing is being traced. Bare baggage keys need
`init({ baggage: { keys: ['experiment.name', 'experiment.variant'] } })`; `baggage: true` prefixes them. Devtools Compare then
offers the experiment's arms instead of asking the reader to know them.

### Correlation ID

```typescript
import { getOrCreateCorrelationId, runWithCorrelationId } from 'autotel';

const correlationId = getOrCreateCorrelationId();
runWithCorrelationId(incomingId, () => handleRequest());
```

## Framework Adapters

```typescript
// Cloudflare Workers
import { init, wrapModule, trace } from 'autotel-cloudflare';

const processOrder = trace(async (orderId: string, kv: KVNamespace) => {
  return await kv.get(orderId);
});

export default wrapModule(
  { service: { name: 'my-worker' } },
  {
    async fetch(_req, env) {
      return Response.json(await processOrder('123', env.ORDERS_KV));
    },
  },
);
```

```typescript
// Next.js
import { withAutotel, useLogger } from 'autotel-adapters/next';

export const POST = withAutotel(async (request) => {
  const log = useLogger(request);
  log.set({ feature: 'checkout' });
  return Response.json({ ok: true });
});
```

```typescript
// Next.js server action: withAutotel is for route handlers
import { withAutotelAction, useLogger } from 'autotel-adapters/next';

export const save = withAutotelAction('save', async (formData: FormData) => {
  useLogger().set({ 'item.id': formData.get('id') });
});
```

```typescript
// Hono (with autotel-hono middleware already creating spans)
import { useLogger } from 'autotel-adapters/hono';

app.get('/orders/:id', (c) => {
  const log = useLogger(c);
  log.set({ route: c.req.path });
  return c.json({ ok: true });
});
```

## Anti-Patterns to Detect

| Anti-Pattern                                                              | Fix                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `console.log('user created', userId)`                                     | `log.set({ user_id: userId })` inside `trace()`                                                                                                                                                                                              |
| `catch (e) { throw e }`                                                   | Delete the catch: `trace()` records errors automatically. Or `log.error(e, { step }); throw e` to attach call-site context                                                                                                                   |
| `catch (e) { res.json({ error: e.message }) }`                            | `parseError(e)` for consistent shape                                                                                                                                                                                                         |
| `throw new Error('Payment failed')`                                       | `createStructuredError({ message, why, fix, link })`                                                                                                                                                                                         |
| `ctx.recordException(err)` / `span.recordException(err)`                  | App code: throw `createStructuredError(...)`. Instrumentation: `ctx.recordError(err)` (or `recordStructuredError(ctx, err)` if you don't have a `ctx` handle). Span Event API is deprecated (OTEP 4430) and type-gated out of `TraceContext` |
| `ctx.addEvent('name', { ... })` / `span.addEvent(...)`                    | Discrete event inside `trace()`: `ctx.track('event.name', { ... })` (or standalone `track('event.name', { ... })` when there's no `ctx` handle). Wide-event attribute: `getRequestLogger(ctx).set({ ... })`                                  |
| `(ctx as any).recordException(err)` / `as unknown as { recordException }` | Don't bypass the type gate: use `recordStructuredError(ctx, err)` instead                                                                                                                                                                    |
| Manual `console.log` at start/end of function                             | `trace()` wrapper handles lifecycle                                                                                                                                                                                                          |
| Separate request ID generation                                            | `ctx.correlationId` provides automatic correlation                                                                                                                                                                                           |

## init() Configuration

### Signals: Traces, Metrics, Logs

When `endpoint` is set, traces and metrics are auto-configured by default. Logs are opt-in to avoid unexpected export and preserve OTel SDK `OTEL_LOGS_EXPORTER` handling:

```typescript
init({
  service: 'my-app',
  endpoint: 'http://localhost:4318',
  // traces: always on when endpoint is set
  // metrics: true by default (AUTOTEL_METRICS env var override)
  // logs: false by default — opt-in with logs: true (AUTOTEL_LOGS env var override)
  logs: true, // enable auto OTLP log export
});
```

Disable any signal explicitly:

```typescript
init({
  service: 'my-app',
  endpoint: 'http://localhost:4318',
  metrics: false, // disable auto OTLP metrics
  logs: false, // disable auto OTLP logs (already the default)
});
```

Custom `logRecordProcessors` are additive. They work alongside the auto-configured exporter:

```typescript
init({
  service: 'my-app',
  endpoint: 'http://localhost:4318',
  logRecordProcessors: [customProcessor], // added alongside auto-configured OTLP exporter
});
```

Protocol selection (`http` default, `grpc` optional) applies to all signals. gRPC exporters are optional peer deps.

### Logger Locking

Framework plugins can lock `init()` to prevent re-initialization:

```typescript
import { lockLogger, isLoggerLocked } from 'autotel';

lockLogger(); // After framework sets up instrumentation
isLoggerLocked(); // true
```

### Silent Mode

Suppress internal autotel logs while keeping exporters running:

```typescript
init({
  service: 'my-app',
  silent: true, // Suppress console output
  minLevel: 'warn', // Only log warnings/errors
});
```

### Attribute Redaction

Automatically redact PII from span attributes:

```typescript
init({
  service: 'my-app',
  attributeRedactor: 'default', // 'default' | 'strict' | 'pci-dss'
});
```

- `default`: Emails, phones, SSNs, credit cards (last 4), Bearer tokens, JWTs, sensitive keys
- `strict`: Plus IBANs, API keys in values
- `pci-dss`: Focused on payment card data

Custom:

```typescript
init({
  attributeRedactor: {
    keyPatterns: [/password/i, /secret/i],
    valuePatterns: [
      { name: 'customerId', pattern: /CUST-\d{8}/g, replacement: 'CUST-***' },
    ],
    builtins: ['email', 'creditCard'],
  },
});
```

### Sampling

Default: `AdaptiveSampler` with 10% baseline, 100% for errors and slow requests (>1s). Tail sampling via `TailSamplingSpanProcessor` defers the decision until span ends.

```typescript
import { AdaptiveSampler } from 'autotel';

init({
  service: 'my-app',
  endpoint: 'http://localhost:4318',
  sampler: new AdaptiveSampler({
    baselineSampleRate: 0.1, // 10% of normal requests (default)
    slowThresholdMs: 1000, // Requests > 1s are "slow" (default)
    alwaysSampleErrors: true, // Always trace errors (default)
    alwaysSampleSlow: true, // Always trace slow requests (default)
    linksBased: false, // Enable for event-driven architectures
  }),
});
```

The `Sampler` interface is simple: return `true` to trace, `false` to skip:

```typescript
const sampler: Sampler = {
  shouldSample({ operationName, args, links }) {
    return operationName.startsWith('critical.');
  },
};
```

### Canonical Log Lines

```typescript
init({
  service: 'my-app',
  canonicalLogLines: {
    enabled: true,
    rootSpansOnly: true,
    keep: [{ status: 500 }, { durationMs: 1000 }],
    pretty: true,
    drain: (event) => sendToAnalytics(event),
  },
});
```

## MUST / SHOULD / NEVER

### Init & Module Loading

- MUST: Keep `init()` synchronous
- MUST: Use `safeRequire`/`requireModule` from `./node-require` for dynamic deps
- NEVER: Use `await import()` for optional/lazy dependencies

### Tracing

- MUST: Use `trace()`, `span()`, `instrument()` to wrap business logic
- MUST: Reach the span through the ambient `ctx` import when setting attributes. It resolves the active span at property access, so it works at any depth inside a traced body
- SHOULD: Use `trace(name, fn)` for reusable business logic, and `withTracing({ name })((ctx) => fn)` only when a wrapper needs the context as an argument
- SHOULD: Let trace names infer from const/function names
- NEVER: Manually start/end spans for app logic (SDK glue only)

### Errors & Events

- MUST: Throw `createStructuredError({ message, why, fix, link })` instead of `new Error(...)` in app code: let `trace()` record it on span exit
- MUST: Use `ctx.recordError(err)` from instrumentation/middleware code that wraps user handlers (or `recordStructuredError(ctx, err)` if you don't have a `ctx` handle)
- SHOULD: Only catch errors when you need to attach call-site context, then `getRequestLogger(ctx).error(err, { step })` and rethrow
- SHOULD: Emit discrete events inside `trace()` with `ctx.track('event.name', { ... })` (or standalone `track('event.name', { ... })` outside `trace()`); emit wide-event attributes with `getRequestLogger(ctx).set({ ... })`
- NEVER: Call `ctx.recordException(err)` or `ctx.addEvent(...)`: Span Event API is deprecated (OTEP 4430, March 2026) and intentionally type-gated out of `TraceContext`
- NEVER: Cast `ctx as any` or `as unknown as { recordException }` to bypass the type gate

### Event Queue

- MUST: Call `getEventQueue()?.flush()` before assertions or shutdown
- MUST: Forward `options.autotel` in subscriber payloads (contains trace context)
- NEVER: Assert on event delivery without flush

### Tree-Shaking & Repository

- MUST: Use explicit `exports` in `package.json` for new entry points
- MUST: Ask before adding new dependencies or modifying build configs
- MUST: Create changeset for any package changes (`pnpm changeset`)
- NEVER: Add barrel re-exports that pull in unused code

## Package Layout

| Package                       | Role                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `autotel`                     | Node.js core: init, trace, span, track, event-queue, correlation-id                                                                  |
| `autotel-genai`               | GenAI/LLM instrumentation: `traceGenAI`, cost, metrics, events, semconv, ai-sdk bridge, and agent governance (`autotel-genai/agent`) |
| `autotel-edge`                | Edge runtime foundation (alternative to workers for vendor-agnostic edge)                                                            |
| `autotel-cloudflare`          | Cloudflare Workers implementation                                                                                                    |
| `autotel-adapters`            | Framework adapters (Next.js, Hono, Nitro)                                                                                            |
| `autotel-mcp-instrumentation` | MCP instrumentation                                                                                                                  |
| `autotel-webmcp`              | Browser WebMCP: traces tool registration and execution through the shared ModelContext                                               |
| `autotel-tanstack`            | TanStack Start                                                                                                                       |
| `autotel-subscribers`         | Event subscribers and the `EventSubscriber` base (Mixpanel, Amplitude, Segment, Slack, Loki, file, webhooks)                         |
| `autotel-posthog`             | Every PostHog surface: `joinPostHog()`, `posthogCompatibility()`, and `PostHogSubscriber` on `autotel-posthog/subscriber`            |
| `autotel-langfuse`            | Langfuse compatibility: `langfuseCompatibility()`, `langfuseScores()`, `langfuseMedia()`                                             |
| `autotel-bedrock`             | Amazon Bedrock: `bedrockCompatibility()` enricher, `bedrockProviderAttributes` (stop reason, guardrails)                             |
| `autotel-schema`              | Telemetry surface as a typed, versioned contract: declare, validate, diff for breaking changes                                       |
| `autotel-agents`              | Coding-agent observability: turns Claude Code / opencode / Codex signals into a session model                                        |
| `autotel-devtools`            | Local devtools: traces, logs, issues (status, automations, source maps)                                                              |
| `autotel-web`                 | Browser SDK: trace propagation, browser spans, and the RUM signals a backend cannot derive for itself                                |
| `autotel-playwright`          | Playwright fixture (one span per test) and `withBrowserSession()` for browser sessions outside tests                                 |

Each package has a `CLAUDE.md` for local conventions.

## Semantic Helpers

```typescript
import { traceDB, traceHTTP, traceMessaging } from 'autotel/semantic-helpers';
import { traceGenAI, recordGenAiUsage } from 'autotel-genai/trace';

// GenAI helpers live in the autotel-genai package (not core autotel)
export const generateText = traceGenAI({
  model: 'gpt-4-turbo',
  operation: 'chat',
  provider: 'openai',
})((ctx) => async (prompt) => {
  const response = await openai.chat.completions.create({/* ... */});
  recordGenAiUsage(ctx, 'gpt-4-turbo', {
    inputTokens: response.usage.prompt_tokens,
    outputTokens: response.usage.completion_tokens,
  });
});

export const getUser = traceDB({
  system: 'postgresql',
  operation: 'SELECT',
  collection: 'users',
})((ctx) => async (userId) => {
  /* ... */
});
```

## Type-Safe Attributes

```typescript
import { attrs, setUser, safeSetAttributes } from 'autotel/attributes';

ctx.setAttributes(attrs.user.id('user-123'));
setUser(ctx, { id: '123', email: 'user@example.com' });
safeSetAttributes(ctx, attrs.user.data({ email: 'pii@example.com' }), {
  guardrails: { pii: 'hash' },
});
```

## Producer/Consumer Pattern

```typescript
import { propagation } from '@opentelemetry/api';
import { traceProducer, traceConsumer } from 'autotel/messaging';

export const publish = traceProducer({
  system: 'kafka',
  destination: 'user-events',
  messageIdFrom: (args) => args[0].id,
})((ctx) => async (event) => {
  const headers = ctx.getTraceHeaders();
  await producer.send({ messages: [{ value: event, headers }] });
});

// A producer with `propagateBaggage: true` sends baggage in
// `ctx.getAllPropagationHeaders()`; `extractBaggage: true` runs this handler under it.
export const handle = traceConsumer({
  system: 'kafka',
  destination: 'user-events',
  headersFrom: 'headers',
  extractBaggage: true,
})((ctx) => async (message) => {
  const tenant = propagation.getActiveBaggage()?.getEntry('tenant.id')?.value;
});
```

## Quick Commands

```bash
pnpm build      # Build all packages
pnpm test       # Run all tests
pnpm lint       # Lint
pnpm quality    # build + lint + format + type-check + test
pnpm changeset  # Create changeset for release
```

## Testing

- Unit tests: `*.test.ts` / Integration tests: `*.integration.test.ts`
- MUST flush before assertions: `await getEventQueue()?.flush();`
- Use `SubscriberTestHarness` for subscriber tests

## Loading Reference Files

- Building error handling? Load [structured-errors.md](references/structured-errors.md)
- Adding request logging? Load [request-logger.md](references/request-logger.md)
- Setting up wide events or querying? Load [wide-events.md](references/wide-events.md)
- Reviewing existing code? Load [code-review.md](references/code-review.md)

## Advanced Features

See `docs/ADVANCED.md` for deterministic trace IDs, metadata flattening, isolated tracer providers, safe baggage propagation, and workflow/saga tracing.
