// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRouteAttributes, setRouteName } from './route';
import {
  reactRouterRoute,
  reactRouterTemplate,
  tanStackRouterRoute,
  vueRouterRoute,
  type TanStackRouterLike,
  type VueRouterLike,
} from './routes';

afterEach(() => {
  setRouteName(undefined);
  window.history.replaceState(null, '', '/');
});

describe('getRouteAttributes', () => {
  it('records the route as app.screen.name', () => {
    setRouteName(() => '/projects/:id');
    expect(getRouteAttributes()).toEqual({
      'app.screen.name': '/projects/:id',
    });
  });

  it('records nothing before the first route, or when the reader throws', () => {
    setRouteName(() => undefined);
    expect(getRouteAttributes()).toBeUndefined();
    setRouteName(() => '');
    expect(getRouteAttributes()).toBeUndefined();
    setRouteName(() => {
      throw new Error('router not ready');
    });
    expect(getRouteAttributes()).toBeUndefined();
  });
});

describe('reactRouterRoute', () => {
  it('joins the matched paths, skipping pathless and index routes', () => {
    expect(
      reactRouterTemplate([
        { route: { path: '/' } },
        { route: {} },
        { route: { path: 'projects/:id' } },
        { route: { path: 'files/*' } },
      ]),
    ).toBe('/projects/:id/files/*');
    expect(reactRouterTemplate([{ route: { path: '/' } }, { route: {} }])).toBe(
      '/',
    );
  });

  it('matches the current URL once per path, and reports /* when nothing matches', () => {
    const matchRoutes = vi.fn((_routes: unknown[], path: string) =>
      path.startsWith('/projects/')
        ? [{ route: { path: '/projects/:id' } }]
        : null,
    );
    const route = reactRouterRoute({ routes: [], matchRoutes });

    window.history.replaceState(null, '', '/projects/123?tab=a');
    expect(route()).toBe('/projects/:id');
    expect(route()).toBe('/projects/:id');
    expect(matchRoutes).toHaveBeenCalledTimes(1);

    window.history.replaceState(null, '', '/nowhere');
    expect(route()).toBe('/*');
  });
});

/** Where an app keeps a router it creates after `init`. */
interface LazyApp {
  router?: TanStackRouterLike<string>;
}

describe('tanStackRouterRoute', () => {
  function router(pathname: string): TanStackRouterLike<string> {
    return {
      history: { location: pathname },
      parseLocation: (location) => ({ pathname: location, search: {} }),
      matchRoutes: (path) =>
        path.startsWith('/projects/')
          ? [
              { routeId: '__root__', fullPath: '/' },
              { routeId: '/projects/$id', fullPath: '/projects/$id' },
            ]
          : [{ routeId: '__root__', fullPath: '/' }],
    };
  }

  it('reports the deepest match, and /* when only the root matched', () => {
    expect(tanStackRouterRoute(router('/projects/7'))()).toBe('/projects/$id');
    expect(tanStackRouterRoute(router('/missing'))()).toBe('/*');
    expect(tanStackRouterRoute(router('/'))()).toBe('/');
  });

  it('records nothing until a lazily created router exists', () => {
    const app: LazyApp = {};
    const route = tanStackRouterRoute(() => app.router);
    expect(route()).toBeUndefined();
    app.router = router('/projects/7');
    expect(route()).toBe('/projects/$id');
  });
});

describe('vueRouterRoute', () => {
  function router(location: string): VueRouterLike {
    return {
      options: { history: { location } },
      resolve: (to) => ({
        matched: to.startsWith('/p/')
          ? [{ path: '/p/:id', aliasOf: { path: '/projects/:id' } }]
          : to.startsWith('/projects/')
            ? [{ path: '/projects/:id' }]
            : [],
      }),
    };
  }

  it('reports the matched record, an alias as the route it aliases', () => {
    expect(vueRouterRoute(router('/projects/1'))()).toBe('/projects/:id');
    expect(vueRouterRoute(router('/p/1'))()).toBe('/projects/:id');
    expect(vueRouterRoute(router('/missing'))()).toBe('/*');
  });
});
