# autotel-web

Browser SDK: W3C trace propagation, real browser spans, and the RUM signals a
tracing backend cannot derive for itself.

## Your Role

You own the browser half of autotel. You understand the OpenTelemetry browser
and `app.*` semantic conventions, the difference between what a page can observe
and what it can only infer, and why a 2KB bundle budget is a design constraint
rather than a nice-to-have.

## Two modes

- **Lean** (`autotel-web`, `src/init.ts`): no `@opentelemetry/*` runtime
  dependency. Patches `fetch`/XHR for `traceparent` + `baggage`, and hand-rolls
  OTLP/JSON export in `src/span-exporter.ts`.
- **Full** (`autotel-web/full`, `src/full.ts`): the real Web SDK, with the
  instrumentations wired in. Everything that needs a tracer lives here.

## What lives here

- `src/semconv.ts`: **source of truth** for every name this package emits, and
  pinned by `semconv.test.ts`. A typo in one of these strings is invisible at
  runtime and silently empties someone's dashboard panel. Canonical sets
  (`BROWSER`, `USER_AGENT`, `APP`, `SESSION`, `WEB_EVENT`) are the
  specification's; `AUTOTEL_WEB` holds extensions, each of which **must** extend
  a canonical event name (`browser.web_vital.value`, `app.widget.click.outcome`)
  rather than open a namespace, so spec and extension stay distinguishable and a
  future spec field can take over without a rename.
- `src/emit-event.ts`: the one seam every browser event goes through. Injected
  sink, no-op without one.
- `src/user-interaction.ts`, `src/web-vitals.ts`, `src/long-tasks.ts`: clicks,
  vitals and jank as `app.widget.click`, `browser.web_vital` (one event per
  metric, carrying `name` lower-cased plus `value`, `delta` and `id` — without
  the last two, repeat reports under `reportAllChanges` cannot be deduplicated
  or differenced) and `app.jank` (period and threshold in seconds;
  `frame_count` is omitted because a long-task entry does not report frames).
- `src/web-vitals.ts` attribution: loaded from `web-vitals/attribution`. The
  culprit element (LCP element, largest shift, INP target) shares one `target`
  key; phase durations are in ms like `value`; INP adds `longest_script.*` from
  long-animation-frame. Every URL is reduced to its http(s) origin and path (no credentials, query or fragment),
  redacted, then capped at 1024 characters, in that order: capping first can
  split a value the redactor would have matched. Selectors, function names and
  invokers go through the redactor too.
- `src/session.ts`: `session.id` / `session.previous_id`, plus optional
  `session.start` / `session.end`. A session another SDK owns (`id` provider)
  emits no lifecycle events — claiming it began when we first asked is a guess.
  Ends on idleness (`timeoutMs`, ended at the last activity) or age
  (`maxDurationMs`, ended at the cap); idleness wins a tie. `onStart` / `onEnd`
  fire at exactly the points the events are emitted, inside the same settled,
  re-entry-guarded section, and swallow what they throw. `SessionConfig` is the
  one options type for `init()`, `initFull()` (minus `id`) and
  `configureSession`.
- `src/metrics.ts` (`autotel-web/metrics`): counters, up-down counters and
  histograms on the metrics SDK, its own entry so lean and full mode never
  bundle it. Defaults to `init`/`initFull`'s service, endpoint and release
  through `pageIdentity()` in `browser-context.ts`, recorded with or without
  an endpoint. **Delta temporality**:
  every tab shares one resource, so cumulative series from two tabs read as
  resets. The `create*` helpers resolve their instrument lazily per provider
  generation: module-scope instruments made before `initMetrics()` would
  otherwise stay API no-ops forever. `/v1/metrics` is in
  `selfInstrumentationIgnoreUrls`, so the export is never traced.
- `src/identity.ts`: `identify()` / `clearIdentity()`. `user.id` (from
  `USER` in semconv) plus app attributes, stamped before session and
  caller attributes on spans (both modes), logs and events. Never sent off
  the page; `session.propagate` (wired in `configureSession`, read by
  `baggage.ts` for the header only) is what reaches the API, and a join's own
  `session.id` entry wins over it. Full mode's baggage gate covers fetch
  **and** XHR.
- `src/browser-context.ts`: `browser.*` resource attributes, plus
  `user_agent.synthetic.type: 'test'` when `navigator.webdriver` is set — the
  platform states that outright, so no inference is involved, and it keeps
  automated sessions separable from people's. The rest of `user_agent.*` is
  deliberately unset: deriving it needs a real UA database, every collector
  ships one, and a regex shipped to every visitor is wrong in a way nobody can
  fix without a release.
- `src/frustration.ts`: dead clicks and rage clicks as
  `app.widget.click.frustration`. **The thresholds are the design.** Liveness
  suppresses (mutation <2500ms, scroll <100ms, `selectionchange` <100ms,
  visibility/focus within 1s _either side_ — both sides, because a click that
  opens a tab may only surface as this window blurring, and one that hides the
  tab suspends the check timer); only then does a timeout convict. Anchors,
  modifier keys and repeat clicks never become candidates. Loosening any of this
  produces a "dead click" on working buttons, which teaches people to ignore the
  signal. Dead swipes (touch) are out of scope.
- `src/breadcrumbs.ts`: byte-bounded trail attached to exceptions as
  `exception.breadcrumbs`. Bounded in **bytes**, not entries — one enormous crumb
  is not an entry-count problem — and the newest is never dropped, since it is
  the one nearest the error.
- `src/engagement.ts`: `browser.page_engagement` with scroll depth **and**
  content depth. The initial measurement of a new route is deferred a tick: at
  the instant a route changes the page is still scrolled where the last one left
  it, and crediting the new page with the old page's depth is the bug this
  avoids.
- `src/browser-logs.ts`: `console.*` as OTLP log records. Always calls through
  to the real console **first** — a telemetry failure must never be why a
  developer's `console.log` did not appear.
- `src/sampling.ts` + `src/sampler.ts`: FNV-1a over `session.id`. Monotonic in
  the rate, so raising it mid-incident only ever adds sessions.
  `withoutResourceFetch` drops the per-resource `resourceFetch` spans and
  delegates everything else to the inner sampler, defaulting to the provider's
  own parent-based always-on so an unsampled parent keeps its children unsampled.
- `src/dev-mode.ts`: `isDevelopment()`, read from a bundler-substituted
  `process.env.NODE_ENV` first and the hostname second. The library build must
  leave `process.env.NODE_ENV` in place for the consuming bundler
  (`tsdown.config.ts` `define`, pinned by `dist.test.ts`); rolldown's browser
  platform folds it to a constant otherwise, which fixes the answer for every
  consumer.
- `src/remote-config.ts`: capture settings from a JSON file at a URL the app
  already serves. Untrusted input — only known keys with valid values survive.
  Two merge rules, deliberately different: `resolveCaptureToggles` lets remote
  win **both** ways (a toggle that can only say "off" is not a control), while
  `applyRemoteSuppression` is additive only, because there the failure mode is
  silently losing errors the application asked to see.
- `src/join.ts` (`autotel-web/join`): the vendor-neutral building blocks every
  frontend-SDK join is made of: `enrichSpans()` (vendor → spans: `session`
  assigned to `session.id` and sent as baggage, `onStart` filled, `onFailure`
  filled on failed spans only and withheld if the session rotated, every read
  guarded, once-per-reason diagnostics) and `currentSpanContext()` (spans →
  vendor: active context, else the newest span still in flight, else nothing
  when two traces are live). The live-span list is **module state on purpose**:
  one page-wide list, deduplicated by span id, so re-renders and composed joins
  share it. `autotel-posthog` and `autotel-sentry/browser` are built on it; put
  anything vendor-agnostic here rather than in an adapter. Depends only on
  `@opentelemetry/api` and the baggage module, never on full mode.
  `spanContextOf(error)` reads a `WeakMap` from request object (XHR, fetch
  `Response`) to span context that full mode fills from the instrumentations'
  `applyCustomAttributesOnSpan` hooks. Those hooks run at XHR `loadend`
  (before axios's rejection reaches any `onError`) and after a fetch body is
  read; a fetch error thrown at the headers is still covered by the live list
  because that span has not ended yet. Recording a request also removes it
  from the live list: the XHR instrumentation holds spans ~300ms for resource
  timing, and finished requests must not make errors ambiguous.
- **The owning join's session is the page's session, for every signal.** The
  owner registers its reader with `setJoinSessionProvider` (`src/session.ts`),
  a slot separate from `configureSession`'s `id` (joins are built before
  `init()`, and an explicit `id` still wins). Logs, events, sampling and
  spans all read `getSessionAttributes()`, so filtering by the vendor's
  session finds the whole visit. While the owner's SDK is still starting
  (RUM: ~500ms), ids minted meanwhile are _provisional_: the exporter holds
  non-beacon flushes up to 3s (`awaitingJoinSession`), and logs, events and
  spans are re-stamped at send/export time with `settledSessionId`. Never
  drop records waiting on a session; past the grace, or on the unload
  beacon, they leave with the stand-in. A provisional id is filed once, under
  the vendor session current when it first resolves (`settledAs`), and never
  re-read: the vendor rotates, and a queued or retried record stays in its
  session. Sampling hashes `samplingKeyFor(id)`, the provisional id a vendor
  session took over from, so a visit keeps one decision across its
  recorder starting; a dropped record cannot be re-stamped back.
- **Other vendors' uploads are never traced** (`VENDOR_TELEMETRY_URLS` in
  `src/otlp-endpoint.ts`), in both modes, beside our own collector. Tracing
  them leaked their client keys into span URLs and put extra traces in
  flight. Match on host shape, anchored, so a look-alike path or host on the
  app's own API is never excluded. The same exclusions (collector, vendors,
  `ignoreUrls`) gate full mode's baggage wrapper too: never traced means never
  propagated on, baggage included. Lean mode returns before any header.
- `src/span-exporter.ts`: two independent signal queues (traces, logs) sharing
  one blocked-request count, because that describes the network rather than the
  payload.
- `src/page-hide.ts`: the one unload hook for both modes, on `window` for
  `visibilitychange` (hidden) and `pagehide`. On `window` so it runs after
  every `document` listener, an app's last spans included. The unload flush
  is **newest first, in small requests**: lean beacons in 16 KB runs against a
  shared budget under the browser's ~64 KiB keepalive quota, stopping at the
  first refusal and keeping the older records; full mode turns off the batch
  processor's own hide flush (`disableAutoFlushOnDocumentHide`) and, in
  `flushOnHide` (`src/full-export.ts`), sends a ~12 KB newest batch ahead of
  the rest. One oversized request is refused or cancelled whole.
- `src/url-privacy.ts`: query and fragment off URL attributes by default
  (`url.full`, `http.url`, `http.target`, `http.referrer`,
  `browser.document.url.full`; `url.query`/`url.fragment` dropped; URLs in
  `exception.*` text and the status message). Full mode runs it as a span
  processor ahead of enrichers and exporters; lean mode strips at
  `recordSpan`'s caller. `captureUrlQuery: true` opts out.
- `src/route.ts` + `src/routes.ts` (`autotel-web/routes`): a `route` reader
  stamps `app.screen.name` (canonical) beside identity, on spans at start
  (full) or record (lean), logs and events. The router readers are typed
  structurally, read the URL rather than router state (a back navigation moves
  the URL before loaders finish), cache per URL, and report `/*` for no
  match, never the URL. Clicks, frustration and engagement set
  `app.screen.name` themselves, so they read `screenName()` (route, else
  path); a raw path there would override the route, since caller attributes
  win over ambient ones.
- `src/long-tasks.ts`: `app.jank` from long-animation-frame where the browser
  supports it, with `app.jank.blocking_duration` and
  `app.jank.longest_script.*` (durations in seconds, like `app.jank.period`;
  URL stripped, redacted, capped), else from `longtask`.

## Invariants

- **Events are log records, not spans.** Everything in `WEB_EVENT` goes through
  `emitEvent` (`src/emit-event.ts`) to an OTLP log record. A zero-duration span
  is invisible to log and event dashboards and is noise in trace search, and it
  produces nothing at all in lean mode, which has no tracer provider. The sink
  is injected rather than imported because the emitting modules are read _by_
  the exporter; importing it back would make the cycle real.
- **Full mode borrows only the log half** of `span-exporter`
  (`signals: ['logs']`). Enabling traces there would export every span twice,
  once through the Web SDK and once through the hand-rolled transport.
- **Units follow the convention.** `app.jank.period` and `app.jank.threshold`
  are documented **in seconds**; the browser's 50ms long-task threshold is
  `0.05`, never `50`. Check the JSDoc in `@opentelemetry/semantic-conventions`
  before recording any duration.
- **Canonical names only.** Every name comes from `src/semconv.ts`. Never
  reintroduce `click: x`, `web_vitals.*`, `long_task` or `feature_flag.<key>`.
- **Session-consistent sampling.** Never replace the session hash with per-span
  `Math.random()`: it keeps a tenth of every session and leaves none of them
  reconstructable, which is the opposite of what sampling is for.
- **`sendBeacon` only on unload.** It reports no outcome, so there is nothing to
  retry against. While the page is alive, `fetch` earns its extra bytes with a
  status code.
- **A responseless failure is blocked, not broken.** A request that dies before
  any HTTP status while the browser is online is an ad blocker or CORS. Retrying
  it forever burns battery; after three the exporter waits for `online`.
- **Never emit from inside unsettled state.** `getSessionAttributes` settles and
  persists the new session _before_ announcing the old one, and guards against
  re-entry, because the real sink stamps `session.id` on the record it is
  writing and therefore re-enters this module. Emitting first rolled the same
  expired session over for as long as the stack held. A test double that does
  not read the session back cannot catch this — write one that does.
- **A custom `sampler` replaces `sampleRate` for every signal, not just spans.**
  Honouring both splits them: an always-on sampler with `sampleRate: 0` would
  export spans and silently drop every event. A span sampler cannot be asked
  about a log record, so events go unsampled and the JSDoc says so.
- **Sampling stays consistent without a session.** With `session: false` the
  exporter hashes a private page-scoped key, minted once and never exported. A
  per-record coin flip keeps fragments of every page instead of a share of whole
  ones, which is the failure session-consistent sampling exists to avoid.
- **Sampling covers every signal except metrics, and is wired at both entry points.**
  Metrics are the exception on purpose: a metric is already an aggregate, so
  sampling sessions turns every count into an estimate; and they never carry
  `session.id`, which would make one series per visit.
  `sampleRate` reaches spans, logs and events through the exporter, hashed on
  the same `session.id`. With `session: false` there is no key to be consistent
  about, so the draw is per record — never "keep everything", which makes the
  setting silently inert. Test this _through_ `init`/`initFull`: a test that
  calls `configureExporter` by hand cannot see an entry point that forgets to
  pass the rate.
- **Lean `traceparent` carries the sampling decision.** Its flag is `01` only
  for a session inside `sampleRate`, with or without an exporter, so a
  parent-based server sampler keeps the sessions the browser keeps.
- **Ambient enrichment loses to explicit attributes.** The exporter stamps
  `session.id` on every record, so it must be spread _before_ the caller's own
  attributes. Spread after, it overwrote the id on `session.end` with the
  session that had just started — inverting the one fact that event exists to
  state.
- **One error object is one report.** `recordException` keeps a `WeakSet` of
  error objects, so `captureException(e); throw e` and `console.error(e)`
  followed by a throw are not counted twice.
- **Nothing is dropped before it is delivered.** `sendBeacon` returns `false`
  when it refuses a payload; clear the queue only when it returns `true`.
  Retry exhaustion discards the exhausted batch alone — a batch under retry is
  sent on its own and never merged with the records queued behind it, or one
  bad payload takes the whole visit with it. The unload beacon carries
  `retryBatch` as well as `pending`: the retry timer will never fire again once
  the page is gone.
- **Propagation is opt-in cross-origin, and separate from tracing.** Same-origin
  always; anything else needs `propagateTo`, because an unexpected header
  preflights and a server that does not allow `traceparent` rejects the request
  outright — the tracer breaking the app it observes. The browser span is
  recorded either way: tying it to the injection turned "do not propagate" into
  "do not trace". `privacy` may only subtract from the decision.
- **Reading the telemetry is never telemetry, and the app is never silenced for
  it.** The OTLP paths of the configured endpoint are excluded from tracing and
  propagation in both modes (`src/otlp-endpoint.ts`). The collector's whole
  origin is excluded only when the app declares `collectorOwnsOrigin` — nothing
  in a URL distinguishes a collector that serves its own UI beside `/v1/traces`
  from an OTLP endpoint proxied through the application's own server, and a
  loopback port is as likely to be a dev API server as a collector. Guessing it
  costs the app its own spans. The page's own origin is never excluded whatever
  the declaration says.
- **Instrumentation never throws into the app.** Console patches, breadcrumbs
  and log records swallow their own failures.
- **Lean mode stays dependency-free.** No `@opentelemetry/*` import may reach
  `src/init.ts` or anything it pulls in.
- **SSR-safe.** Every entry point checks for `window`/`document` first.

## Commands

```bash
pnpm --filter autotel-web build
pnpm --filter autotel-web test
pnpm --filter autotel-web type-check
pnpm --filter autotel-web lint
```

Tests that need a DOM start with `// @vitest-environment jsdom`; the default
environment is `node`. `src/test-tracer.ts` is a helper, not a suite — its name
is outside vitest's collection glob on purpose.

## Boundaries

- ✅ **Always**: add new names to `src/semconv.ts` first and pin them in
  `semconv.test.ts`; keep instrumentations independently switchable; return a
  teardown from anything that patches a global.
- ⚠️ **Ask first**: new runtime dependencies (the bundle budget is the product),
  changing frustration thresholds, new subpath exports.
- 🚫 **Never**: emit a homegrown name where a canonical one exists, derive
  `user_agent.*` in the browser, add a second delivery path, or let a full-mode
  import leak into the lean entry.
