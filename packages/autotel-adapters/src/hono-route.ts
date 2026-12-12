import type { Context } from 'hono';
import type { RouterRoute } from 'hono/types';

/*
 * Which route a Hono request was for. Shared by autotelMiddleware here and
 * otel() in autotel-hono, so both name a request the same way. Reading the
 * routes is left to each caller: what to do when another copy of Hono built
 * the request differs between them.
 */

/**
 * The template of the route the request was for, from the routes it matched
 * (`matchedRoutes(c)`), or undefined when there are none. A
 * handler that declares `next` can pass the request on, so it is middleware
 * (`bearerAuth(c, next)`, a validator); one that takes only `c` is an
 * endpoint. An endpoint that answered names the route, whatever its path or
 * method (`all('/assets/*')` serving `/assets/logo`). Middleware that answered
 * (an auth 401) names the endpoint it stood in front of: the first later one,
 * as the router would have tried it first. Leave `next` off an endpoint: an
 * unused `next` makes it read as middleware.
 */
export function honoEndpointRoute(
  c: Context,
  routes: RouterRoute[],
): string | undefined {
  const ran = routeIndexReached(c);
  const answered = routes[ran];
  if (!answered || !passesOn(answered)) return answered?.path;
  return (routes.slice(ran + 1).find((route) => !passesOn(route)) ?? answered)
    .path;
}

/** Whether a route's handler declares `next`, seen through a sub-app's wrapper. */
function passesOn(route: RouterRoute): boolean {
  let handler = route.handler;
  // Each `.route()` into a sub-app with its own onError adds a wrapper, and
  // each wrapper keeps only the one beneath it, so nested mounts need a loop.
  for (;;) {
    // SAFETY: Hono's wrapper keeps the handler it wraps under this key
    // (COMPOSED_HANDLER); a handler that is not a wrapper leaves it undefined.
    const inner = (handler as { __COMPOSED_HANDLER?: RouterRoute['handler'] })
      .__COMPOSED_HANDLER;
    if (!inner) return handler.length >= 2;
    handler = inner;
  }
}

const deepestRoute = new WeakMap<object, { deepest: number }>();

/**
 * Start recording which handlers a request reaches; call it before `next()`.
 * Hono 5 restores `c.req.routeIndex` when `next()` returns, so this records
 * every assignment. Stacked middlewares share one record per request.
 */
export function trackHonoRoute(c: Context): void {
  const req = c.req;
  if (deepestRoute.has(req)) return;
  let current = req.routeIndex;
  const record = { deepest: current };
  try {
    Object.defineProperty(req, 'routeIndex', {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (value: number) => {
        current = value;
        if (value > record.deepest) record.deepest = value;
      },
    });
    deepestRoute.set(req, record);
  } catch {
    // A request that refuses the accessor falls back to `routeIndex` alone.
  }
}

/** The deepest handler index the request reached. */
function routeIndexReached(c: Context): number {
  return Math.max(deepestRoute.get(c.req)?.deepest ?? -1, c.req.routeIndex);
}
