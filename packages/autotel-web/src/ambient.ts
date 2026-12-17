/**
 * What every span, log and event carries about who and where: the signed-in
 * user, then the route. Spread before session and caller attributes, so
 * either can override it.
 */
import { getIdentityAttributes } from './identity';
import { getRouteAttributes } from './route';

export function ambientAttributes() {
  return { ...getIdentityAttributes(), ...getRouteAttributes() };
}
