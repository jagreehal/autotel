# autotel-posthog

Join autotel traces to PostHog sessions, replays and events. One session id, and a link in both directions.

PostHog knows two things a tracer cannot work out for itself: which recorded session a page view belongs to, and which person is behind it. autotel knows which trace explains a given moment. This package is the join, and it depends on no PostHog package to make it — the methods it reads are the public browser API, read structurally off whatever instance is on the page.

It is also where `PostHogSubscriber` lives, so one package covers PostHog end to end: the browser join on `autotel-posthog`, product events from the server on `autotel-posthog/subscriber`.

## Install

The two entry points need different things, so install the half you use.

```bash
# Browser join — needs the SDK whose session you are joining
npm install autotel-posthog posthog-js autotel-web

# Server events
npm install autotel-posthog posthog-node autotel autotel-subscribers
```

Peers are declared optional so the half you skip does not warn about packages it
will never import — with one exception. `autotel-web` is **required**: the root
entry's `joinPostHog` imports `autotel-web/baggage` at module scope for the
session hop, and a peer the entry point always imports is not optional. Server
events live behind `autotel-posthog/subscriber`, which does not pull it in.

`posthog-js` is not bundled: two copies on one page means two session managers
and two different answers to `get_session_id()`, which would break the join this
package exists to make.

## The short version

One call wires both directions — PostHog's half itself, and the enricher for the tracer's half:

```ts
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

`joinPostHog` appends its hook to any `before_send` chain the app already has rather than replacing it, and calling it again — strict mode, HMR, a re-render — does not stack up another copy.

Add `traceUrl` and PostHog events carry a link, not just ids to join on:

```ts
spanEnrichers: [
  joinPostHog(posthog, {
    traceUrl: ({ traceId }) => `https://traces.example.com/${traceId}`,
    featureFlags: ['new-checkout'],
  }),
],
```

Everything below is what `joinPostHog` does, for anyone who wants the halves separately.

## The halves, separately

### Trace → PostHog

`posthogCompatibility()` is a span enricher. It stamps the PostHog session and person onto spans, and on spans that failed, a replay link deep-linked to the moment it broke.

```ts
import { initFull } from 'autotel-web/full';
import { posthogCompatibility } from 'autotel-posthog';

initFull({
  service: 'web',
  endpoint: 'https://collector.example.com/v1/traces',
  spanEnrichers: [posthogCompatibility()],
});
```

| Attribute               | Source                                                    | On which spans                |
| ----------------------- | --------------------------------------------------------- | ----------------------------- |
| `session.id`            | `posthog.get_session_id()`                                | every span                    |
| `user.id`               | `posthog.get_distinct_id()`                               | every span                    |
| `session.replay.url`    | `posthog.get_session_replay_url({ withTimestamp: true })` | spans that recorded an error  |
| `posthog.feature_flags` | `posthog.getFeatureFlag(key, { send_event: false })`      | every span, for keys you name |

Identity is read when the span **starts**, not when it ends. PostHog rotates a session after 30 minutes idle and `identify()` can land mid-request; a long span asking at the end would be filed under whoever the visitor had become by then. The replay link is the one thing decided at the end, because only the end knows whether the span failed — and it is withheld if the session rotated in between, since the link would point at a recording the span has nothing to do with.

Flags land under the **canonical** OpenTelemetry convention (`feature_flag.key`, `feature_flag.result.value`, `feature_flag.result.variant`, `feature_flag.provider.name`, `feature_flag.context.id`), plus one `feature_flag.evaluation` event per flag, because span attributes hold a single flag. A multivariate flag's answer is its variant's name, so it goes on as `feature_flag.result.variant`; a boolean flag goes on as `feature_flag.result.value`. Your backend can then answer "error rate by variant" directly, and group results across flags.

Flags are read with `send_event: false`, so labelling a span sends no `$feature_flag_called` event and never counts as an experiment exposure. Exposure stays where your code reads the flag.

A flag that evaluates to `false` is kept: "not in the variant" is an answer, and comparing the two groups is the whole point. Only a flag PostHog has no opinion on is omitted — recording that as `false` would make "off" and "unknown" the same reading.

Use `spanEnrichers`, not `spanProcessor`. The latter _replaces_ the pipeline autotel builds, so passing an enricher there switches off the export you just configured.

An error span now carries a link to the replay at the second it broke, in whatever backend the spans land in — so "a slow span" becomes "watch the person it was slow for" without leaving the trace view.

The link appears only when `posthog.sessionRecordingStarted()` is true. `get_session_replay_url()` composes a URL from the session id whether or not anything was recorded, so replay being disabled, sampled out, or simply not started yet would otherwise produce a link that lands on an empty player — and one dead link is enough to stop people trusting the ones that work. An instance too old or too stubbed to answer produces no link rather than a confident wrong one.

#### Feature flags are named, never harvested

```ts
posthogCompatibility({ featureFlags: ['new-checkout'] });
```

Every flag is another attribute on every span. Naming them is what keeps an analytics convenience from becoming a cardinality bill. A flag PostHog has no opinion on yet is omitted; one that evaluated to `false` is kept, because that is an answer.

### PostHog → trace

`autotelBeforeSend()` is a PostHog `before_send` hook. It stamps `$trace_id`, `$span_id` and — when you supply `traceUrl` — `$trace_url` on every PostHog event from the span in progress, using the same property names autotel's server-side subscriber already writes.

```ts
import posthog from 'posthog-js';
import { autotelBeforeSend } from 'autotel-posthog';

posthog.init('<key>', { before_send: [autotelBeforeSend()] });
```

A `$exception` or a funnel drop-off in PostHog now names the trace that explains it. Events an earlier hook dropped stay dropped: `before_send` is a chain, and `null` means the page suppressed the event deliberately.

#### Events captured after an `await`

The browser has no `AsyncLocalStorage`, so OpenTelemetry's active context is gone by the first `await` — which is exactly where the events worth joining fire:

```ts
await span('checkout.click', async () => {
  await fetch('/checkout', { method: 'POST' });
  // The active span is already gone here. joinPostHog still finds it.
  posthog.capture('checkout_failed', { message: 'Card declined' });
});
```

`joinPostHog` falls back to the most recent span it has seen start and not yet end, so no Zone.js and no manual `context.with()`. The active context wins when there is one, and a span that already ended is never used.

It refuses to guess when guessing could be wrong. Two overlapping user actions each start their own trace, and with no active context there is nothing to say which one an event belongs to — so nothing is added rather than a trace id pointing at an unrelated request. In development it says so in the console, and names the fix.

The fix is one line. Read the ids while the span is still active, before the first `await`, and spread them onto the capture:

```ts
import { traceProperties } from 'autotel-posthog';

await span('checkout.click', async () => {
  const trace = traceProperties();
  await fetch('/checkout', { method: 'POST' });
  posthog.capture('checkout_failed', { ...trace, message: 'Card declined' });
});
```

For a failed request reported after it finished (a TanStack Query `onError`, a `catch` after `await`), pass the error: PostHog's `before_send` never sees the error object, so the request's trace has to travel with the capture:

```ts
onError: (error) => posthog.captureException(error, traceProperties(error));
```

`traceProperties()` returns `{}` when nothing is being traced, so the spread is always safe, and a property the caller set is never overwritten — explicit always wins. `$trace_url` is still added for you.

`autotelBeforeSend()` on its own falls back to `currentSpanContext()` from `autotel-web/join`, so it recovers the span after an `await` whenever any join enricher is on the page. Pass `fallbackSpanContext` to replace that.

`joinPostHog` is built from `autotel-web/join`, the same building blocks you can use to join any other frontend SDK: see [Join any frontend SDK](https://jagreehal.github.io/autotel/integrations/join/).

## Record decisions separately from passive context

`featureFlags: ['new-checkout']` on the browser join stores an allowlisted
`posthog.feature_flags` JSON snapshot. It sends neither an OTel evaluation nor
a PostHog exposure, and leaves canonical span attributes for the code that branches.
This replaces the previous behavior that emitted evaluations on every span.
For browser decisions, call `recordFeatureFlag` from `autotel/feature-flags` with
an explicit sink whose `track` emits a correlated log through `autotel-web`.

On the server, use an existing evaluated snapshot at the branch:

```ts
import { recordPostHogFlag } from 'autotel-posthog/feature-flags';

const flags = await posthog.evaluateFlags(user.id);
const checkout = recordPostHogFlag(flags, 'new-checkout', {
  contextId: user.id,
});
if (checkout === 'treatment') await newCheckout();
posthog.capture({ distinctId: user.id, event: 'checkout', flags });
```

The helper makes no vendor request. It returns the SDK's exact boolean, variant
string, or `undefined`, records one canonical evaluation, and leaves PostHog's
exposure handling intact. Missing is recorded as unknown with no value, never as
false; exceptions remain exceptions. Supply `errorType` / `errorMessage` only
when the application knows why a result is unavailable. `sink` accepts an
explicit trace context; without one it uses the active span. `version` and
`setId` accept known provider metadata, never a guessed version.

Devtools shows every evaluation beside its span and in **Compare → Feature flag
decisions**, including flags evaluated after the first one. MCP's
`compare_feature_flags` provides the same grouping with exact span outcomes.
Absent spans mean unknown latency and error rate. Counts reflect the retained
window (MCP samples), and correlation does not establish causation.

## When nothing shows up

Every failure here is quiet on purpose — a missing PostHog, a rotated session, replay switched off all just produce no attribute. That is right in production and useless while wiring it up, so each exit says why, once per reason:

`debug` is on by default in development and silent in production — `process.env.NODE_ENV` where a bundler substituted one, a localhost page otherwise. A diagnostic nobody switches on is a diagnostic nobody reads. `debug: false` silences it anywhere; `debug: true` forces it on.

### Testing it end to end

`posthog-js` drops bots — headless Chrome included — **before** `before_send` runs, so a Playwright or Puppeteer test sees no events and no stamping, with no error to explain it. Turn the filter off on the instance under test only:

```ts
await page.evaluate(() =>
  window.posthog.set_config({ opt_out_useragent_filter: true }),
);
```

PostHog still classifies that traffic as a bot server-side, so filter it out of your own analysis rather than leaving it in production code.

## Server hop

`joinPostHog` copies PostHog's session id onto subsequent same-origin fetches as W3C `baggage` (`propagateSession`, default on). The backend then stamps that id on the handler span:

```ts
init({ service: 'api', endpoint, baggage: { keys: ['session.id'] } });
```

`keys` writes `session.id` and no other client-sent key. `baggage: true` would write `baggage.session.id`. Distinct id stays off; it can be an email. Pass `propagateSession: false` to skip the header.

Server events join the same session when the events config copies the key too:

```ts
init({
  service: 'api',
  endpoint,
  baggage: { keys: ['session.id'] },
  events: {
    includeTraceContext: true,
    enrichFromBaggage: { allow: ['session.id'] },
  },
  subscribers: [new PostHogSubscriber({ apiKey })],
});
```

`PostHogSubscriber` sends `session.id` as `$session_id`, so `track('transfer.failed')` on the server sits in the visitor's session and replay. An event with no `userId` is sent personless (`$process_person_profile: false`) under the session id, or a fresh UUID when there is none, so userless events never share a profile; the session still leads to the person who browsed.

Needs `autotel` 7.0.1 or later: earlier versions read the empty string as "off" and the attribute never landed.

Docs: [PostHog join](https://jagreehal.github.io/autotel/integrations/posthog/). Worked example: [`apps/example-posthog`](../../apps/example-posthog).

## Product events from the server

```ts
import { Event } from 'autotel/event';
import { PostHogSubscriber } from 'autotel-posthog/subscriber';

const events = new Event('checkout', {
  subscribers: [
    new PostHogSubscriber({ apiKey: process.env.POSTHOG_API_KEY! }),
  ],
});
```

Server-side `track()` events go to PostHog carrying `$trace_id` and `$span_id` — the same property names the browser hook writes, so an event points back at its trace whichever side captured it. Needs `autotel-subscribers` alongside it, for the `EventSubscriber` base it extends.

### MCP calls

With `trackCalls` on ([autotel-mcp-instrumentation](https://www.npmjs.com/package/autotel-mcp-instrumentation)), this subscriber sends each MCP call in the shape [PostHog's MCP Analytics](https://posthog.com/docs/mcp-analytics) reads. In a serverless function, also pass `serverless: true` to `PostHogSubscriber`, so the answer waits for PostHog to have the events, for 3 seconds at most.

| The call                             | PostHog event                                                      |
| ------------------------------------ | ------------------------------------------------------------------ |
| A tool call that finished or failed  | `$mcp_tool_call`                                                   |
| A tool call that paused for input    | `$mcp_input_required`                                              |
| An agent asking for a tool you lack  | `$mcp_missing_capability`                                          |
| A resource read                      | `$mcp_resource_read`                                               |
| A prompt                             | `$mcp_prompt_get`                                                  |
| A tool you do not have               | `$mcp_unknown_tool`                                                |
| A listing of tools                   | `$mcp_tools_list`                                                  |
| A listing of resources or prompts    | `$mcp_resources_list`, `$mcp_prompts_list`                         |
| A 2025-era handshake                 | `$mcp_initialize`                                                  |
| Any of these that failed             | Also an `$exception`, for Error Tracking (not for an unknown tool) |
| A call accepted as a background task | `mcp.tool_call`, unmapped                                          |

For the same data PostHog's own `@posthog/mcp` collects, turn on the options it has on by default:

```typescript
instrumentMcpServer(server, {
  trackCalls: { content: true }, // arguments, results and error text
  sessionHandles: true,
  captureIntent: true,
  captureModel: true,
  reportMissingTools: true,
});
```

Not sent: `$mcp_client_capabilities` and `$mcp_error_status`, the raw request and response of handshakes and listings, PostHog's `$mcp_feedback` tool, and person properties or groups from `identify`.

A call with a `userId` belongs to that person. Any other is personless, under its session id. autotel hashes a session id it did not issue, because that id could identify someone. It sends a browser session's UUID from baggage as it is, which links the call to its replay.

## Without the OpenTelemetry pipeline

The minimal `autotel-web` build writes spans straight to OTLP and has no processor pipeline to hang an enricher on. Give it the session id directly:

```ts
import { init } from 'autotel-web';
import { posthogSessionId } from 'autotel-posthog';
import posthog from 'posthog-js';

init({ service: 'web', session: { id: () => posthogSessionId(posthog) } });
```

Pass the instance you import. Only the loader snippet sets `window.posthog`.

## Three states, one of which answers questions

A page is in one of three states, and only the last one can be asked anything:

1. no `posthog` on the page at all,
2. the loader snippet's array stub, which queues calls made before the real library arrives and has none of these methods,
3. the loaded library — which still returns an empty session id until it finishes initializing.

Every call this package makes is guarded for all three. Analytics that is still starting up never throws inside a fetch handler, and never produces an attribute that means nothing.

## Which session id wins

Where PostHog has a session id, it replaces the one `autotel-web` mints for itself. PostHog's id is what the replay, the funnels and the person profile are all keyed on, so a span carrying any other id links to nothing. Where PostHog has none yet, the locally minted id stands, because spans with no session at all are worse than spans with a session only autotel knows about.

`user.id` and the rest are filled, never overwritten — a span that set them already knows something this package does not.

## License

Apache-2.0
