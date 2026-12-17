/**
 * The screen the user is on, as `app.screen.name`, on every span, log and
 * event.
 *
 * The page URL cannot be the grouping key: every id in it makes another page,
 * so `/projects/123` and `/projects/456` split one screen's Web Vitals and
 * errors across as many rows as there are projects. The router already knows
 * the template (`/projects/:id`); this asks it.
 *
 * No OpenTelemetry dependency, so lean mode can use it.
 */

import { APP } from './semconv';

/**
 * Returns the matched route template, such as `/projects/:id`, or
 * `undefined` until the router has resolved one. Called for every record, so
 * keep it synchronous and cheap.
 */
export type RouteName = () => string | undefined;

export interface RouteConfig {
  /**
   * The matched route template, such as `/projects/:id`, recorded as
   * `app.screen.name` on every span, log and event so a screen's vitals and
   * errors group together however many ids its URLs hold. Called for every
   * record: keep it cheap, and return `undefined` until the
   * first route resolves. `autotel-web/routes` has readers for React Router,
   * TanStack Router and Vue Router.
   */
  route?: RouteName;
}

let provider: RouteName | undefined;

/**
 * The screen to name on a record: the route template when a reader is set
 * and has one, else the page path.
 */
export function screenName(): string {
  return (
    getRouteAttributes()?.[APP.SCREEN_NAME] ??
    globalThis.location?.pathname ??
    ''
  );
}

/** Install (or with `undefined`, remove) the route reader. */
export function setRouteName(read: RouteName | undefined): void {
  provider = read;
}

/** `app.screen.name` for the current route, or `undefined`. */
export function getRouteAttributes(): Record<string, string> | undefined {
  if (!provider) return undefined;
  let name: string | undefined;
  try {
    name = provider();
  } catch {
    // A router that throws mid-navigation must not take the span with it.
    return undefined;
  }
  return name ? { [APP.SCREEN_NAME]: name } : undefined;
}
