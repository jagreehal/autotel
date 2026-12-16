---
name: autotel-posthog
description: >
  Use this skill when joining autotel traces to PostHog sessions, replays and events — `joinPostHog()` for both directions in one call, `posthogCompatibility()` to stamp session and replay links onto spans, `autotelBeforeSend()` to put `$trace_id` on PostHog events, and `PostHogSubscriber` for server-side `track()` and MCP Analytics. Covers the async-context trap that silently drops the join after the first `await`.
---

# autotel-posthog

PostHog knows which recorded session a moment belongs to and who is behind it. autotel knows which trace explains that moment. This package is the join, in both directions, and it depends on no PostHog package: it reads the public browser API structurally off whatever instance is on the page.

One package covers PostHog end to end. The browser join is on `autotel-posthog`; server-side product events are on `autotel-posthog/subscriber`.

## Setup

The two entry points need different things, so install the half you use.

```bash
# Browser join
npm install autotel-posthog posthog-js autotel-web

# Server events
npm install autotel-posthog posthog-node autotel autotel-subscribers
```

`autotel-web` is required rather than optional: the root entry imports `autotel-web/baggage` at module scope for the session hop. `posthog-js` is never bundled, because two copies on one page means two session managers and two answers to `get_session_id()`, which breaks the join this package exists to make.

## Core Patterns

### One call wires both directions

```typescript
import posthog from 'posthog-js';
import { initFull } from 'autotel-web/full';
import { joinPostHog } from 'autotel-posthog';

posthog.init('<key>');

initFull({
  service: 'web',
  endpoint: 'https://collector.example.com/v1/traces',
  spanEnrichers: [joinPostHog(posthog)],
});
```

`joinPostHog` appends to any `before_send` chain the app already has rather than replacing it, and calling it again under strict mode, HMR or a re-render does not stack another copy.

Add `traceUrl` and PostHog events carry a link rather than ids to join on:

```typescript
joinPostHog(posthog, {
  traceUrl: ({ traceId }) => `https://traces.example.com/${traceId}`,
  featureFlags: ['new-checkout'],
});
```

### Use `spanEnrichers`, never `spanProcessor`

`spanProcessor` replaces the pipeline autotel builds, so passing an enricher there switches off the export you just configured.

### Trace → PostHog, on its own

```typescript
import { posthogCompatibility } from 'autotel-posthog';

initFull({ service: 'web', endpoint, spanEnrichers: [posthogCompatibility()] });
```

| Attribute            | Source                                                    | On which spans                |
| -------------------- | --------------------------------------------------------- | ----------------------------- |
| `session.id`         | `posthog.get_session_id()`                                | Every span                    |
| `user.id`            | `posthog.get_distinct_id()`                               | Every span                    |
| `session.replay.url` | `posthog.get_session_replay_url({ withTimestamp: true })` | Spans that recorded an error  |
| `feature_flag.*`     | `posthog.getFeatureFlag(key, { send_event: false })`      | Every span, for keys you name |

Identity is read when the span **starts**. PostHog rotates a session after 30 minutes idle and `identify()` can land mid-request, so a long span asking at the end would be filed under whoever the visitor had become. The replay link is decided at the end, because only the end knows whether the span failed, and it is withheld if the session rotated in between.

The link appears only when `sessionRecordingStarted()` is true. `get_session_replay_url()` composes a URL from the session id whether or not anything was recorded, so replay being disabled or sampled out would otherwise produce a link landing on an empty player.

### Name feature flags, never harvest them

```typescript
posthogCompatibility({ featureFlags: ['new-checkout'] });
```

Every flag is another attribute on every span. Naming them keeps an analytics convenience from becoming a cardinality bill. A flag PostHog has no opinion on yet is omitted — recording it as `false` would make "off" and "unknown" the same reading. One that genuinely evaluated to `false` is kept, because that is an answer and comparing the two groups is the point.

The join stores passive context as `posthog.feature_flags` JSON. It emits no
OTel evaluation or PostHog exposure and leaves canonical fields for actual decisions.
Use `recordPostHogFlag(snapshot, key, { contextId })` from
`autotel-posthog/feature-flags` at server branches. It reads one existing snapshot,
returns its exact boolean/variant/undefined answer, and records a canonical event.
Missing is unknown, never off; PostHog still owns exposure events. Use
`recordFeatureFlag` from `autotel/feature-flags` for other SDKs or browser sinks.
A span holds its first evaluation; every decision has its own correlated log.
Devtools Compare and MCP `compare_feature_flags` read those logs, so second flags
and boolean off are included. Missing exact spans give unknown outcomes.

### PostHog → trace, on its own

```typescript
import { autotelBeforeSend } from 'autotel-posthog';

posthog.init('<key>', { before_send: [autotelBeforeSend()] });
```

Stamps `$trace_id`, `$span_id` and, with `traceUrl`, `$trace_url` on every event, using the same property names the server-side subscriber writes. Events an earlier hook dropped stay dropped, because `null` in a `before_send` chain means the page suppressed the event deliberately.

### The `await` trap

The browser has no `AsyncLocalStorage`, so OpenTelemetry's active context is gone by the first `await` — which is exactly where the events worth joining fire.

```typescript
await span('checkout.click', async () => {
  await fetch('/checkout', { method: 'POST' });
  // The active span is already gone here. joinPostHog still finds it.
  posthog.capture('checkout_failed', { message: 'Card declined' });
});
```

`joinPostHog` falls back to the most recent span it has seen start and not yet end, so no Zone.js and no manual `context.with()`. It refuses to guess when guessing could be wrong: two overlapping user actions each start their own trace, and with no active context nothing says which one an event belongs to, so nothing is added rather than a trace id pointing at an unrelated request. Development says so in the console and names the fix.

The fix is to read the ids while the span is still active:

```typescript
import { traceProperties } from 'autotel-posthog';

await span('checkout.click', async () => {
  const trace = traceProperties();
  await fetch('/checkout', { method: 'POST' });
  posthog.capture('checkout_failed', { ...trace, message: 'Card declined' });
});
```

`traceProperties()` returns `{}` when nothing is being traced, so the spread is always safe, and a property the caller set is never overwritten.

A failed request reported after it finished (TanStack Query's `onError`, a `catch` after `await`) needs the error itself, because PostHog's `before_send` never sees the error object. `traceProperties(error)` reads the request's trace from `error.request` (axios), `error.response` (ky, ofetch) or `error.cause`:

```typescript
onError: (error) => posthog.captureException(error, traceProperties(error));
```

`autotelBeforeSend()` on its own falls back to `currentSpanContext()` from `autotel-web/join`, so it recovers the span after an `await` whenever any join enricher is on the page. Pass `fallbackSpanContext` to replace that.

### Carry the session to the server

`joinPostHog` copies PostHog's session id onto subsequent same-origin fetches as W3C `baggage` (`propagateSession`, default on). The backend stamps it on the handler span:

```typescript
init({ service: 'api', endpoint, baggage: { keys: ['session.id'] } });
```

`keys` writes `session.id` and nothing else the client sends; `baggage: true` would write `baggage.session.id`. Distinct id stays off, because it can be an email.

### Server-side product events

```typescript
import { Event } from 'autotel/event';
import { PostHogSubscriber } from 'autotel-posthog/subscriber';

const events = new Event('checkout', {
  subscribers: [
    new PostHogSubscriber({ apiKey: process.env.POSTHOG_API_KEY! }),
  ],
});
```

`track()` events carry `$trace_id` and `$span_id`, the same names the browser hook writes, so an event points back at its trace whichever side captured it. Needs `autotel-subscribers` alongside for the `EventSubscriber` base.

### MCP Analytics

Give `init()` a `PostHogSubscriber` and turn on `trackCalls` in `instrumentMcpServer` (`autotel-mcp-instrumentation`). The subscriber renames each request's event to PostHog's `$mcp_*` event, and a failed call also sends an `$exception`:

```typescript
init({
  service: 'orders-mcp',
  subscribers: [
    new PostHogSubscriber({
      apiKey: process.env.POSTHOG_API_KEY!,
      serverless: true, // in a function: the answer waits for PostHog, 3 s at most
    }),
  ],
});

instrumentMcpServer(server, {
  trackCalls: { content: true }, // arguments, results and error text, redacted
  sessionHandles: true,
  captureIntent: true,
  captureModel: true,
  reportMissingTools: true,
});
```

A call with a `userId` (from `identify`) belongs to that person; any other is personless, under its session id.

### Without the OpenTelemetry pipeline

The minimal `autotel-web` build writes straight to OTLP and has no processor pipeline to hang an enricher on. Give it the session id directly:

```typescript
import { init } from 'autotel-web';
import { posthogSessionId } from 'autotel-posthog';
import posthog from 'posthog-js';

init({ service: 'web', session: { id: () => posthogSessionId(posthog) } });
```

Pass the instance you import. Only the loader snippet sets `window.posthog`.

## When nothing shows up

Every failure is quiet on purpose — a missing PostHog, a rotated session, replay switched off all produce no attribute. `debug` is on by default in development and silent in production, and each exit says why once per reason.

A page is in one of three states, and only the last answers questions: no `posthog` at all, the loader snippet's array stub, or the loaded library, which still returns an empty session id until it finishes initializing. Every call is guarded for all three.

### Testing end to end

`posthog-js` drops bots, headless Chrome included, **before** `before_send` runs, so a Playwright or Puppeteer test sees no events and no stamping, with no error to explain it:

```typescript
await page.evaluate(() =>
  window.posthog.set_config({ opt_out_useragent_filter: true }),
);
```

PostHog still classifies that traffic as a bot server-side, so filter it out of your own analysis rather than leaving this in production code.

## Review Checklist

- `spanEnrichers`, not `spanProcessor`
- Feature flags named explicitly, never harvested
- `traceProperties()` used where a capture follows an `await`, rather than trusting the active context
- `traceProperties(error)` on `captureException` for errors from failed requests
- One copy of `posthog-js` on the page
- `baggage: { keys: ['session.id'] }` on the server when the session should reach handler spans
- Bot filtering turned off only on the instance under test

## Which session id wins

Where PostHog has a session id it replaces the one `autotel-web` mints, because PostHog's id is what the replay, the funnels and the person profile are keyed on. That covers every signal: spans, baggage, logs and events. Where PostHog has none yet the local id stands, since spans with no session are worse than spans with a session only autotel knows about. `user.id` and the rest are filled, never overwritten.

With another recorder on the page (Datadog RUM through `joinDatadog`), the join created first owns `session.id`; the other records its id as `<name>.session.id`. Create the error tracker's join first.

`joinPostHog` is built on `autotel-web/join` (`enrichSpans`, `currentSpanContext`), the same blocks an app uses to join any other SDK.
