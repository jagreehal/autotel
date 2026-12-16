# autotel-playwright

Playwright fixture that gives each test an OpenTelemetry span and injects W3C trace context into HTTP requests to your API so **test → API** appears as one trace in your OTLP backend.

## How test and server appear as one trace

The test runs in the **Playwright worker process**; your API runs in another process (or on another host). The fixture injects a `traceparent` header into every request from `page` or `requestWithTrace` to your API. Your server uses `extractTraceContext()` (e.g. from `autotel/http`) and creates its spans in that context, so **the same trace ID** is used on both sides. In your OTLP backend, look up the test’s trace ID to see the full trace: test span, step spans, and all server spans (HTTP, handlers, `db.userId`, etc.).

```mermaid
sequenceDiagram
  participant Test as Test process
  participant Server as Server process
  participant OTLP as OTLP backend

  Note over Test: One span per test (trace ID = X)
  Test->>Server: Request with traceparent header
  Note over Server: extractTraceContext()<br/>HTTP span + child spans
  Test->>OTLP: Export spans (trace X)
  Server->>OTLP: Export spans (trace X)
  Note over OTLP: One trace = test + API
```

## Install

```bash
pnpm add autotel autotel-playwright
```

Peer dependency: `@playwright/test`.

## Setup

### 1. Init autotel (globalSetup)

```ts
// globalSetup.ts
import { createGlobalSetup } from 'autotel-playwright';

export default createGlobalSetup({
  service: 'e2e-tests',
  endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
});
```

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  globalSetup: './globalSetup.ts',
  // ...
});
```

Playwright runs `globalSetup` in the runner process and creates the fixture's
spans in worker processes. `createGlobalSetup()` initializes the runner for the
reporter and hands its plain-data options to each worker through `process.env`:
`service`, `endpoint`, `headers`, `protocol`, `resourceAttributes`, `version`,
`environment`, `sampling`, `metrics`, `logs`, `debug`, `captureConsoleErrors`,
`flushOnExit`, `shutdownTimeoutMs`, `traceContextFromEnv`, `silent` and
`minLevel`. The fixture calls `init()` with them once per worker. Workers skip
the runner's default `debug: true`, so your test output stays readable.

For span processors, samplers or any other object, call `init()` in a module
your specs import. The fixture keeps the provider it finds:

```ts
// e2e/otel.ts: specs import test from here
import { init } from 'autotel';

init({ service: 'e2e-tests', spanProcessors: [/* ... */] });

export { test, expect } from 'autotel-playwright';
```

A plain `init()` in your own globalSetup file reaches the runner only, and the
fixture prints a warning in each worker that has no provider. Each worker
flushes its spans when it ends.

### 2. API base URL

Set one or both env vars so the fixture injects trace headers only into requests to your API:

- `API_BASE_URL` - e.g. `http://localhost:3000`
- `AUTOTEL_PLAYWRIGHT_API_ORIGIN` - same idea

If neither is set, tests still run; no route is added and no headers are injected.

### 3. Use the fixture in specs

**Browser (page):** requests made by the page to your API get trace context via the `page` fixture.

```ts
import { test, expect } from 'autotel-playwright';

test('health check', async ({ page }) => {
  await page.goto(process.env.API_BASE_URL + '/health');
  // Request to API_BASE_URL will include traceparent/tracestate and x-test-name
});
```

**Node (request):** use the `requestWithTrace` fixture for API calls from the test process (e.g. `request.get()`, `request.post()`). Same trace context is injected so test → API stays one trace.

```ts
test('api health from Node', async ({ requestWithTrace }) => {
  const res = await requestWithTrace.get(process.env.API_BASE_URL + '/health');
  expect(res.ok()).toBeTruthy();
});
```

**Step spans:** use the `step()` helper inside a test to create a child span for a logical step. Steps appear under the test span in the same trace.

```ts
import { test, expect, step } from 'autotel-playwright';

test('user flow', async ({ page }) => {
  await step('login', async () => {
    await page.fill('#email', 'user@example.com');
    await page.click('button[type=submit]');
  });
  await step('open dashboard', async () => {
    await page.goto('/dashboard');
  });
});
```

## Behaviour

- One span per test: name `e2e:${testInfo.title}`, attributes `test.title`, `test.file`, `test.line`, `test.project`.
- **page:** For every request whose URL matches the configured API base origin, the fixture adds W3C trace context and `x-test-name` to the request headers (via `page.route`).
- **requestWithTrace:** Same headers are merged into requests made with the wrapped `request` fixture (get/post/put/patch/delete/head/fetch) when the URL matches the API base.
- **Browser activity:** every request the page makes (document, scripts, images, fetches) becomes a CLIENT span under the test span, timed from Playwright's request timing, with `http.request.method`, `url.full`, `http.response.status_code` and `playwright.resource_type`. A failed request or a 4xx/5xx response marks its span as an error. Console errors and warnings become `browser.console` log records, and an uncaught page error an `exception` log record, emitted through the Logs API and correlated to the test span. The test gets an `otel-logs` annotation with the same records. `test.use({ otelBrowserSpans: false })` turns it off.
- **step(name, fn):** Runs `fn` as a child span `step:${name}` under the test span. If `fn` throws, the span is marked as error with `recordException` before re-throwing. Playwright runs the test body outside the fixture's context, so a step with no active span is parented on the test's span.
- Every test gets an `otel-trace` annotation holding the trace URL (from `OTEL_TRACE_URL_TEMPLATE`) or the raw trace id, and an `otel-trace-id` annotation with the bare id for reporters that join a test to its trace.
- The test's spans are drained into an `otel-spans` annotation when it ends. Spans this package starts (test, steps, browser) are always included; spans from your own code in the worker are included when the collector can attach to the provider.
- The reporter puts Playwright's own artefacts on the test span: `test.trace.path`, `test.video.path`, `test.screenshot.path`. Find the failed span in your backend, then `npx playwright show-trace <test.trace.path>` (or drop it on [trace.playwright.dev](https://trace.playwright.dev)) to replay it.
- Optional per-test attributes: use annotations with type `autotel.attribute` and description `key=value` or semicolon-delimited `key1=value1;key2=value2` (see `AUTOTEL_ATTRIBUTE_ANNOTATION`).

## API

- **`test`** - Extended Playwright `test` with `page` (browser, trace context on matching requests) and `requestWithTrace` (Node APIRequestContext with trace context on matching URLs).
- **`step(name, fn)`** - Runs the async function as a named step; creates a child span so the trace shows test → step → … .
- **`expect`** - Re-exported from `@playwright/test`.
- **`createGlobalSetup(opts?)`** - Returns an async function for `globalSetup` that calls `autotel.init(opts)` in the runner and passes the plain-data options on to the workers.
- **`AUTOTEL_ATTRIBUTE_ANNOTATION`** - Annotation type string for custom span attributes (`key=value` in description).
- **`withBrowserSession(context, run, options?)`** (`autotel-playwright/session`) - Runs `run` inside a `browser.session` span that records the session's CPU, heap, network bytes, pages and console errors. See [Browser sessions outside tests](#browser-sessions-outside-tests).
- **`BROWSER_SESSION_ATTRIBUTES`** (`autotel-playwright/session`) - The attribute names that span carries.

### Optional: reporter (test + step spans from runner)

For test/step timing and hierarchy in OTLP from the **runner process** (separate from the worker's fixture spans), add the OTel reporter. You still need `init()` in globalSetup so reporter spans are exported.

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [['list'], ['autotel-playwright/reporter']],
  globalSetup: './globalSetup.ts', // must call init()
});
```

Reporter creates one span per test (`e2e:${title}`) and one per step (`step:${title}`) as children. For a single trace that includes **test → API** (worker), use the fixture only; the reporter adds a parallel view from the runner.

## Browser sessions outside tests

`withBrowserSession()` puts a span around a whole browser session and records
what the session cost. It takes a Playwright `BrowserContext`, so it works for
agents and scrapers driving a browser in production, not only for tests.

```ts
import { chromium } from 'playwright';
import { init } from 'autotel';
import { withBrowserSession } from 'autotel-playwright/session';

init({ service: 'browser-agent' });

const context = await (await chromium.launch()).newContext();

await withBrowserSession(context, async ({ sessionId }) => {
  const page = await context.newPage();
  await page.goto('https://example.com');
  // Anything started in here joins the session's trace, including work whose
  // RPC or HTTP calls carry W3C trace context.
});
```

One `browser.session` span per session, carrying:

| attribute                        | what it answers                                         |
| -------------------------------- | ------------------------------------------------------- |
| `session.id`                     | your id, or the span id when you pass none              |
| `browser.session.cpu.time`       | seconds of browser CPU, summed over the session's pages |
| `browser.session.memory.usage`   | peak JS heap in bytes                                   |
| `browser.session.network.io`     | bytes on the wire, headers and bodies, both directions  |
| `browser.session.pages`          | pages the session opened                                |
| `browser.session.console.errors` | console errors plus uncaught page exceptions            |

Console output arrives as `browser.console` span events (`error` and `warning`
by default, `consoleLevels` to widen), and every uncaught page exception is
recorded on the span. CPU and heap come from CDP and so are Chromium-only;
network, console and timing work on every browser Playwright drives.

```ts
await withBrowserSession(context, run, {
  sessionId: myWorkflowId,
  consoleLevels: ['error', 'warning', 'info'],
  attributes: { 'workflow.name': 'checkout-audit' },
});
```

Pair it with `context.tracing.start({ screenshots: true, snapshots: true })` and
pass the trace path in `attributes` when you want a replay to open from the span
at [trace.playwright.dev](https://trace.playwright.dev).

## Configuration and troubleshooting

### API base URL with a path

When `API_BASE_URL` or `AUTOTEL_PLAYWRIGHT_API_ORIGIN` includes a path (e.g. `http://localhost:3000/api`), only requests whose path **starts with** that path receive trace headers. Same-origin requests to other paths (e.g. `http://localhost:3000/health`) do **not** get headers, so trace context is not leaked to unrelated endpoints.

### globalSetup must be a string

Playwright expects `globalSetup` to be a **path string** (e.g. `'./globalSetup.ts'`), not a function. Export `createGlobalSetup(...)` as that file's default.

### Server spans missing from e2e traces

Playwright stops its `webServer` with SIGKILL when the run ends, and a server
that batches spans (the OpenTelemetry default exports every 5 seconds) loses its
last batch with the process: often every server span of a short run. Shorten the
batch delay in the server's environment:

```ts
webServer: {
  command: 'pnpm dev',
  url: 'http://localhost:3000',
  env: { OTEL_BSP_SCHEDULE_DELAY: '100' },
},
```

`gracefulShutdown: { signal: 'SIGTERM' }` does not help a dev server that exits
on SIGTERM without closing, as Vite's does.

### PostHog events never arrive from a test

`posthog-js` drops every event from an automated browser: Playwright sets `navigator.webdriver`, and PostHog's bot filter reads it. A spec that asserts on `$pageview` or a `capture()` reaching PostHog sees nothing, while the trace side of an `autotel-posthog` join works as usual. Switch the filter off for the test, either in the app under a test flag or from the spec:

```typescript
await page.evaluate(() => {
  window.posthog?.set_config({ opt_out_useragent_filter: true });
});
```

`autotel-web` spans are unaffected: they are exported by autotel, not by PostHog.

### Fixture spans vs reporter spans

- **Fixture** (worker): test span and `step()` spans run in the worker; requests to your API get trace context, so one trace = test → API. `createGlobalSetup()` initializes each worker from its options; `init()` in a module your specs import does too (see Setup).
- **Reporter** (runner): test and step spans from `onTestBegin` / `onStepBegin` run in the runner. Call `init()` in globalSetup so the runner exports reporter spans. Use Playwright’s `test.step()` to get step spans from the reporter.
