# autotel-vitest

`autotel-vitest` gives each Vitest test a parent OpenTelemetry span, so all `autotel` instrumented calls made during that test become child spans.

## How test and server appear as one trace

When you test an API over HTTP, the test runs in the **Vitest worker process** and the server runs in another process. Use `injectTraceContext()` from `autotel/http` so the request carries a `traceparent` header. Your server uses `extractTraceContext()` and creates its spans in that context, so **the same trace ID** is used on both sides. In your OTLP backend, look up the test’s trace ID to see the full trace: test span and all server spans (HTTP, handlers, `db.userId`, etc.). When you test in-process (no HTTP), all code runs in the same process and the fixture’s context automatically links test and handler spans in one trace.

```mermaid
sequenceDiagram
  participant Test as Test process
  participant Server as Server process
  participant OTLP as OTLP backend

  Note over Test: One span per test (trace ID = X)
  Test->>Server: fetch() with traceparent (injectTraceContext)
  Note over Server: extractTraceContext()<br/>HTTP span + child spans
  Test->>OTLP: Export spans (trace X)
  Server->>OTLP: Export spans (trace X)
  Note over OTLP: One trace = test + API
```

## Install

Install `autotel-vitest`, `autotel`, and `vitest`:

```bash
# pnpm
pnpm add -D vitest
pnpm add autotel autotel-vitest

# npm
npm install --save-dev vitest
npm install autotel autotel-vitest

# yarn
yarn add --dev vitest
yarn add autotel autotel-vitest
```

## Quick Start

### 1. Initialize autotel in a setup file

```ts
// vitest.setup.ts
import { init } from 'autotel';
import { SimpleSpanProcessor } from 'autotel/processors';
import { otelTestCollector } from 'autotel-vitest';

init({
  service: 'unit-tests',
  spanProcessors: [new SimpleSpanProcessor({ exporter: otelTestCollector })],
});
```

Two details matter here:

- **`setupFiles`, not `globalSetup`.** Spans are created in the worker that runs
  the test, and worker module state is not shared with the main process where
  `globalSetup` runs.
- **Pass `otelTestCollector` to `init`.** OpenTelemetry SDK 2.x removed
  `addSpanProcessor`, so a processor can only be registered when the provider is
  built. This is the collector the fixture drains after each test.

### 2. Register the setup file in Vitest config

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
  },
});
```

### 3. Import `test` from `autotel-vitest`

```ts
import { test, expect } from 'autotel-vitest';

test('creates user', async () => {
  await userService.createUser({ email: 'test@example.com' });
  expect(true).toBe(true);
});
```

The fixture is `auto: true`, so every test gets a parent span automatically.

### Or: change no test file

List `autotel-vitest/setup` after your own setup file and every test gets the
same span through Vitest's `aroundEach`, with tests still importing `test` from
`vitest`:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts', 'autotel-vitest/setup'],
  },
});
```

Use one or the other: with both, every test gets two spans.

## What You Get

- One span per test named `test:${task.name}`
- Span attributes: `test.name`, `test.file`, `test.suite`
- If a test fails, the span is marked as error and records the test's errors
- Any `trace()` / `span()` calls in the test flow become children of the active test span
- An `otel-trace` annotation on every test, holding the trace URL (from `OTEL_TRACE_URL_TEMPLATE`) or the raw trace id, so reporters — including the browser trace view's step list — link back to the trace
- The test's spans on `task.meta.otelSpans`, which
  [executable-stories](https://github.com/jagreehal/executable-stories) renders
  as a trace waterfall in its report with no extra wiring

## Asserting across services

Check what your system did with a message: which service sent it, which one
handled it, and how many times.

Install [`autotel-devtools`](https://www.npmjs.com/package/autotel-devtools) with
`pnpm add -D autotel-devtools`, run it as the receiver, and point your services'
OTLP exporter at it. Your services can use any OpenTelemetry SDK.

```ts
import { test, expect, getTraceContext } from 'autotel-vitest';
import 'autotel-vitest/matchers';
import { injectTraceContext } from 'autotel/http';
import { waitForDistributedTrace } from 'autotel-devtools/testing';

test('an order is billed once', async () => {
  await fetch(`${API}/orders`, {
    method: 'POST',
    headers: injectTraceContext(),
    body,
  });

  const trace = await waitForDistributedTrace(getTraceContext()!.traceId, {
    until: 'receipt.send',
  });
  expect(trace).toHavePublished('orders', { times: 1 });
  expect(trace).toHaveConsumed('orders', { service: 'billing', times: 1 });
});
```

`waitForDistributedTrace` waits for the `until` span, then for `settleMs` (1000)
with no new span. It throws at `timeoutMs` (10000) if the trace is still growing.
The result includes work a consumer did in its own trace, when the consumer links
to the producer.

| Matcher                                                     | Passes when                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `toHavePublished(target, { service?, times? })`             | a service sent a message to `target`. A send counts when it and the helper around it succeed            |
| `toHaveConsumed(target, { service?, times? })`              | a service processed a message from `target`. A redelivery counts again; a batch in one span counts once |
| `toHaveReceivedRequest({ method, route, status, service })` | an HTTP server span matches each field you give                                                         |
| `toConformTo(scenario)`                                     | the trace satisfies an [`autotel-schema`](https://www.npmjs.com/package/autotel-schema) scenario        |

`target` is a queue, topic, exchange or routing key. For EventBridge, where the
consumer isn't told the bus, pass the attributes to match:
`{ 'aws.eventbridge.detail_type': 'OrderSettled' }`.

- **Export often in tests.** Set `OTEL_BSP_SCHEDULE_DELAY=100` on the services
  under test, so their spans arrive within `settleMs`.
- **Set `settleMs` above your slowest export route.** Lambda logs reach
  CloudWatch about every 9 seconds, so use 15 seconds for spans you read from
  there.
- **Wait for a linked span in batch consumers.** KafkaJS `eachBatch` runs your
  handler beside the per-message spans, so pass one of those as `until`.
- **Raise `AUTOTEL_MAX_TRACE_COUNT` on a busy receiver.** It keeps the 100 most
  recently updated traces by default.

[`example-async-testing`](https://github.com/jagreehal/autotel/tree/main/apps/example-async-testing)
runs these matchers against an API, SQS, a worker, EventBridge and a Lambda.

## With Vitest's own OpenTelemetry support

Vitest's `experimental.openTelemetry` records a whole run in one trace: startup,
imports, hooks and tests. Add `autotel-vitest` and each test gets its own trace,
linked to Vitest's span for that test.

Configure OpenTelemetry once, in the file `sdkPath` names, in place of the
`init()` setup file. Import the collector from `autotel-vitest/collector`:

```js
// otel.js
import { init, shutdown } from 'autotel';
import { SimpleSpanProcessor } from 'autotel/processors';
import { otelTestCollector } from 'autotel-vitest/collector';

init({
  service: 'unit-tests',
  spanProcessors: [new SimpleSpanProcessor({ exporter: otelTestCollector })],
});

export default { shutdown };
```

If that SDK instruments `fetch`, leave out `injectTraceContext()`. The
instrumentation sends the test's trace for you.

## Optional: Reporter (runner-side spans)

Use the reporter when you also want runner-process spans for test/suite timing.
The reporter runs in the Vitest **main process**, so the `init()` in
`setupFiles` (which runs in workers) does not reach it. Give it its own `init()`
in a `globalSetup` file:

```ts
// globalSetup.ts (main process: tracer provider for the reporter)
import { init, shutdown } from 'autotel';

export default function setup() {
  init({ service: 'unit-tests-runner', endpoint: 'http://localhost:4318' });
  return async () => {
    await shutdown(); // flush reporter spans before the process exits
  };
}
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'], // workers: fixture spans
    globalSetup: './globalSetup.ts', // main process: reporter spans
    reporters: ['default', 'autotel-vitest/reporter'],
  },
});
```

Without the `globalSetup` init, the reporter's `getTracer()` gets a no-op
tracer and its spans go nowhere; the fixture's worker spans are unaffected.

Reporter spans:

- test span: `test:${name}` (attributes `test.name`, `test.fullName`, `test.file`)
- suite span: `suite:${name}` (attributes `suite.name`, `suite.file`)

Each is its own root span: reporter test spans are not children of suite spans,
and they have a different trace ID from the fixture's worker-side test span.

In browser mode, Vitest exposes a recorded Playwright trace to reporters as an
annotation attachment; the reporter copies its path onto the test span as
`test.trace.path`, so a failed span leads straight to the replay.

## Testing Utilities

`autotel-vitest` re-exports helpers from `autotel/testing`:

- `createTraceCollector`
- `assertTraceCreated`
- `assertTraceSucceeded`
- `assertTraceFailed`
- `assertNoErrors`
- `assertTraceDuration`
- `waitForTrace`
- `getTraceDuration`
- `createMockLogger`

Example:

```ts
import { test, createTraceCollector, assertTraceCreated } from 'autotel-vitest';

test('traces user creation', async () => {
  const collector = createTraceCollector();
  await userService.createUser({ email: 'test@example.com' });
  assertTraceCreated(collector, 'user.createUser');
});
```

## Packages imported with `import` are not auto-instrumented

`trace()`, `span()` and anything instrumented through a global hook (Prisma,
for one) join the test span. A package that auto-instrumentation patches when
it is loaded (pino, for one) is patched under Vitest only when it is loaded
with `require`, even with `--import autotel/register` in the worker's
`execArgv`.

Vitest imports an external package by its absolute file path
(`import('/…/node_modules/pino/pino.js')`), and import-in-the-middle only
patches a package's entry point when the import specifier names the package.
`require('pino')` goes through require-in-the-middle, which has no such check.

Until that changes, alias the package to a shim that `require`s it:

```ts
// test/pino.ts
import { createRequire } from 'node:module';

const pino = createRequire(import.meta.url)('pino');
export default pino;
```

```ts
// vitest.config.ts
export default defineConfig({
  resolve: {
    // A regex, not the string 'pino': a string alias also rewrites
    // 'pino/file' and every other subpath.
    alias: [
      {
        find: /^pino$/,
        replacement: new URL('./test/pino.ts', import.meta.url).pathname,
      },
    ],
  },
});
```

Re-export the named exports your code uses alongside the default.

## Troubleshooting

- No spans exported: verify `init()` runs in a `setupFiles` entry, not `globalSetup`, and that it is passed a processor wrapping `otelTestCollector`.
- No child spans under test span: ensure your test imports `test` from `autotel-vitest`, not `vitest`, or that `autotel-vitest/setup` is in `setupFiles`.
- Logs or spans from one library missing their trace: see [Packages imported with `import` are not auto-instrumented](#packages-imported-with-import-are-not-auto-instrumented).
- `[autotel-vitest] Could not flush test spans`: an exporter is configured but no collector acknowledged the export. Tests still pass or fail on their own. The warning is printed once, and the worker stops flushing after it, so a missing collector costs one flush timeout rather than one per test. Spans are still attached to `task.meta.otelSpans`.
- Reporter not running: ensure `reporters` includes `'autotel-vitest/reporter'`.
- Reporter spans missing: the reporter needs `init()` in a `globalSetup` file (main process); `setupFiles` only configures workers.
- `task.meta.otelSpans` empty: a span is only in the collector after it is exported, which is asynchronous. The fixture flushes before it drains; if you read spans inside the test body, `await flush()` first.

## API

- `test`: extended Vitest `test` with auto per-test span fixture
- `autotel-vitest/setup`: the same span for every test through `aroundEach`; list it in `setupFiles` instead of importing `test`
- `autotel-vitest/matchers`: registers `toHavePublished`, `toHaveConsumed`, `toHaveReceivedRequest` and `toConformTo`
- `autotel-vitest/collector`: `otelTestCollector` on its own, for Vitest's `sdkPath` file
- `otelTestCollector`: the collector the fixture drains onto `task.meta.otelSpans`; pass it to `init()` (see Quick Start)
- `expect`, `describe`, `beforeEach`, `afterEach`, `beforeAll`, `afterAll`: re-exported from `vitest`
- `autotel/testing` helpers listed above: re-exported from this package
