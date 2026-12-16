---
name: autotel-playwright
description: >
  Use this skill when linking Playwright e2e tests to server-side traces — the fixture and reporter that create one OTel span per test, record browser requests as CLIENT spans, emit console and page-error logs, and inject W3C trace context into API requests.
---

# autotel-playwright

Playwright fixture that creates one OTel span per e2e test, records what the browser did under that span, and propagates W3C trace context (`traceparent`) into API requests. Test runs and server-side spans appear as one connected trace.

Two independent features ship in this package:

- **Test fixture** (`autotel-playwright`): worker-side; spans follow each test, browser requests become CLIENT spans, console errors and page exceptions become log records, headers are injected per request.
- **OTel Reporter** (`autotel-playwright/reporter`): runner-side; creates spans for tests and steps from the Playwright runner process.

## Setup

### 1. Global setup

```ts
// globalSetup.ts
import { createGlobalSetup } from 'autotel-playwright';

export default createGlobalSetup({
  service: 'e2e-tests',
  endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
});
```

`globalSetup` runs in the runner, and the fixture creates spans in the workers. `createGlobalSetup` inits the runner and hands its plain-data options (`service`, `endpoint`, `headers`, `protocol`, `resourceAttributes`, `version`, `environment`, `sampling`, `metrics`, `logs`, `debug` and a few lifecycle flags) to each worker through `process.env`. The fixture calls `init()` with them once per worker and flushes when the worker ends. For span processors or samplers, call `init()` in a module the specs import (`e2e/otel.ts` that re-exports `test`); the fixture keeps that provider.

### 2. Playwright config

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  globalSetup: './globalSetup.ts',
  // Optional: runner-side span reporter
  reporter: [['list'], ['autotel-playwright/reporter']],
  use: {
    baseURL: 'http://localhost:3000',
  },
});
```

Set env vars so trace headers are injected only to your API:

```bash
API_BASE_URL=http://localhost:3000/api
# or for a non-/api origin:
AUTOTEL_PLAYWRIGHT_API_ORIGIN=http://localhost:3000
```

### 3. Tests

```ts
// Replace @playwright/test with autotel-playwright
import { test, expect } from 'autotel-playwright';

test('checks health', async ({ page }) => {
  // page requests to API_BASE_URL automatically get traceparent headers
  await page.goto('http://localhost:3000/health');
  await expect(page).toHaveTitle(/Health/);
});

test('api health', async ({ requestWithTrace }) => {
  // requestWithTrace injects traceparent on matching URLs
  const res = await requestWithTrace.get('http://localhost:3000/api/health');
  expect(res.ok()).toBeTruthy();
});
```

## Configuration / Core Patterns

### Fixtures

| Fixture            | Type                | Description                                                                               |
| ------------------ | ------------------- | ----------------------------------------------------------------------------------------- |
| `page`             | `Page`              | Standard Playwright `Page`; auto-injects trace headers for routes matching `API_BASE_URL` |
| `requestWithTrace` | `APIRequestContext` | Wraps `request`; injects `traceparent` + `x-test-name` on all matching URLs               |
| `_otelTestSpan`    | internal            | Creates and manages the root test span; do not use directly                               |

### Browser activity

On by default. Each `http(s)` request the page makes becomes a CLIENT child span under the test (Playwright request timing, method, URL, status, `playwright.resource_type`). Failed and 4xx/5xx requests mark the span as error. Console errors and warnings, and uncaught page errors, become Logs API records correlated to the test span; the test gets an `otel-logs` annotation with them.

```ts
test.use({ otelBrowserSpans: false }); // opt out for a file or project
```

Annotations on every test: `otel-trace` (URL or id), `otel-trace-id` (bare id), `otel-spans` (test, steps, browser), `otel-logs` when browser logging ran.

### Named steps as child spans

Use `step()` to create child spans under the test span for granular timing:

```ts
import { test, step, expect } from 'autotel-playwright';

test('user flow', async ({ page }) => {
  await step('login', async () => {
    await page.fill('[name=email]', 'user@example.com');
    await page.click('button[type=submit]');
  });

  await step('navigate to dashboard', async () => {
    await page.goto('/dashboard');
  });
});
```

### Custom span attributes via annotations

Add arbitrary attributes to the test span without touching the span directly:

```ts
test('tagged test', async ({ page }) => {
  test.info().annotations.push({
    type: 'autotel.attribute',
    description: 'feature=checkout;env=staging',
  });
  // attributes are set on the root test span
});
```

Multiple key=value pairs are separated by `;`. The format is `key=value;key2=value2`.

### Linking a test run to its trace, and back

Every test is annotated with type `otel-trace`, carrying the trace URL resolved
from `OTEL_TRACE_URL_TEMPLATE` or the raw trace id, so the HTML report points at
the backend trace for that test.

The reporter carries Playwright's own artefacts the other way, onto the test
span: `test.trace.path`, `test.video.path`, `test.screenshot.path`. Find the
failed span in the backend, then replay the run that produced it:

```bash
npx playwright show-trace <test.trace.path>
```

### Server-side span assertions with `createTestSpansClient`

Pairs with `createTestSpansHandlers()` from `autotel-tanstack/testing` to assert what spans the server actually created:

```ts
import { test, createTestSpansClient, expect } from 'autotel-playwright';

const spansClient = createTestSpansClient('http://localhost:3100');

test('server function is traced', async ({ page, request }) => {
  await spansClient.clearSpans(request);

  await page.goto('/');
  await page.click('button#send');

  const spans = await spansClient.getSpans(request);
  expect(spans.find((s) => s.name === 'sendMoney.handler')).toBeDefined();
});
```

### OTel Reporter (runner-side)

The reporter at `autotel-playwright/reporter` creates spans in the runner process. Useful when you want test hierarchy in OTLP from outside the worker:

```ts
// playwright.config.ts
reporter: [['list'], ['autotel-playwright/reporter']],
```

This is separate from the fixture. Both can be used together: fixture spans flow through the worker; reporter spans flow from the runner. They are independent traces.

### Trace context helpers

```ts
import {
  getTraceContext,
  resolveTraceUrl,
  isTracing,
} from 'autotel-playwright';

test('logs trace link', async ({ page }) => {
  if (isTracing()) {
    const ctx = getTraceContext();
    console.log('Trace:', resolveTraceUrl(ctx));
  }
});
```

## Common Mistakes

### HIGH: `init()` in your own globalSetup instead of `createGlobalSetup`

`globalSetup` runs in the runner process; the fixture's spans live in the workers. A plain `init()` there initializes only the runner, so every test reports an all-zero `otel-trace-id`, no `otel-spans`, and nothing is exported. The fixture prints a warning in each worker that has no provider.

Wrong:

```ts
// globalSetup.ts
import { init } from 'autotel';
export default () => init({ service: 'e2e-tests' }); // runner only
```

Correct:

```ts
// globalSetup.ts
import { createGlobalSetup } from 'autotel-playwright';
export default createGlobalSetup({ service: 'e2e-tests' });

// playwright.config.ts
export default defineConfig({ globalSetup: './globalSetup.ts', ... });
```

For `spanProcessors` or a `sampler` instance, call `init()` in a module the specs import instead.

### HIGH: Server spans missing because Playwright killed the server

Playwright stops `webServer` with SIGKILL. A server batching spans (default: export every 5s) loses its last batch, often every server span of a short run, and the trace shows only the test side. Set `env: { OTEL_BSP_SCHEDULE_DELAY: '100' }` on `webServer`. `gracefulShutdown` does not help a dev server that exits on SIGTERM without flushing (Vite).

### HIGH: Importing from `@playwright/test` instead of `autotel-playwright`

The fixtures (`requestWithTrace`, trace-aware `page`) only exist on the extended `test` object.

Wrong:

```ts
import { test, expect } from '@playwright/test';
// requestWithTrace fixture is not available
```

Correct:

```ts
import { test, expect } from 'autotel-playwright';
```

### MEDIUM: Setting `API_BASE_URL` with a trailing slash

The package strips trailing slashes internally, but path-prefix matching only works if the env var is set correctly. Setting `API_BASE_URL=http://localhost:3000/api/` is fine, but setting `API_BASE_URL=http://localhost:3000` will inject trace headers on ALL requests to that origin, including unrelated paths like `/static/`.

Use a path-scoped URL when you only want a subset of routes to receive headers:

```bash
API_BASE_URL=http://localhost:3000/api
```

### MEDIUM: Confusing the fixture `page` with the reporter

The fixture injects headers in the worker process per-test. The reporter creates spans in the runner process. They do not share span context. They produce separate traces. Use the fixture for test-to-API tracing; use the reporter for standalone test timing in OTLP.

### MEDIUM: Expecting PostHog events from an automated browser

`posthog-js` drops every event when `navigator.webdriver` is set, which Playwright always does. A spec asserting that `$pageview` or a `capture()` reached PostHog sees nothing, while `autotel-web` spans (exported by autotel, not PostHog) arrive as usual. Switch the filter off for the test: `posthog.set_config({ opt_out_useragent_filter: true })` behind a test flag in the app, or via `page.evaluate` from the spec.

### MEDIUM: Using `step()` outside a test span context

`step()` creates child spans under the current active OTel span. If called outside a test that uses the autotel-playwright `test` fixture (e.g., in a `beforeAll` without a running span), the step span will be a root span, not a child.

## Version

Targets autotel-playwright v0.7. Peer dependency: `@playwright/test >=1.64.1`.
