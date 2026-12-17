/** Options for `init()`. Types only, so the entry stays readable. */
import type { UrlPrivacyConfig } from './url-privacy';
import type { RouteConfig } from './route';
import type { ReleaseConfig } from './browser-context';
import type { PrivacyConfig } from './privacy';
import type { SessionConfig } from './session';

export interface AutotelWebConfig
  extends ReleaseConfig, UrlPrivacyConfig, RouteConfig {
  /**
   * Service name for the browser application
   * Used only for logging/debugging - not sent in headers
   */
  service: string;

  /**
   * Enable debug logging to console
   * @default false
   */
  debug?: boolean;

  /**
   * Enable automatic traceparent injection on fetch calls
   * @default true
   */
  instrumentFetch?: boolean;

  /**
   * Enable automatic traceparent injection on XMLHttpRequest
   * @default true
   */
  instrumentXHR?: boolean;

  /**
   * OTLP endpoint for exporting browser spans.
   * When set, browser spans are sent via sendBeacon so the traceparent
   * spanId exists as a real span in the collector.
   * Use '' (empty string) for same-origin (requires /v1/traces proxy).
   */
  endpoint?: string;

  /**
   * More path segments to treat as ids. Fetch spans are named after the path
   * with each id segment replaced by `:id`, and carry it as `url.template`.
   * MongoDB ObjectIds, UUIDs and numbers are recognised already; each pattern
   * here is tested against one whole segment.
   */
  urlIdPatterns?: RegExp[];

  /**
   * Cross-origin destinations allowed to receive `traceparent` and `baggage`.
   *
   * Same-origin requests always propagate; everything else is opt-in. This is a
   * compatibility control, not a privacy one: an unexpected request header
   * makes the browser preflight, and a server that does not list `traceparent`
   * in `Access-Control-Allow-Headers` rejects the request outright. It is the
   * same default OpenTelemetry's web instrumentation applies.
   *
   * Not propagating is not the same as not tracing — the browser span is still
   * recorded, with its timing, status and errors. Only the join with that
   * server's own spans is lost, which is what listing the origin here restores.
   *
   * Substring-matched against the destination origin.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'my-spa',
   *   // your API is on another origin, and it allows the header
   *   propagateTo: ['api.myapp.com'],
   * });
   * ```
   *
   * @default [] (same-origin only)
   */
  propagateTo?: string[];

  /**
   * Treat every request to the collector's origin as telemetry, not only the
   * OTLP paths.
   *
   * Set this when the collector serves more than OTLP - autotel's devtools
   * collector serves its own UI and query API beside `/v1/traces` - so the
   * widget that displays the traces is itself a fetch from this page. Tracing
   * that makes the tool a source of the data it displays: every poll of the
   * trace list writes another trace to the list.
   *
   * Off by default, because nothing in the URL can tell a dedicated collector
   * from an OTLP endpoint proxied through the application's own server, and
   * getting that wrong silences the requests the page exists to make. The
   * page's own origin is never excluded, whatever this says.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'my-spa',
   *   endpoint: 'http://localhost:4848',  // devtools collector, nothing else
   *   collectorOwnsOrigin: true,
   * });
   * ```
   *
   * @default false
   */
  collectorOwnsOrigin?: boolean;

  /**
   * Requests never to trace or propagate on, besides the collector's own and
   * the known telemetry vendors' uploads (Datadog, Sentry, PostHog Cloud, New
   * Relic), which are always excluded. A RegExp is matched against the full
   * URL; a string is a URL prefix, resolved against the page, so
   * `'/rum-proxy'` covers a vendor SDK proxied through your own origin.
   */
  ignoreUrls?: (string | RegExp)[];

  /**
   * Privacy controls for traceparent header injection
   *
   * Configure origin filtering and privacy signal respecting (DNT, GPC)
   * to ensure compliance with GDPR, CCPA, and user privacy preferences.
   *
   * @example Basic origin filtering
   * ```typescript
   * {
   *   privacy: {
   *     allowedOrigins: ['api.myapp.com'],  // Only inject on API calls
   *     respectDoNotTrack: true              // Respect user's DNT setting
   *   }
   * }
   * ```
   *
   * @example Block third-party analytics
   * ```typescript
   * {
   *   privacy: {
   *     blockedOrigins: ['analytics.google.com', 'facebook.com']
   *   }
   * }
   * ```
   */
  privacy?: PrivacyConfig;

  /**
   * Business-context baggage propagated end-to-end as a W3C `baggage` header.
   *
   * Set values at runtime with {@link setBaggage} (e.g. after login or a tenant
   * switch); they are injected on every instrumented same-origin request and
   * tagged onto every browser-recorded span. On the backend, autotel's
   * `BaggageSpanProcessor` (`init({ baggage: { keys: ['tenant.id'] } })` for
   * bare listed keys, or `baggage: true` for `baggage.`-prefixed keys) copies
   * them onto server spans. List the keys: the header is client-written.
   *
   * **Fail-closed:** baggage is sent only to same-origin requests unless a
   * destination is explicitly listed in `allowedOrigins`. This keeps
   * customer-identifying values (e.g. `tenant.id`) from leaking to third-party
   * origins. Baggage never travels wider than traceparent.
   *
   * @example
   * ```typescript
   * init({
   *   service: 'my-spa',
   *   endpoint: 'https://collector.example.com',
   *   baggage: { allowedOrigins: ['api.example.com'] },
   * });
   * setBaggage({ 'tenant.id': 'acme' });
   * ```
   */
  baggage?: {
    /**
     * Initial baggage entries, applied during init() before any request fires.
     * Use this for context known at startup (e.g. tenant from the subdomain).
     */
    initial?: Record<string, string>;

    /**
     * Cross-origin destinations permitted to receive the baggage header.
     * Same-origin is always allowed; everything else is fail-closed.
     * Substring-matched, same convention as `privacy.allowedOrigins`.
     */
    allowedOrigins?: string[];
  };

  /**
   * Fraction of sessions to export, 0..1. Default 1.
   *
   * Hashed on `session.id`, so a sampled visit is kept whole — and applied to
   * spans, logs and events alike, since a visit whose events survive but whose
   * spans do not is unreadable either way. With `session: false` there is no
   * key to be consistent about and the draw is per record.
   *
   * Also sets the sampled flag on the `traceparent` this page sends, with or
   * without an `endpoint`, so a parent-based server sampler keeps the same
   * sessions.
   */
  sampleRate?: number;

  /**
   * Session identity stamped on every browser span as `session.id`, so spans
   * from one visit can be reassembled into a journey.
   *
   * The id is a random UUID held in `sessionStorage` — tab-scoped, nothing
   * derived from the person, and it identifies a visit rather than a visitor.
   * A gap longer than `timeoutMs` starts a new session and links it to the old
   * one via `session.previous_id` on the first span.
   *
   * Pass `false` to emit no session attributes at all.
   *
   * Where another SDK on the page already owns a session, hand its id in via
   * `id` and autotel carries that instead of minting one, so spans and that
   * SDK's own records key on the same value:
   *
   * ```ts
   * import { posthogSessionId } from 'autotel-posthog';
   * import posthog from 'posthog-js';
   * init({ service: 'web', session: { id: () => posthogSessionId(posthog) } });
   * ```
   *
   * @default { timeoutMs: 1_800_000 }
   */
  session?: false | SessionConfig;
}
