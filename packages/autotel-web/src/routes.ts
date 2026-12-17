/**
 * Route readers for `init({ route })` and `initFull({ route })`: each returns
 * the matched route template of the current URL, recorded as
 * `app.screen.name`.
 *
 * They read the URL and ask the router what it matches, rather than reading
 * the router's current state: a back or forward navigation changes the URL
 * before the router's loaders or guards finish, and spans started meanwhile
 * belong to the page the URL names. Each caches the answer per URL, because
 * it runs for every record.
 *
 * Every router is typed structurally, so this entry depends on none of them.
 * A URL no route matches reports `/*`: one name for every not-found page,
 * never the URL itself.
 */
import type { RouteName } from './route';

export type { RouteName } from './route';

const NOT_FOUND = '/*';

/** Calls `compute` only when one of `key` changes (compared by identity). */
function perKey(
  read: () => { key: unknown[]; compute: () => string } | undefined,
): RouteName {
  let lastKey: unknown[] | undefined;
  let last: string | undefined;
  return () => {
    const current = read();
    if (current === undefined) return undefined;
    const same =
      lastKey?.length === current.key.length &&
      current.key.every((part, index) => part === lastKey![index]);
    if (!same) {
      // Computed first: a router that throws mid-navigation is asked again
      // next time, not cached as having answered.
      last = current.compute();
      lastKey = current.key;
    }
    return last;
  };
}

function resolve<T>(router: T | (() => T | undefined)): T | undefined {
  // SAFETY: a router instance is an object, never a function, so a function
  // here is the lazy form.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- telling the lazy form from an instance; neither router type is ours to brand
  return typeof router === 'function'
    ? (router as () => T | undefined)()
    : router;
}

/** One match from React Router's `matchRoutes`, as read here. */
interface ReactRouterMatch {
  route: { path?: string };
}

export interface ReactRouterRouteOptions<Route> {
  /** The route objects the router was created with. */
  routes: Route[];
  /** `matchRoutes` from `react-router` (or `react-router-dom` in v6). */
  matchRoutes: (
    routes: Route[],
    location: string,
    basename?: string,
  ) => readonly ReactRouterMatch[] | null;
  /** The router's `basename`, when it has one. */
  basename?: string;
}

/** Joins the paths of a match chain; pathless layout and index routes add nothing. */
export function reactRouterTemplate(
  matches: readonly ReactRouterMatch[],
): string {
  const segments: string[] = [];
  for (const { route } of matches) {
    const path = route.path;
    if (!path) continue;
    if (path.startsWith('/')) segments.length = 0;
    segments.push(path.replaceAll(/^\/+|\/+$/g, ''));
  }
  return `/${segments.filter(Boolean).join('/')}`;
}

/**
 * React Router 6, 7 and 8, for routers that keep the route in the URL path
 * (`createBrowserRouter`, `<BrowserRouter>`). Not hash or memory routers.
 *
 * @example
 * ```ts
 * import { createBrowserRouter, matchRoutes } from 'react-router';
 * initFull({ service: 'web', route: reactRouterRoute({ routes, matchRoutes }) });
 * ```
 */
export function reactRouterRoute<Route>(
  options: ReactRouterRouteOptions<Route>,
): RouteName {
  return perKey(() => {
    const pathname = globalThis.location?.pathname;
    if (pathname === undefined) return undefined;
    return {
      key: [pathname],
      compute: () => {
        const matches = options.matchRoutes(
          options.routes,
          pathname,
          options.basename,
        );
        return matches ? reactRouterTemplate(matches) : NOT_FOUND;
      },
    };
  });
}

/**
 * The router core that `@tanstack/react-router`, `solid-router` and
 * `vue-router` share.
 */
export interface TanStackRouterLike<Location = unknown> {
  history: { location: Location };
  parseLocation(location: Location): { pathname: string; search: unknown };
  matchRoutes(
    pathname: string,
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- TanStack's search type comes from the app's route tree; it is passed straight back
    search?: unknown,
  ): readonly { fullPath: string; routeId: string }[];
}

/** TanStack's `rootRouteId`: an unmatched URL matches the root alone. */
const TANSTACK_ROOT = '__root__';

/**
 * TanStack Router. Pass a function when the router is created after
 * `init`; until it returns one, no route is recorded.
 *
 * @example
 * ```ts
 * initFull({ service: 'web', route: tanStackRouterRoute(() => router) });
 * ```
 */
export function tanStackRouterRoute<Location>(
  router:
    | TanStackRouterLike<Location>
    | (() => TanStackRouterLike<Location> | undefined),
): RouteName {
  return perKey(() => {
    const current = resolve(router);
    if (!current) return undefined;
    // `parseLocation` removes the basepath and applies rewrites, and the
    // history location covers hash and memory history too.
    const { pathname, search } = current.parseLocation(
      current.history.location,
    );
    return {
      key: [current, pathname],
      compute: () => {
        const match = current.matchRoutes(pathname, search).at(-1);
        if (!match || (match.routeId === TANSTACK_ROOT && pathname !== '/'))
          return NOT_FOUND;
        return match.fullPath;
      },
    };
  });
}

/** The part of a Vue Router instance read here. */
export interface VueRouterLike {
  options: { history: { location: string } };
  resolve(to: string): {
    matched: readonly { path: string; aliasOf?: { path: string } }[];
  };
}

/**
 * Vue Router 4 and later. An alias reports the route it aliases, so both URLs
 * group together.
 *
 * @example
 * ```ts
 * initFull({ service: 'web', route: vueRouterRoute(router) });
 * ```
 */
export function vueRouterRoute(
  router: VueRouterLike | (() => VueRouterLike | undefined),
): RouteName {
  return perKey(() => {
    const current = resolve(router);
    if (!current) return undefined;
    // The history location excludes the base, and moves before the guards
    // finish, where `currentRoute` does not.
    const location = current.options.history.location;
    return {
      key: [current, location],
      compute: () => {
        const record = current.resolve(location).matched.at(-1);
        return record ? (record.aliasOf?.path ?? record.path) : NOT_FOUND;
      },
    };
  });
}
