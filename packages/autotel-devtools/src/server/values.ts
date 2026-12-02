/* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns -- This module is the parse-at-the-boundary layer those rules ask the routes to go through. An `unknown` parameter and a `typeof` check are what a decoder is made of; the same layer as autotel-mcp's `lib/values.ts`. */

/**
 * Reading request bodies and files the server did not write: each reader
 * answers with the type it looked for, or `undefined`. Past this module the
 * routes work with types, never with a cast of whatever JSON arrived.
 */

import type { MapRoute } from './coverage/coverage';

/** The value as a list, or an empty one when it is anything else. */
export function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** A finite number; a numeric string does not count in a request body. */
export function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

/**
 * The `autotel map` entries in the list at `key`. An entry without a path
 * or a file names nothing to join, so it is dropped.
 */
export function mapRoutesAt(source: unknown, key: string): MapRoute[] {
  return asArray(readProperty(source, key)).flatMap((entry) => {
    const path = stringAt(entry, 'path');
    const file = stringAt(entry, 'file');
    if (path === undefined || file === undefined) return [];
    const handler = readProperty(entry, 'handler');
    return [
      {
        method: stringAt(entry, 'method') ?? null,
        path,
        file,
        handler:
          handler === undefined || handler === null
            ? null
            : {
                line: numberAt(handler, 'line'),
                column: numberAt(handler, 'column'),
              },
      },
    ];
  });
}

/** One field of a value, when the value is an object at all. */
export function readProperty(source: unknown, key: string): unknown {
  if (typeof source !== 'object' || source === null || Array.isArray(source))
    return undefined;
  return Object.getOwnPropertyDescriptor(source, key)?.value;
}

export function stringAt(source: unknown, key: string): string | undefined {
  return asString(readProperty(source, key));
}

export function numberAt(source: unknown, key: string): number | undefined {
  return asNumber(readProperty(source, key));
}

/** Every string in the list at `key`; anything else in it is dropped. */
export function stringsAt(source: unknown, key: string): string[] {
  return asArray(readProperty(source, key)).flatMap(
    (item) => asString(item) ?? [],
  );
}

export interface TimeWindow {
  start: number;
  end: number;
}

/** A `{ start, end }` window in epoch ms, or undefined unless both are numbers. */
export function windowAt(source: unknown, key: string): TimeWindow | undefined {
  const window = readProperty(source, key);
  const start = numberAt(window, 'start');
  const end = numberAt(window, 'end');
  return start === undefined || end === undefined ? undefined : { start, end };
}
