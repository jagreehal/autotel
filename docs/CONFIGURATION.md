# Configuration Guide

Environment variables, YAML configuration, and configuration precedence for Autotel.

## Environment Variables

Autotel reads standard OpenTelemetry environment variables. You can change configuration across environments without touching code, and the variables stay compatible with the broader OTEL ecosystem.

### Supported Environment Variables

**Service Configuration:**

- `OTEL_SERVICE_NAME` - Service name (maps to `service` in `init()`)
- `SERVICE_VERSION`, `DD_VERSION` or `APP_VERSION` - Service version when `init()` sets no `version`
- `COMMIT_SHA`, `GIT_SHA`, `GIT_COMMIT`, `GITHUB_SHA` and the commit variables Vercel, Cloudflare Pages, Render, Railway and Heroku set - The service version when none of the above is set, so each deploy reports its own version. `package.json` comes last.

**Trace Context:**

- `TRACEPARENT`, `TRACESTATE`, `BAGGAGE` - Trace context a parent process passes to a child. A process started with `TRACEPARENT` continues that trace: the root spans `trace()` and `span()` start become children of the parent's span. Set it when you spawn a job with `{ TRACEPARENT: injectTraceContext().traceparent }` from `autotel/http`. Turn it off with `init({ traceContextFromEnv: false })`. For incoming HTTP requests, `init({ trustIncomingTraceContext: false })` ignores the caller's `traceparent`, `tracestate` and `baggage`, so each request starts its own trace. Set it on a service public clients reach directly.

**Exporter Configuration:**

- `OTEL_EXPORTER_OTLP_ENDPOINT` - OTLP collector URL (maps to `endpoint`)
  - Examples: `http://localhost:4318`, `https://api.honeycomb.io`
- `OTEL_EXPORTER_OTLP_PROTOCOL` - Protocol to use: `http` or `grpc` (maps to `protocol`)
- `OTEL_EXPORTER_OTLP_HEADERS` - Authentication headers as comma-separated key=value pairs
  - Format: `key1=value1,key2=value2`
  - Example: `x-honeycomb-team=YOUR_API_KEY`

**Resource Attributes:**

- `OTEL_RESOURCE_ATTRIBUTES` - Custom metadata tags as comma-separated key=value pairs
  - Common attributes: `service.version`, `deployment.environment`, `team`, `region`
  - Example: `service.version=1.0.0,deployment.environment=production`
- `OTEL_NODE_RESOURCE_DETECTORS` - Comma-separated detectors to run: `env`, `host`, `os`, `process`, `serviceinstance`, `all` or `none` (default `env,process,host`)
  - Example: `env,host` keeps `host.name` and drops the `process.*` attributes
  - `init({ resourceDetectors })` sets the list in code and takes precedence

**SDK Limits:**

`init()` reads the OpenTelemetry limit and batching variables and passes them to the SDK:

- `OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT`, `OTEL_SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT`, `OTEL_SPAN_EVENT_COUNT_LIMIT`, `OTEL_SPAN_LINK_COUNT_LIMIT`, `OTEL_SPAN_ATTRIBUTE_PER_EVENT_COUNT_LIMIT`, `OTEL_SPAN_ATTRIBUTE_PER_LINK_COUNT_LIMIT`
- `OTEL_ATTRIBUTE_COUNT_LIMIT`, `OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT` - general limits; a span-specific limit wins
- `OTEL_BSP_SCHEDULE_DELAY`, `OTEL_BSP_EXPORT_TIMEOUT`, `OTEL_BSP_MAX_QUEUE_SIZE`, `OTEL_BSP_MAX_EXPORT_BATCH_SIZE`

### Configuration Precedence

Configuration resolves in this priority order, highest to lowest:

1. **Explicit `init()` parameters** - Direct code configuration
2. **YAML file** - `autotel.yaml` or `AUTOTEL_CONFIG_FILE` env var
3. **Environment variables** - `OTEL_*`, `AUTOTEL_*` env vars
4. **Built-in defaults** - Sensible defaults for development

```typescript
// Explicit config takes precedence over YAML and env vars
init({
  service: 'my-service', // Overrides YAML and OTEL_SERVICE_NAME
  devtools: true, // Best local DX
  // endpoint: 'https://your-otlp-backend.example.com', // Use for hosted backends
});
```

For local development, prefer `devtools: true` over hardcoding `http://localhost:4318`. It enables the local `autotel-devtools` workflow while keeping the same `init()` surface you use for remote OTLP backends.

### YAML Configuration

Autotel reads YAML file configuration for a declarative setup without code changes. Create an `autotel.yaml` file in your project root:

```yaml
# autotel.yaml
service:
  name: my-service
  version: 1.0.0
  environment: ${env:NODE_ENV:-development}

exporter:
  endpoint: ${env:OTEL_EXPORTER_OTLP_ENDPOINT:-http://localhost:4318}
  protocol: http
  headers:
    x-honeycomb-team: ${env:HONEYCOMB_API_KEY}

resource:
  deployment.environment: ${env:NODE_ENV:-development}
  team: backend

autoInstrumentations:
  - express
  - http
  - pino

debug: false
```

**Key features:**

- **Auto-discovery**: Loads `autotel.yaml` or `autotel.yml` from the current directory
- **Explicit path**: Set `AUTOTEL_CONFIG_FILE=./config/otel.yaml` to use a custom path
- **Environment variable substitution**: Use `${env:VAR_NAME}` or `${env:VAR_NAME:-default}` in YAML values
- **Programmatic loading**: Use `loadYamlConfigFromFile()` from `autotel/yaml` for custom loading

**Usage with autotel/auto (zero-config):**

```bash
# Just create autotel.yaml and run:
tsx --import autotel/auto src/index.ts
```

**Programmatic loading:**

```typescript
import { loadYamlConfigFromFile } from 'autotel/yaml';
import { init } from 'autotel';

const yamlConfig = loadYamlConfigFromFile('./config/otel.yaml');
init({ ...yamlConfig, debug: true });
```

See `packages/autotel/autotel.yaml.example` for a complete template.

### Example Usage

**Development (local collector):**

```bash
export OTEL_SERVICE_NAME=my-app
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
```

Or in code:

```typescript
init({
  service: 'my-app',
  devtools: true,
});
```

**Production (Honeycomb):**

```bash
export OTEL_SERVICE_NAME=my-app
export OTEL_EXPORTER_OTLP_ENDPOINT=https://api.honeycomb.io
export OTEL_EXPORTER_OTLP_HEADERS=x-honeycomb-team=YOUR_API_KEY
export OTEL_RESOURCE_ATTRIBUTES=service.version=1.2.3,deployment.environment=production
```

**Production (Datadog):**

```bash
export OTEL_SERVICE_NAME=my-app
export OTEL_EXPORTER_OTLP_ENDPOINT=https://http-intake.logs.datadoghq.com
export OTEL_EXPORTER_OTLP_HEADERS=DD-API-KEY=YOUR_API_KEY
export OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production,team=backend
```

See `packages/autotel/.env.example` for a complete template.

### Implementation Details

**Environment variable resolution** is handled in `packages/autotel/src/env-config.ts`. The resolver:

- Validates env var formats (URLs, enum values)
- Parses complex values (comma-separated key=value pairs)
- Returns type-safe config objects

**YAML configuration** is handled in `packages/autotel/src/yaml-config.ts`. The loader:

- Auto-discovers `autotel.yaml` or `autotel.yml` in the current directory
- Supports `AUTOTEL_CONFIG_FILE` env var for custom paths
- Substitutes `${env:VAR}` and `${env:VAR:-default}` syntax in YAML values
- Converts YAML structure to `AutotelConfig` type

**Config merging** happens in `init()` with the priority: `explicit > yaml > env > defaults`

## PII Redaction

Redaction is auto-enabled in production. When you leave `attributeRedactor` unset and the resolved environment is `production` (`config.environment` or `NODE_ENV`), autotel applies the `'default'` preset so span attributes, span events, links and log records never carry raw PII to your backend. Every other environment masks URL query values (`url.full`, `url.query`, `http.url`, `http.target` keep parameter names, lose values) and the built-in value patterns: emails, phone numbers, cards, IPv4 addresses, IBANs, JWTs, Bearer tokens, vendor API keys, private keys and URL passwords. It also redacts credential keys such as `user.password` and `accessToken`. SSNs, bank details and dates of birth show real values until you set a preset. The `'default'` preset leaves IPv4 addresses and IBANs in text readable; `'strict'` also masks IBANs. `attributeRedactor: false` or `AUTOTEL_REDACT_PII=off` exports queries as sent.

Set a stronger preset, or control the default, three ways:

```typescript
import { init } from 'autotel';

// Stronger preset, applied in every environment:
init({ service: 'checkout-api', attributeRedactor: 'strict' });

// Disable redaction entirely, even in production:
init({ service: 'checkout-api', attributeRedactor: false });
```

The `AUTOTEL_REDACT_PII` env var overrides the default without a code change: `off` (or `false` / `none`) disables it, `default` / `strict` / `pci-dss` selects a preset, and `on` (or `true`) forces the `default` preset on in any environment. Precedence is explicit config, then env var, then the environment default.

The presets mask values before any exporter sees them:

- `default`: redacts keys like `password`, `secret`, `token`, `authorization`, and values matching email, phone, SSN, and credit card patterns.
- `strict`: everything in `default` plus JWTs, bearer tokens, IBANs, and API keys in values.
- `pci-dss`: focuses on card data (`card`, `cvv`, `pan`, expiry) and credit card numbers.

Every preset also scrubs two kinds of value no pattern recognises:

- **URL query values.** `url.full`, `url.query`, `http.url` and `http.target` keep their parameter names and lose their values, in the query and in a fragment: `…/balances?on_behalf_of=REDACTED`, as the HTTP semantic conventions recommend. Query strings carry account ids, emails and signed tokens.
- **MongoDB query literals.** On a span whose `db.system` is `mongodb`, the values in `db.query.text` / `db.statement` become `?`, keeping field names, the query's shape, and field paths (`"$total"`) inside `$expr` and expression stages such as `$group`. Prisma's MongoDB engine inlines every value it queries or writes.

Key rules also apply where text writes a name out: `login failed password=hunter2` or `{"apiKey":"…"}` in an error message, stack, span status message or log body, and `?access_token=…` or `#token=…` in any string. The value becomes `[REDACTED]` and the rest of the text stays. An array or object goes whole, and an `authorization` value with a scheme other than `Bearer` or `Basic` goes to the end of its line. An unquoted `password: value` stays, since prose uses colons too; `X-Api-Key: value` does not. A custom config gets this for its own `keyPatterns` and `paths`.

A custom config turns the query scrubbers on with `urlQueryValues: true` and `mongoQueryLiterals: true`.

Built-in value masks keep a recognizable suffix where useful: credit cards become `****1111` (only numbers that pass the Luhn checksum, so order numbers stay readable), emails `a***@***.com`, IPv4 `***.***.***.1`, JWTs `eyJ***.***`, and bearer tokens `Bearer ***`.

Log records get the same rules as spans: key rules, paths, built-in patterns and a custom `redactor`. The redactor walks object bodies and nested attributes under dotted keys (`customer.password`), and a sensitive key redacts everything beneath it, binary values included. Processors passed through `logRecordProcessors` receive the redacted record. With a custom `redactor`, declare `keyPatterns` or `paths` for keys whose whole object must be redacted.

Pass an object instead of a preset name for custom key and value patterns. See `REDACTOR_PATTERNS` and `REDACTOR_PRESETS` from `autotel` and the `AttributeRedactingProcessor` for the full surface.

## Event Delivery Timing

Events via `track()` are batched and delivered asynchronously. The default flush interval is 10 seconds with a batch size of 100 events. Call `flush()` before process exit or at the end of a serverless invocation. It sends queued events, spans and batched log records.

### Flushing Events

Before assertions in tests or process shutdown, manually flush the event queue:

```typescript
import { getEventQueue } from 'autotel';

// Flush pending events
await getEventQueue()?.flush();
```

### Serverless / Scripts

For serverless functions or CLI scripts, always flush before the process exits:

```typescript
import { track, getEventQueue } from 'autotel';

// Track events
track('script.started', { scriptName: 'data-import' });
// ... do work ...
track('script.completed', { recordsProcessed: 1000 });

// Flush before exit
await getEventQueue()?.flush();
```

Or use a process handler:

```typescript
process.on('beforeExit', async () => {
  await getEventQueue()?.flush();
});
```

### Process Shutdown Handlers

Importing `autotel` does not install process listeners. Long-running Node.js
applications can opt in when calling `init()`:

```typescript
import { init } from 'autotel';

init({
  service: 'checkout-api',
  processHandlers: true,
});
```

`processHandlers: true` enables the defaults: `signals: ['SIGTERM', 'SIGINT']`,
`fatalErrors: true`, `shutdownTimeoutMs: 2_000`. Pass a config object to
override individual defaults:

```typescript
init({
  service: 'checkout-api',
  processHandlers: {
    signals: ['SIGTERM'], // SIGINT left to the application
    fatalErrors: false,
    shutdownTimeoutMs: 5_000,
  },
});
```

Enabled signals call `shutdown()` and exit with the conventional signal status
(`143` for `SIGTERM`, `130` for `SIGINT`). Fatal error handling covers
`uncaughtException` and `unhandledRejection`, then exits with status `1`.
Shutdown is attempted once and bounded by `shutdownTimeoutMs`, which defaults to
2 seconds.

Before shutting down, the handlers end each span still running with ERROR
status and `error.type` set to the signal name or the error's class. A job
stopped mid-run (a timeout, a deploy) exports its whole trace, root included,
and the tail sampler keeps it as a failure.

### Shutdown Timeout

`shutdown()` waits up to 10 seconds for the SDK to export what it holds, then
logs a warning, cleans up and resolves. Set the limit once with the top-level
`shutdownTimeoutMs` in `init()`, or per call. `processHandlers.shutdownTimeoutMs`
stays separate and bounds the exit the handlers run:

```typescript
init({ service: 'nightly-import', shutdownTimeoutMs: 60_000 });

await shutdown({ timeout: 30_000 });
```

### Tail Sampling Limits

The tail sampler holds each trace until its root and every span under it end,
for up to 30 seconds and 20,000 spans across all traces. A process that runs one
long job raises both, so `shutdown()` decides the whole job on its outcome:

```typescript
init({
  service: 'nightly-import',
  sampling: 'production',
  tailSampling: {
    traceTimeoutMs: 6 * 60 * 60 * 1000,
    maxBufferedSpans: 50_000,
  },
});
```

When the buffer fills, the sampler decides the oldest trace on the spans it has
if its root has ended, and exports a trace whose root is still open as it stands.

Process handlers are opt-in because they make Autotel responsible for process
exit semantics. Applications that already coordinate HTTP servers, database
connections, or other resources during shutdown should keep their own process
handlers and call `await shutdown()` explicitly.

### Testing

When testing event tracking, flush before assertions:

```typescript
import { track, getEventQueue } from 'autotel';
import { expect, test } from 'vitest';

test('tracks user signup', async () => {
  track('user.signup', { userId: '123' });

  // Flush events before assertions
  await getEventQueue()?.flush();

  // Now verify events were sent to your mock/test subscriber
  expect(mockSubscriber.events).toContainEqual(
    expect.objectContaining({ name: 'user.signup' }),
  );
});
```

### Queue Configuration

The event queue can be configured with custom settings:

| Setting         | Default  | Description                             |
| --------------- | -------- | --------------------------------------- |
| `maxSize`       | 50,000   | Maximum events in queue before dropping |
| `batchSize`     | 100      | Events per batch                        |
| `flushInterval` | 10,000ms | Automatic flush interval                |
| `maxRetries`    | 3        | Retry attempts for failed deliveries    |
| `rateLimit`     | 100/sec  | Maximum events per second               |

### Correlation ID

The correlation ID is a stable join key across events, logs, and spans. Read it via `getCorrelationId()` and `getOrCreateCorrelationId()` from `autotel`.

- **Where it's set:** The first call to `getOrCreateCorrelationId()` in an async context creates it. You can also set it at a boundary such as an HTTP handler or message processor via `runWithCorrelationId(id, fn)` or `setCorrelationId(id)` from `autotel/correlation-id`.
- **Stability:** The same value holds for the duration of one AsyncLocalStorage context (the same async chain). A new context, such as a new request, gets a new ID unless you propagate it via baggage or Kafka headers.
- **Public API:** `getCorrelationId()` and `getOrCreateCorrelationId()` are exported from `autotel`. For cross-service propagation, use `setCorrelationIdInBaggage()` from `autotel/correlation-id`.

```typescript
import { getOrCreateCorrelationId } from 'autotel';

// Inside a request or message handler: same ID for the whole async chain
const correlationId = getOrCreateCorrelationId();
```

**Guarantee:** Events tracked within a request context will have the same `correlation_id` as the HTTP response header. The ID is captured synchronously at `track()` call time, before any async delivery occurs.

### Event payload and autotel context

With `events.includeTraceContext` and `events.traceUrl` configured in `init()`, every `track(name, props)` call includes `correlation_id` and `trace_url` with no wrappers needed.

When you call `track()` or use the Event class, subscribers receive an optional **autotel** context (`correlation_id`, `trace_id`, `span_id`, `trace_url`) once `events.includeTraceContext` is enabled in `init()`. Subscribers that support it, such as WebhookSubscriber, receive this via the third parameter to `trackEvent` and include it in the payload (as a top-level `autotel` field or merged into attributes), so consumers can correlate events with traces.

### Event Attribute Types

`EventAttributes` accepts any JSON-serializable values including nested objects:

- **Primitives:** `string`, `number`, `boolean`
- **Nested objects:** `{ user: { id: '123', roles: ['admin'] } }`
- **Arrays:** `['tag1', 'tag2']`

Nested objects are validated with a max depth of 3 levels (configurable). Circular references are replaced with `'[CIRCULAR]'`.
