---
'autotel-hono': minor
'autotel-adapters': minor
'autotel-subscribers': patch
---

Hono 5 support, with Hono 4.13.13 and later still supported. Both Hono integrations name each request by the endpoint that answered it. When an auth check or other middleware answers first, the route names the endpoint behind it, so you can group refused requests by endpoint. Nested `.route()` mounts and `@hono/zod-openapi` routes report their full template. `autotel-adapters/hono` exports the shared rule as `trackHonoRoute` and `honoEndpointRoute`.

`autotel-hono` adds a `getUrlFull` option that keeps query tokens out of `url.full`, omits `http.response.status_code` when an error escapes the middleware, and ships a README.

`autotel-subscribers`: the README explains when a message needs a transactional outbox.
