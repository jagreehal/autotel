/**
 * The shape of `init()`'s argument.
 *
 * A type with no runtime, kept apart from init.ts because the documentation on
 * these fields is the reference a reader reaches for, and it should not have to
 * be found inside the SDK wiring that consumes it.
 */

import type { Attributes } from '@opentelemetry/api';
import type { SpanExporter, SpanProcessor } from '@opentelemetry/sdk-trace';
import type { MetricReader } from '@opentelemetry/sdk-metrics';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { AutotelSdkLike, AutotelSdkOptions } from './sdk';
import type { Resource, ResourceDetector } from '@opentelemetry/resources';
import type { Sampler, SamplingPreset } from './sampling';
import type { TailSamplingSpanProcessorOptions } from './tail-sampling-processor';
import type { EventSubscriber } from './event-subscriber';
import type { Logger } from './logger';
import type { ValidationConfig } from './validation';
import type { EventsConfig } from './events-config';
import type { AutotelDevtoolsConfig } from './devtools';
import type { ProcessHandlersConfig } from './process-handlers';
import type { SpanFilterPredicate } from './filtering-span-processor';
import type { FeatureFlagRecordOptions } from './feature-flags';
import type { Policy } from './policy';
import type { SpanNameNormalizerConfig } from './span-name-normalizer';
import type { HttpClientUrlTemplate } from './http-client-url-template';
import type {
  AttributeRedactorConfig,
  AttributeRedactorPreset,
} from './attribute-redacting-processor';
import type { CanonicalLogLinesConfig } from './canonical-log-lines-config';
import type { AutotelProtocol, OtlpDestinationConfig } from './otlp-exporters';

export interface AutotelConfig {
  /** Service name (required) */
  service: string;

  /**
   * Opt-in Node.js process handlers installed after telemetry is initialized.
   *
   * `true` (or `{}`) enables the defaults: flush-and-exit on SIGTERM/SIGINT
   * and on fatal errors, bounded by a 2s shutdown timeout. Pass a config
   * object to override individual defaults. Omit (or pass `false`) to leave
   * process lifecycle management to the application.
   *
   * Before shutting down, the handlers end every span still running as
   * failed (`error.type` is the signal, or the error's class), so a job killed
   * mid-run (a timeout, a deploy) exports its whole trace, root included,
   * and the tail sampler keeps it as an error.
   */
  processHandlers?: boolean | ProcessHandlersConfig;

  /**
   * Flush telemetry when the process finishes on its own. Default: `true`.
   *
   * `processHandlers` covers a process that is stopped or that crashes. Neither
   * of those fires when a script runs to completion: Node drains the event loop
   * and exits, and anything the batch span processor is still holding goes with
   * it. Autotel listens for `beforeExit` and flushes there, so a CLI, a cron
   * job or a CI step keeps its telemetry without calling `shutdown()`.
   *
   * A flush, not a shutdown: `beforeExit` fires on any event-loop drain, so a
   * process that resumes work keeps working telemetry. Bounded by
   * `processHandlers.shutdownTimeoutMs`, after which the process exits rather
   * than waiting on an exporter that never answers.
   *
   * Set to `false` if your process manages its own exit and you would rather
   * autotel added no listener.
   */
  flushOnExit?: boolean;

  /**
   * How long `shutdown()` waits for the SDK to finish (exporting anything a
   * tail sampler still holds) before it logs a warning, cleans up and
   * resolves. Default 10,000. Raise it for a process that exports a large
   * buffered trace at exit; `shutdown({ timeout })` overrides it per call.
   */
  shutdownTimeoutMs?: number;

  /**
   * Record `console.error(...)` calls made inside a span as an exception on
   * that span, leaving its status alone (the error was handled). Read from
   * Node's `console.*` diagnostics channels; `console` is never patched.
   * Default: `true`.
   */
  captureConsoleErrors?: boolean;

  /**
   * Record one `autotel.LogFlood` exception on the active span when a single
   * log template (digits, UUIDs and hex ids collapsed) is written more than
   * this many times in one trace — logging inside a loop. Default: `100`;
   * `0` disables.
   */
  logFloodThreshold?: number;

  /**
   * Local developer UX for autotel-devtools.
   *
   * - `true`: send traces, metrics, and logs to `http://127.0.0.1:4318`
   * - `{ embedded: true }`: attempt to start `autotel-devtools` automatically
   *
   * When enabled:
   * - `endpoint` defaults to the local devtools URL
   * - `logs` default to `true` unless explicitly set
   *
   * This keeps production config unchanged while making local debugging
   * effectively zero-config.
   */
  devtools?: boolean | AutotelDevtoolsConfig;

  /** Event subscribers - bring your own (PostHog, Mixpanel, etc.) */
  subscribers?: EventSubscriber[];

  /**
   * Additional OpenTelemetry instrumentations to register (raw OTel classes).
   * Useful when you need custom instrumentation configs or instrumentations
   * not covered by autoInstrumentations.
   *
   * **Important:** If you need custom instrumentation configs (like `requireParentSpan: false`),
   * use EITHER manual instrumentations OR autoInstrumentations, not both for the same library.
   * Manual instrumentations always take precedence over auto-instrumentations.
   *
   * @example Manual instrumentations with custom config
   * ```typescript
   * import { MongoDBInstrumentation } from '@opentelemetry/instrumentation-mongodb'
   *
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: false,  // Disable auto-instrumentations
   *   instrumentations: [
   *     new MongoDBInstrumentation({
   *       requireParentSpan: false  // Custom config
   *     })
   *   ]
   * })
   * ```
   *
   * @example Mix auto + manual (auto for most, manual for specific configs)
   * ```typescript
   * import { MongoDBInstrumentation } from '@opentelemetry/instrumentation-mongodb'
   *
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: ['http', 'express'],  // Auto for these
   *   instrumentations: [
   *     new MongoDBInstrumentation({
   *       requireParentSpan: false  // Manual config for MongoDB
   *     })
   *   ]
   * })
   * ```
   */
  instrumentations?: AutotelSdkOptions['instrumentations'];

  /**
   * Simple names for auto-instrumentation.
   * Uses @opentelemetry/auto-instrumentations-node (peer dependency).
   *
   * **Important:** If you provide manual instrumentations for the same library,
   * the manual config takes precedence and auto-instrumentation for that library is disabled.
   *
   * @example Enable all auto-instrumentations (simple approach)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: true  // Enable all with defaults
   * })
   * ```
   *
   * @example Enable only these (the array is an allowlist; include `'http'` for request spans)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: ['express', 'pino', 'http']
   * })
   * ```
   *
   * @example Everything, with per-package overrides (unlisted packages still load)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: {
   *     express: { enabled: true },
   *     pino: { enabled: true },
   *     http: { enabled: false }
   *   }
   * })
   * ```
   *
   * @example Pass options to an instrumentation
   * Anything beyond `enabled` goes to that instrumentation's constructor, and
   * overrides what autotel defaults it to. Express defaults to
   * `ignoreLayersType: ['middleware']`, which keeps attributes set from a
   * middleware on the request span while route handlers keep the span their
   * exceptions are recorded on; `[]` asks for the per-layer spans back.
   * ```typescript
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: {
   *     http: { enabled: true },
   *     express: { ignoreLayersType: [] }
   *   }
   * })
   * ```
   *
   * @example Manual config when you need custom settings
   * ```typescript
   * import { MongoDBInstrumentation } from '@opentelemetry/instrumentation-mongodb'
   *
   * init({
   *   service: 'my-app',
   *   autoInstrumentations: false,  // Use manual control
   *   instrumentations: [
   *     new MongoDBInstrumentation({
   *       requireParentSpan: false  // Custom config not available with auto
   *     })
   *   ]
   * })
   * ```
   */
  autoInstrumentations?:
    | string[]
    | boolean
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- each instrumentation package types its own options
    | Record<string, { enabled?: boolean } & Record<string, unknown>>;

  /**
   * Maps an outgoing HTTP request to its `url.template`, such as
   * `/users/{id}`. The client span then carries `url.template` and is named
   * `{method} {url.template}`, as the HTTP semantic conventions allow.
   * Return `undefined` to keep the instrumentation's name, `{method}`.
   *
   * Applies to `@opentelemetry/instrumentation-http` and
   * `@opentelemetry/instrumentation-undici` (Node's `fetch`), whether autotel
   * loads them or you pass them in `instrumentations`. Your own `requestHook`
   * runs after it.
   *
   * Return a template only for paths you recognise: a raw path in the span
   * name gives every id a group of its own.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'checkout',
   *   httpClientUrlTemplate: (url) =>
   *     url.hostname === 'api.stripe.com'
   *       ? url.pathname.replace(/\/(cus|pi)_\w+/g, '/{id}')
   *       : undefined,
   * });
   * ```
   */
  httpClientUrlTemplate?: HttpClientUrlTemplate;

  /**
   * OTLP endpoint for traces/metrics/logs
   * Single-destination shorthand. For multi-backend OTLP fan-out, use
   * `destinations` instead.
   * Only used if you don't provide custom exporters/processors
   *
   * Falls back to the OTel spec's `OTEL_EXPORTER_OTLP_ENDPOINT`, which is the
   * variable every vendor's docs hand you (see `env-config.ts`;
   * `OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_EXPORTER_OTLP_PROTOCOL` are read
   * the same way).
   *
   * With no endpoint from either source there is NO default and no fallback
   * to localhost: the span processor list stays empty and nothing is
   * exported, so telemetry is off rather than aimed at a collector that is
   * not there. Point it at a local collector explicitly when you want one.
   *
   * @default process.env.OTEL_EXPORTER_OTLP_ENDPOINT, else no exporter
   */
  endpoint?: string;

  /**
   * Declarative OTLP multi-destination config.
   * Each destination can override endpoint, headers, protocol, and signals.
   *
   * This is the high-level alternative to wiring `spanExporters`,
   * `spanProcessors`, `metricReaders`, and `logRecordProcessors` manually when
   * you want to fan telemetry out to multiple OTLP backends.
   *
   * When provided, `destinations` takes precedence over the single `endpoint`
   * shorthand for built-in OTLP exporters/readers/processors.
   *
   * @example Grafana + Honeycomb for traces, Grafana only for metrics/logs
   * ```typescript
   * init({
   *   service: 'my-app',
   *   logs: true,
   *   destinations: [
   *     {
   *       endpoint: 'https://otlp-gateway-prod-eu-west-2.grafana.net/otlp',
   *       headers: { Authorization: 'Basic ...' },
   *     },
   *     {
   *       endpoint: 'https://api.honeycomb.io',
   *       headers: { 'x-honeycomb-team': '...' },
   *       signals: ['traces'],
   *     },
   *   ],
   * })
   * ```
   */
  destinations?: OtlpDestinationConfig[];

  /**
   * Custom span processors for traces (supports multiple processors)
   * Allows you to use any backend: Jaeger, Zipkin, Datadog, New Relic, etc.
   * If not provided, defaults to OTLP with tail sampling
   *
   * These replace the pipeline and are not wrapped in
   * `TailSamplingSpanProcessor`, so a branch can keep every span. With a tail
   * sampler (`sampling: 'production'`), wrap the exporting processor yourself;
   * `init()` warns once when no processor is wrapped.
   *
   * @example Multiple processors
   * ```typescript
   * import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
   * import { BatchSpanProcessor, SimpleSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace'
   *
   * init({
   *   service: 'my-app',
   *   spanProcessors: [
   *     new BatchSpanProcessor({ exporter: new OTLPTraceExporter() }),
   *     new SimpleSpanProcessor({ exporter: new ConsoleSpanExporter() })  // Debug alongside production
   *   ]
   * })
   * ```
   *
   * @example Single processor
   * ```typescript
   * import { ConsoleSpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace'
   *
   * init({
   *   service: 'my-app',
   *   spanProcessors: [new SimpleSpanProcessor({ exporter: new ConsoleSpanExporter() })]
   * })
   * ```
   */
  spanProcessors?: SpanProcessor[];

  /**
   * Span processors that decorate spans on the way out, running before every
   * exporting processor.
   *
   * Unlike {@link spanProcessors}, which replaces the pipeline autotel would
   * have built, these are added to it. Use them for processors that enrich
   * rather than export, so `destinations` keeps working. On flush and
   * shutdown they drain before the exporters do, so a span an enricher ends
   * while draining is still exported:
   *
   * @example
   * ```typescript
   * init({
   *   service: 'support-agent',
   *   destinations: [{ endpoint: `${langfuseUrl}/api/public/otel`, headers }],
   *   spanEnrichers: [langfuseCompatibility({ tags: ['production'] })],
   * })
   * ```
   */
  spanEnrichers?: SpanProcessor[];

  /**
   * Custom span processor for traces (single-item alias of spanProcessors)
   * @deprecated Use spanProcessors for consistency with other multi-value config fields
   */
  spanProcessor?: SpanProcessor;

  /**
   * Custom span exporters for traces (alternative to spanProcessors, supports multiple exporters)
   * Provide either spanProcessors OR spanExporters, not both
   * Each exporter will be wrapped in TailSamplingSpanProcessor + BatchSpanProcessor
   *
   * @example Multiple exporters
   * ```typescript
   * import { ZipkinExporter } from '@opentelemetry/exporter-zipkin'
   * import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
   *
   * init({
   *   service: 'my-app',
   *   spanExporters: [
   *     new ZipkinExporter({ url: 'http://localhost:9411/api/v2/spans' }),
   *     new OTLPTraceExporter()  // Send to multiple backends simultaneously
   *   ]
   * })
   * ```
   *
   * @example Single exporter
   * ```typescript
   * import { ZipkinExporter } from '@opentelemetry/exporter-zipkin'
   *
   * init({
   *   service: 'my-app',
   *   spanExporters: [new ZipkinExporter({ url: 'http://localhost:9411/api/v2/spans' })]
   * })
   * ```
   */
  spanExporters?: SpanExporter[];

  /**
   * Custom span exporter for traces (single-item alias of spanExporters)
   * @deprecated Use spanExporters for consistency with other multi-value config fields
   */
  spanExporter?: SpanExporter;

  /**
   * Custom metric readers (supports multiple readers)
   * Allows sending metrics to multiple backends: OTLP, Prometheus, custom readers
   * Defaults to OTLP metrics exporter when metrics are enabled.
   *
   * @example Multiple metric readers
   * ```typescript
   * import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics'
   * import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http'
   * import { PrometheusExporter } from '@opentelemetry/exporter-prometheus'
   *
   * init({
   *   service: 'my-app',
   *   metricReaders: [
   *     new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() }),
   *     new PrometheusExporter()  // Export to multiple backends
   *   ]
   * })
   * ```
   */
  metricReaders?: MetricReader[];

  /**
   * Custom metric reader (single-item alias of metricReaders)
   * @deprecated Use metricReaders for consistency with other multi-value config fields
   */
  metricReader?: MetricReader;

  /**
   * Custom log record processors. When omitted, logs are not configured.
   */
  logRecordProcessors?: LogRecordProcessor[];

  /**
   * Custom log record processor (single-item alias of logRecordProcessors)
   * @deprecated Use logRecordProcessors for consistency with other multi-value config fields
   */
  logRecordProcessor?: LogRecordProcessor;

  /**
   * PostHog integration - auto-configures OTLP log exporter.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'my-app',
   *   posthog: { url: 'https://us.i.posthog.com/i/v1/logs?token=phc_xxx' }
   * });
   * ```
   *
   * Also reads from POSTHOG_LOGS_URL environment variable as fallback.
   */
  posthog?: { url: string };

  /** Additional resource attributes to merge with defaults. */
  resourceAttributes?: Attributes;

  /** Provide a fully custom Resource to merge (advanced use case). */
  resource?: Resource;

  /**
   * Resource detectors to run, overriding `OTEL_NODE_RESOURCE_DETECTORS`.
   * `[]` turns detection off.
   */
  resourceDetectors?: ResourceDetector[];

  /**
   * Headers for OTLP exporters. Accepts either an object map or
   * a "key=value" comma separated string.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'my-app',
   *   endpoint: 'https://api.honeycomb.io',
   *   headers: { 'x-honeycomb-team': 'YOUR_API_KEY' }
   * })
   * ```
   */
  headers?: Record<string, string> | string;

  /**
   * OTLP protocol to use for traces, metrics, and logs
   * - 'http': OTLP over HTTP with a **JSON** body (default, port 4318)
   * - 'http/protobuf': OTLP over HTTP with a protobuf body (port 4318)
   * - 'grpc': gRPC (uses port 4317)
   *
   * The default is JSON, not protobuf — `createTraceExporter` falls through to
   * `OTLPTraceExporterHTTP`, which sends `content-type: application/json`.
   * Grafana Cloud, Honeycomb and the other hosted OTLP gateways all accept
   * JSON, so the default needs no extra install and is what the vendor presets
   * in `autotel-backends` rely on.
   *
   * Can be overridden with OTEL_EXPORTER_OTLP_PROTOCOL env var.
   *
   * Note: only the JSON exporters ship with autotel. 'http/protobuf' and
   * 'grpc' need optional peer dependencies, and a bundler (Vercel, Nitro,
   * esbuild) will not trace a lazy `require`, so they must be direct
   * dependencies of the *application* to survive bundling:
   * ```bash
   * # http/protobuf
   * pnpm add @opentelemetry/exporter-trace-otlp-proto @opentelemetry/exporter-metrics-otlp-proto
   * # grpc
   * pnpm add @opentelemetry/exporter-trace-otlp-grpc @opentelemetry/exporter-metrics-otlp-grpc
   * ```
   *
   * @example HTTP (default)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   protocol: 'http',  // or omit (defaults to http)
   *   endpoint: 'http://localhost:4318'
   * })
   * ```
   *
   * @example gRPC
   * ```typescript
   * init({
   *   service: 'my-app',
   *   protocol: 'grpc',
   *   endpoint: 'grpc://localhost:4317'
   * })
   * ```
   *
   * @default 'http'
   */
  protocol?: AutotelProtocol;

  /**
   * Optional factory to build a customised SDK from our defaults. The options
   * use `NodeSDKConfiguration`'s field names, so `new NodeSDK(defaults)` from
   * `@opentelemetry/sdk-node` is a valid return value.
   */
  sdkFactory?: (defaults: AutotelSdkOptions) => AutotelSdkLike;

  /**
   * Infrastructure metrics configuration
   * - true: always enabled (default)
   * - false: always disabled
   * - 'auto': always enabled (same as true)
   *
   * Can be overridden with AUTOTEL_METRICS=on|off env var
   */
  metrics?: boolean | 'auto';

  /**
   * OTLP logs configuration
   * - true: auto-configure OTLP log exporter from endpoint, for every record
   * - false: disabled, events included
   * - 'auto' or unset: events only (records with an `eventName`: `ctx.event`,
   *   `transition()` history, flag evaluations), as autotel-web sends them.
   *   Every record when `canonicalLogLines` writes through the Logs API or
   *   OpenFeature is installed (its evaluations are log events)
   *
   * This governs autotel's own OTLP exporter and the `debug` printer. Your
   * `logRecordProcessors` and the PostHog logs integration get every record
   * whatever it says: configuring them is the request.
   *
   * When enabled and an endpoint is configured, autotel will automatically
   * create a BatchLogRecordProcessor with an OTLPLogExporter - no manual
   * imports needed. Works alongside logRecordProcessors (additive).
   *
   * OTLP over HTTP works with autotel's own dependencies. The gRPC and
   * protobuf log exporters are optional peers to install.
   *
   * Can be overridden with AUTOTEL_LOGS=on|off env var.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'my-app',
   *   endpoint: 'http://localhost:4318',
   *   logs: true,
   * });
   * ```
   */
  logs?: boolean | 'auto';

  /** Sampling strategy - takes precedence over `sampling` preset */
  sampler?: Sampler;

  /**
   * Sampling preset shorthand — resolves to a pre-configured sampler.
   * If both `sampler` and `sampling` are provided, `sampler` takes precedence.
   *
   * Default: none. With neither `sampling` nor `sampler`, wrapped functions
   * keep every span. Set `'production'` (10% baseline, plus every error and
   * slow call) explicitly in production.
   *
   * **Footgun for one-shot scripts:** `'production'` samples ~90% of fast,
   * successful spans away, so a fixture-capture script that emits a single
   * normal span almost always sees zero output. For local debugging and
   * capture use:
   *
   * ```typescript
   * init({
   *   service: 'fixture-capture',
   *   spanProcessors: [new SimpleSpanProcessor({ exporter: new InMemorySpanExporter() })],
   *   sampling: 'development', // capture EVERY span
   * });
   * ```
   *
   * Read `exporter.getFinishedSpans()` **before** calling `shutdown()` —
   * `InMemorySpanExporter.shutdown()` resets state.
   */
  sampling?: SamplingPreset;

  /**
   * Buffer limits for the tail sampler autotel builds around each exporter.
   * Ignored with `spanProcessors`, which bring their own.
   *
   * Defaults suit request handlers: 30s and 20,000 spans. A process that runs
   * one long job (a batch worker, a cron) raises `traceTimeoutMs` above its
   * longest run, so the whole job is decided on its outcome at `shutdown()`,
   * and `maxBufferedSpans` above its largest span count.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'nightly-import',
   *   sampling: 'production',
   *   tailSampling: { traceTimeoutMs: 6 * 60 * 60 * 1000, maxBufferedSpans: 50_000 },
   * });
   * ```
   */
  tailSampling?: Pick<
    TailSamplingSpanProcessorOptions,
    'traceTimeoutMs' | 'maxBufferedSpans'
  >;

  /**
   * Continue the trace a parent process passed in `TRACEPARENT` (with
   * `TRACESTATE` and `BAGGAGE`), OpenTelemetry's environment-variable
   * carrier. The roots `trace()` and `span()` start with nothing active become
   * children of that span. Default `true`; set `false` for a process that
   * inherits a `TRACEPARENT` it should not join (a server started from a
   * traced CI step).
   */
  traceContextFromEnv?: boolean;

  /**
   * Service version. Default: `SERVICE_VERSION`, `DD_VERSION` or `APP_VERSION`,
   * else the deployed commit (`COMMIT_SHA`, `GIT_SHA`, `GITHUB_SHA` and the
   * hosts' own variables), else package.json, else '1.0.0'.
   */
  version?: string;

  /** Environment (default: process.env.NODE_ENV || 'development') */
  environment?: string;

  /**
   * Logger instance for internal autotel diagnostic messages
   *
   * This logger is used by autotel internally to log initialization, warnings,
   * and debug information. It is called pino-style, `(fields, message)`, so pino
   * and bunyan work as is; wrap a `(message, meta)` logger such as winston.
   *
   * **For OTel instrumentation of your application logs**, use the `autoInstrumentations` option:
   * - `autoInstrumentations: ['pino']` - Injects traceId/spanId into Pino logs
   * - `autoInstrumentations: ['winston']` - Injects traceId/spanId into Winston logs
   *
   * Default: silent logger (no-op)
   *
   * @example Pino with trace context (no `logger` needed)
   * ```typescript
   * // telemetry.ts - imported first, before anything that creates the logger
   * import { init } from 'autotel'
   * init({ service: 'my-app', autoInstrumentations: ['pino'], logs: true })
   *
   * // logger.ts - created after init(), so pino is patched as it loads
   * import pino from 'pino'
   * export const logger = pino()
   * ```
   * Under ESM, start node with `--import autotel/register` too.
   *
   * @example Custom logger for autotel diagnostics
   * ```typescript
   * const logger = {
   *   info: (msg, extra) => console.log(msg, extra),
   *   warn: (msg, extra) => console.warn(msg, extra),
   *   error: (msg, err, extra) => console.error(msg, err, extra),
   *   debug: (msg, extra) => console.debug(msg, extra),
   * }
   * init({ service: 'my-app', logger })
   * ```
   *
   * @remarks
   * Don't pass your app logger here to get trace context: creating it before
   * `init()` loads its package before the instrumentation, so it is never
   * patched. Canonical log lines do not use this logger either; set
   * `canonicalLogLines.logger` (or `pretty`) for those.
   */
  logger?: Logger;

  /**
   * Flush events queue when root spans end
   * - true: Flush on root span completion (default)
   * - false: Use batching (events flush every 10 seconds automatically)
   *
   * Only flushes on root spans to avoid excessive network calls. A span whose
   * parent arrived from another process (an extracted `traceparent`) counts as
   * a root, so a server flushes once per incoming request.
   * Default is true for serverless/short-lived processes. Set to false
   * for long-running services where batching is more efficient.
   */
  flushOnRootSpanEnd?: boolean;

  /**
   * Force-flush OpenTelemetry spans on shutdown (default: false)
   *
   * When enabled, spans and log records are force-flushed along with events on
   * root span completion. This is useful for serverless/short-lived processes where
   * spans may not export before the process ends.
   *
   * - true: Force-flush spans on root span completion (~50-200ms latency)
   * - false: Spans export via normal batch processor (default behavior)
   *
   * Only applies when flushOnRootSpanEnd is also enabled.
   *
   * Note: For edge runtimes (Cloudflare Workers, Vercel Edge), use the
   * 'autotel-edge' package instead, which handles this automatically.
   *
   * @example Serverless with force-flush
   * ```typescript
   * init({
   *   service: 'my-lambda',
   *   flushOnRootSpanEnd: true,
   *   forceFlushOnShutdown: true, // Force-flush spans
   * });
   * ```
   */
  forceFlushOnShutdown?: boolean;

  /**
   * Automatically copy baggage entries to span attributes
   *
   * When enabled, all baggage entries are automatically added as span attributes,
   * making them visible in trace UIs (Jaeger, Grafana, DataDog, etc.) without
   * manually calling ctx.setAttribute() for each entry.
   *
   * - `true`: adds baggage with 'baggage.' prefix (e.g. baggage.tenant.id)
   * - `string`: uses custom prefix (e.g. 'ctx' → ctx.tenant.id, '' → tenant.id)
   * - `false` or omit: disabled (default)
   *
   * @default false
   *
   * @example Enable with default prefix
   * ```typescript
   * init({
   *   service: 'my-app',
   *   baggage: true
   * });
   *
   * // Now baggage automatically appears as span attributes
   * await withBaggage({
   *   baggage: { 'tenant.id': 't1', 'user.id': 'u1' },
   *   fn: async () => {
   *     // Span has baggage.tenant.id and baggage.user.id attributes!
   *   }
   * });
   * ```
   *
   * @example Custom prefix
   * ```typescript
   * init({
   *   service: 'my-app',
   *   baggage: 'ctx' // Uses 'ctx.' prefix
   * });
   * // Creates attributes: ctx.tenant.id, ctx.user.id
   * ```
   *
   * @example No prefix
   * ```typescript
   * init({
   *   service: 'my-app',
   *   baggage: '' // No prefix
   * });
   * // Creates attributes: tenant.id, user.id
   * ```
   *
   * @example Only listed keys (for baggage from browsers)
   * Baggage in an incoming request is written by the caller. Unprefixed and
   * unfiltered, a client can set any attribute on your server spans, such as
   * `user.id`. List the keys you expect instead:
   * ```typescript
   * init({
   *   service: 'my-api',
   *   baggage: { keys: ['session.id'] } // bare `session.id`, nothing else
   * });
   * ```
   */
  baggage?:
    | boolean
    | string
    | {
        /** The only baggage keys copied onto spans. */
        keys: readonly string[];
        /** Attribute prefix. @default '' (bare keys) */
        prefix?: string;
      };

  /**
   * Validation configuration for events events
   * - Override default sensitive field patterns for redaction
   * - Customize max lengths, nesting depth, etc.
   *
   * @example Disable redaction for development
   * ```typescript
   * init({
   *   service: 'my-app',
   *   validation: {
   *     sensitivePatterns: [] // Disable all redaction
   *   }
   * })
   * ```
   *
   * @example Add custom patterns
   * ```typescript
   * init({
   *   service: 'my-app',
   *   validation: {
   *     sensitivePatterns: [
   *       /password/i,
   *       /apiKey/i,
   *       /customSecret/i  // Your custom pattern
   *     ]
   *   }
   * })
   * ```
   */
  validation?: Partial<ValidationConfig>;

  /**
   * Events configuration for trace context, correlation IDs, and enrichment
   *
   * Controls how product events integrate with distributed tracing:
   * - `includeTraceContext`: Automatically include trace context in events
   * - `includeLinkedTraceIds`: Include full array of linked trace IDs (for batch/fan-in)
   * - `traceUrl`: Generate clickable trace URLs in events
   * - `enrichFromBaggage`: Auto-enrich events from baggage with guardrails
   *
   * @example Basic trace context
   * ```typescript
   * init({
   *   service: 'my-app',
   *   events: {
   *     includeTraceContext: true
   *   }
   * });
   * // Events now include autotel.trace_id, autotel.span_id, autotel.correlation_id
   * ```
   *
   * @example With clickable trace URLs
   * ```typescript
   * init({
   *   service: 'my-app',
   *   events: {
   *     includeTraceContext: true,
   *     traceUrl: (ctx) => `https://grafana.internal/explore?traceId=${ctx.traceId}`
   *   }
   * });
   * ```
   *
   * @example With baggage enrichment
   * ```typescript
   * init({
   *   service: 'my-app',
   *   events: {
   *     includeTraceContext: true,
   *     enrichFromBaggage: {
   *       allow: ['tenant.id', 'user.id'],
   *       prefix: 'ctx.',
   *       maxKeys: 10,
   *       maxBytes: 1024
   *     }
   *   }
   * });
   * ```
   */
  events?: EventsConfig;

  /**
   * Debug mode for local span inspection.
   * Enables console output to help you see spans as they're created.
   *
   * - `true`: Raw JSON output (ConsoleSpanExporter)
   * - `'pretty'`: Colorized, hierarchical output (PrettyConsoleExporter)
   * - `false`/undefined: No console output (default)
   *
   * When enabled: Outputs spans to console AND sends to backend (if endpoint/exporter configured)
   *
   * Events are printed too, and with `logs: true` every log record: one line each in
   * `'pretty'` mode (severity, body, attributes, trace id), the raw
   * `ConsoleLogRecordExporter` output with `true`. No endpoint is needed:
   *
   * ```typescript
   * init({ service: 'my-app', logs: true, debug: 'pretty' });
   * logs.getLogger('app').emit({ body: 'hello' }); // printed, not exported
   * ```
   *
   * Perfect for progressive development:
   * - Start with debug: 'pretty' (no endpoint) → see traces immediately with nice formatting
   * - Add endpoint later → console + backend, verify before choosing provider
   * - Remove debug in production → backend only, clean production config
   *
   * Can be overridden with AUTOTEL_DEBUG environment variable.
   *
   * @example Pretty debug output (recommended for development)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   debug: 'pretty'  // Colorized, hierarchical output
   * })
   * ```
   *
   * @example Raw JSON output (verbose)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   debug: true  // Raw ConsoleSpanExporter output
   * })
   * ```
   *
   * @example Environment variable
   * ```bash
   * AUTOTEL_DEBUG=pretty node server.js
   * AUTOTEL_DEBUG=true node server.js
   * ```
   */
  debug?: boolean | 'pretty';

  /**
   * Filter predicate to drop unwanted spans before processing.
   *
   * Useful for filtering out noisy spans from specific instrumentations
   * (e.g., Next.js internal spans, health check endpoints).
   *
   * The filter runs on completed spans (onEnd), so you have access to:
   * - `span.name` - Span name
   * - `span.attributes` - All span attributes
   * - `span.instrumentationScope` - `{ name, version }` of the instrumentation
   * - `span.status` - Span status code and message
   * - `span.duration` - Span duration as `[seconds, nanoseconds]`
   *
   * Return `true` to keep the span, `false` to drop it.
   *
   * Behind a TailSamplingSpanProcessor (every exporter `init()` builds) a
   * filtered local root (no parent, or a remote one) drops itself and every
   * span under it, never a sibling under the same remote parent: filtering
   * Next.js's `next.bubble` span leaves the real request beside it. The
   * children of any other filtered span are re-parented to its nearest kept
   * ancestor. Behind a plain processor it drops one span at a time.
   *
   * @example Filter out Next.js instrumentation spans
   * ```typescript
   * init({
   *   service: 'my-app',
   *   spanFilter: (span) => span.instrumentationScope.name !== 'next.js'
   * })
   * ```
   *
   * @example Filter out health check spans
   * ```typescript
   * init({
   *   service: 'my-app',
   *   spanFilter: (span) => !span.name.includes('/health')
   * })
   * ```
   *
   * @example Complex filtering (multiple conditions)
   * ```typescript
   * init({
   *   service: 'my-app',
   *   spanFilter: (span) => {
   *     // Drop Next.js internal spans
   *     if (span.instrumentationScope.name === 'next.js') return false;
   *     // Drop health checks
   *     if (span.name.includes('/health')) return false;
   *     // Drop very short spans (less than 1ms)
   *     const [secs, nanos] = span.duration;
   *     if (secs === 0 && nanos < 1_000_000) return false;
   *     return true;
   *   }
   * })
   * ```
   */
  spanFilter?: SpanFilterPredicate;

  /**
   * Routes whose requests are not traced at all: health checks, static assets.
   *
   * Each entry is a path prefix, matched on segment boundaries
   * (`'/api/health'` matches `/api/health/check`, not `/api/healthcare`), or a
   * RegExp tested against the path. A server span is matched on every name
   * its route goes by: `url.path`, `http.target` (Next.js's own server span
   * carries only this one), `http.route` and `next.route`. Dropping the
   * server span drops the whole request, its database and outbound spans too.
   *
   * Composes with `spanFilter`: a span must pass both.
   *
   * @example
   * ```typescript
   * init({ service: 'web', ignoreRoutes: ['/api/health', /^\/_next\//] })
   * ```
   */
  ignoreRoutes?: Array<string | RegExp>;

  /**
   * Continue the trace an incoming request's `traceparent` names. Default
   * `true`, which is right behind a gateway that starts the trace itself
   * (Kong's opentelemetry plugin) and between your own services.
   *
   * Set `false` for a service public clients reach directly: otherwise any
   * caller picks the trace id its request lands in (and with it the sampling
   * decision), can hide a request inside another trace, and sets `baggage`
   * that a `BaggageSpanProcessor` copies onto spans. With `false`, the
   * `traceparent`, `tracestate` and `baggage` headers are deleted before
   * `@opentelemetry/instrumentation-http` reads them, whether autotel loads
   * it or you pass it in `instrumentations`, so every request starts a trace
   * of its own. Handlers no longer see those headers either.
   *
   * Covers `@opentelemetry/instrumentation-http` only. For
   * `instrumentHttp` from `autotel/diagnostics`, pass its own
   * `trustIncomingTraceContext`.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'api',
   *   instrumentations: [new HttpInstrumentation()],
   *   trustIncomingTraceContext: process.env.BEHIND_GATEWAY === 'true',
   * })
   * ```
   */
  trustIncomingTraceContext?: boolean;

  /**
   * Telemetry Policies (experimental) — OTEP 4738.
   *
   * Portable, fail-open rules deciding what telemetry is kept and how it is
   * transformed. Pass a path to a `.json` file or a directory of them (reloaded
   * on change), or an inline array.
   *
   * Composes with `spanFilter`: a span must pass both.
   *
   * @example
   * ```typescript
   * init({ service: 'api', policies: './policies' })
   * ```
   *
   * @see `autotel/policy` for the supported subset of policy stages.
   */
  policies?: string | Policy[];

  /**
   * Normalize span names to reduce cardinality from dynamic path segments.
   *
   * High-cardinality span names (e.g., `/users/123/posts/456`) cause issues:
   * - Cost explosions in observability backends
   * - Cardinality limits exceeded
   * - Poor UX when searching/filtering traces
   *
   * The normalizer transforms dynamic segments into placeholders:
   * - `/users/123` → `/users/:id`
   * - `/items/550e8400-e29b-...` → `/items/:uuid`
   *
   * Provide either a custom function or use a built-in preset:
   * - `'rest-api'` - Numeric IDs, UUIDs, ObjectIds, dates, timestamps, emails
   * - `'graphql'` - GraphQL operation name normalization
   * - `'minimal'` - Only numeric IDs and UUIDs
   *
   * @example Custom normalizer function
   * ```typescript
   * init({
   *   service: 'my-app',
   *   spanNameNormalizer: (name) => {
   *     return name
   *       .replace(/\/[0-9]+/g, '/:id')
   *       .replace(/\/[a-f0-9-]{36}/gi, '/:uuid');
   *   }
   * })
   * ```
   *
   * @example Using built-in preset
   * ```typescript
   * init({
   *   service: 'my-app',
   *   spanNameNormalizer: 'rest-api'
   * })
   * ```
   *
   * @example Combining with spanFilter
   * ```typescript
   * init({
   *   service: 'my-app',
   *   spanNameNormalizer: 'rest-api',
   *   spanFilter: (span) => span.instrumentationScope.name !== 'next.js'
   * })
   * ```
   */
  spanNameNormalizer?: SpanNameNormalizerConfig;

  /**
   * Automatically redact PII and sensitive data from span attributes before export.
   * Critical for compliance (GDPR, PCI-DSS, HIPAA) and data security.
   *
   * Auto-enabled in production: when this is left unset and the resolved
   * environment is `production`, the `'default'` preset is applied. Any other
   * environment masks URL query values, credential keys (password, token) and
   * the built-in value patterns (emails, phones, cards, tokens). Override with
   * the `AUTOTEL_REDACT_PII` env var (`off` / `strict` / `pci-dss` / ...) or
   * pass `false` to disable redaction entirely.
   *
   * Can be a preset name, custom configuration, or `false` to disable:
   * - `'default'`: Emails, phones, SSNs, credit cards, Bearer tokens, JWTs, sensitive keys (password, secret, token)
   * - `'strict'`: Default + IBANs, API keys in values
   * - `'pci-dss'`: Payment card industry focus (credit cards, CVV, card-related keys)
   *
   * @example Use default preset
   * ```typescript
   * init({
   *   service: 'my-app',
   *   attributeRedactor: 'default'
   * })
   * ```
   *
   * @example Custom patterns
   * ```typescript
   * init({
   *   service: 'my-app',
   *   attributeRedactor: {
   *     keyPatterns: [/password/i, /secret/i],
   *     valuePatterns: [
   *       { name: 'customerId', pattern: /CUST-\d{8}/g, replacement: 'CUST-***' }
   *     ]
   *   }
   * })
   * ```
   *
   * @example Custom redactor function
   * ```typescript
   * init({
   *   service: 'my-app',
   *   attributeRedactor: {
   *     redactor: (key, value) => {
   *       if (key === 'user.email' && typeof value === 'string') {
   *         return value.replace(/@.+/, '@[REDACTED]');
   *       }
   *       return value;
   *     }
   *   }
   * })
   * ```
   */
  attributeRedactor?: AttributeRedactorConfig | AttributeRedactorPreset | false;

  /**
   * OpenLLMetry integration for LLM observability.
   * Requires @traceloop/node-server-sdk as an optional peer dependency.
   *
   * @example Enable OpenLLMetry with default settings
   * ```typescript
   * init({
   *   service: 'my-app',
   *   openllmetry: { enabled: true }
   * })
   * ```
   *
   * @example Enable with custom options
   * ```typescript
   * init({
   *   service: 'my-app',
   *   openllmetry: {
   *     enabled: true,
   *     options: {
   *       disableBatch: process.env.NODE_ENV !== 'production',
   *       apiKey: process.env.TRACELOOP_API_KEY
   *     }
   *   }
   * })
   * ```
   */
  openllmetry?: {
    enabled: boolean;
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- passed through to traceloop.initialize, an optional peer
    options?: Record<string, unknown>;
  };

  /**
   * Record every OpenFeature evaluation under the `feature_flag.*` convention.
   * When `@openfeature/server-sdk` is installed, `init()` registers
   * `autotelOpenFeatureHook()` for you, and turns on log export unless `logs`
   * is `false`: each evaluation is a `feature_flag.evaluation` log event. Pass
   * `{ includeValue: true }` to keep `feature_flag.result.value` beside a
   * variant, or `false` to register nothing.
   *
   * @default {} (registered when OpenFeature is installed)
   */
  openFeature?: false | FeatureFlagRecordOptions;

  /** Emit completed spans as canonical wide-event logs. */
  canonicalLogLines?: CanonicalLogLinesConfig;

  /**
   * Suppress console output while keeping OTel exporters running.
   * Useful for platforms like GCP Cloud Run / AWS Lambda where stdout
   * is managed externally by the platform's log collector.
   *
   * @default false
   */
  silent?: boolean;

  /**
   * Minimum log level for internal autotel diagnostic messages.
   * Messages below this level are dropped before processing.
   *
   * @default 'info'
   */
  minLevel?: 'debug' | 'info' | 'warn' | 'error';
}
