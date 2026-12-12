# autotel-hono

OpenTelemetry middleware for [Hono](https://hono.dev): one server span and the HTTP server metrics for each request, using the tracer and meter [autotel](https://www.npmjs.com/package/autotel) set up.

```bash
npm install autotel autotel-hono hono
```

Works with Hono 4.13.13 and later, including Hono 5.

```ts
import { init } from 'autotel';
import { Hono } from 'hono';
import { otel } from 'autotel-hono';

init({ service: 'checkout' });

const app = new Hono();
app.use(otel({ serviceName: 'checkout' }));
app.get('/users/:id', (c) => c.json({ id: c.req.param('id') }));
```

## What you get

- **A server span per request**, named `GET /users/:id`, continuing the caller's `traceparent`. It has the method, `url.full`, `http.route`, the status code and, for a failure, `error.type`. A 5xx marks the span as an error; a 4xx does not.
- **`http.server.request.duration`**, with the method, route and status, and **`http.server.active_requests`**, with the method.
- **The span ends when the body has been sent**, so a streamed or server-sent response is timed in full.
- **Each request named by the endpoint that answered it.** A request to `/users/me` reports `/users/me` when `/users/:id` follows it, and `all('/assets/*')` serving `/assets/logo` reports `/assets/*`. Middleware declares `next`: when an auth check returns 401 in front of `/users/:id`, the span reports `/users/:id`, so you can group refused requests by endpoint. A handler that takes only `c` counts as an endpoint, even under `use()`, so leave `next` off endpoints. `getRoute` overrides the name. The rule holds under `basePath`, `.route()` and `@hono/zod-openapi`.

## Options

| Option                                            | Default                    |                                                                                                                                                                                       |
| ------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `serviceName`, `serviceVersion`                   | none                       | Added to the span and metrics.                                                                                                                                                        |
| `getRoute(c)`                                     | the matched pattern        | The route to report instead, such as an RPC operation name. Return nothing to keep the pattern.                                                                                       |
| `getUrlFull(c)`                                   | the request URL            | The `url.full` to report instead, such as the URL without its query string, so tokens stay out of your backend. Return `undefined` to keep the URL. A throw or `''` omits `url.full`. |
| `spanNameFactory(c)`                              | `` `${method} ${route}` `` | The span name.                                                                                                                                                                        |
| `captureRequestHeaders`, `captureResponseHeaders` | `[]`                       | Header names to record as `http.request.header.*` and `http.response.header.*`.                                                                                                       |
| `captureRequestDuration`, `captureActiveRequests` | `true`                     | Turn either metric off.                                                                                                                                                               |
| `disableTracing`                                  | `false`                    | Metrics only.                                                                                                                                                                         |
| `tracer`, `tracerProvider`, `tracerName`          | autotel's                  | Use your own tracer.                                                                                                                                                                  |
| `meter`, `meterProvider`                          | autotel's                  | Use your own meter.                                                                                                                                                                   |

## Two copies of Hono

If your app and autotel-hono load different copies of Hono, a bundled framework for example, the request is still answered and traced. On Hono 4 the route is still found; on Hono 5 it can't be read across copies and is reported as an empty route. Install one copy of Hono to avoid this.
