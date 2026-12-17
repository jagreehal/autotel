// @vitest-environment jsdom
/**
 * A route reader that throws mid-navigation must be asked again on the next
 * record, not cached as having answered for that URL.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { getRouteAttributes, setRouteName } from './route';
import { reactRouterRoute } from './routes';

afterEach(() => {
  setRouteName(undefined);
  window.history.replaceState(null, '', '/');
});

it('retries matchRoutes after a throw for the same pathname', () => {
  const matchRoutes = vi
    .fn()
    .mockImplementationOnce(() => {
      throw new Error('route tree not ready');
    })
    .mockReturnValue([{ route: { path: '/settings' } }]);

  const route = reactRouterRoute({ routes: [], matchRoutes });
  setRouteName(route);

  window.history.replaceState(null, '', '/settings');

  // First call: matchRoutes throws; getRouteAttributes swallows it.
  expect(getRouteAttributes()).toBeUndefined();
  expect(matchRoutes).toHaveBeenCalledTimes(1);

  // Same URL again: must retry, not serve the poisoned cache.
  expect(getRouteAttributes()).toEqual({ 'app.screen.name': '/settings' });
  expect(matchRoutes).toHaveBeenCalledTimes(2);
});

it('does not keep a previous route after a throw on the next pathname', () => {
  const matchRoutes = vi.fn((_: unknown[], path: string) => {
    if (path === '/projects/123') {
      return [{ route: { path: '/projects/:id' } }];
    }
    if (path === '/settings') {
      throw new Error('inconsistent match during navigation');
    }
    return null;
  });

  const route = reactRouterRoute({ routes: [], matchRoutes });
  setRouteName(route);

  window.history.replaceState(null, '', '/projects/123');
  expect(getRouteAttributes()).toEqual({
    'app.screen.name': '/projects/:id',
  });

  window.history.replaceState(null, '', '/settings');
  // Throw is swallowed once…
  expect(getRouteAttributes()).toBeUndefined();

  // …but the next read on /settings must not stamp the old screen.
  matchRoutes.mockImplementation((_: unknown[], path: string) =>
    path === '/settings' ? [{ route: { path: '/settings' } }] : null,
  );
  expect(getRouteAttributes()).toEqual({ 'app.screen.name': '/settings' });
});
