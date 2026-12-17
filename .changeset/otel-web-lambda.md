---
'autotel': patch
'autotel-backends': patch
'autotel-cli': patch
'autotel-cloudflare': patch
'autotel-drizzle': patch
'autotel-edge': patch
'autotel-mcp': patch
'autotel-mongodb': patch
'autotel-web': minor
'autotel-aws': minor
---

OpenTelemetry SDK 3.2, OTLP exporters and instrumentations 0.303, auto-instrumentations-node 0.85 and resource-detector-gcp 0.62. Peer ranges for the 0.x packages move to the new minor. autotel-mongodb leaves `db.collection.name` off collection-less commands such as `ping` on both drivers.

autotel-web:

- `route` puts the route template on every span, log and event as `app.screen.name`. `autotel-web/routes` reads it from React Router, TanStack Router or Vue Router. Web vitals keep the screen their navigation started on.
- URL attributes keep origin and path by default. Set `captureUrlQuery: true` to keep query strings and fragments.
- On page hide the newest spans go first, in requests that fit the browser's unload quota.
- `app.jank` uses long-animation-frame where available and names the script that ran longest.
- An error captured and then rethrown reports once.

autotel-aws:

- SQS, SNS and EventBridge invocations are `CONSUMER` spans with `messaging.*` attributes in the producer's trace. EventBridge events get `faas.trigger: pubsub`.
- Trace context comes from SQS and SNS message attributes, the SNS envelope in an SQS body, EventBridge `detail._traceContext`, `AWSTraceHeader`, and headers in any case.
- `traceLambda` records `captureResponse` and exception attributes like `wrapHandler`, and `tracingMiddleware` flushes before Lambda freezes.
- `EventBridgeLambdaEvent` takes its `detail` type as a parameter.
