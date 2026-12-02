---
'autotel': minor
---

Add `trustIncomingTraceContext`. Set `init({ trustIncomingTraceContext: false })` on a service public clients reach directly and each incoming request starts its own trace: autotel deletes `traceparent`, `tracestate` and `baggage` before `@opentelemetry/instrumentation-http` reads them, on instances autotel loads and ones you pass in `instrumentations`. `instrumentHttp` from `autotel/diagnostics` takes the same option. The default, `true`, continues the caller's trace.
