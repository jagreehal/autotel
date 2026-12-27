import { createHash, timingSafeEqual } from 'node:crypto';
import { securityEvent, type SecurityEventOptions } from './security.js';
import type { SignalReport } from './security-signals.js';
import { isClientSpan, markDetected, readString } from './span-shape.js';
import type { MutableSpanLike, ReadableSpanLike } from './span-shape.js';

export interface DecoyRouteSignal {
  signal: 'decoy_route_touched';
  /** The `decoyPaths` entry that was requested. */
  path: string;
  /** `client.address`, when the span has it. */
  client?: string;
}

const TARGET_KEYS = [
  'url.path',
  'http.target',
  'url.full',
  'http.url',
] as const;

/** The path of a URL or request target, comparable with another one. */
function comparablePath(target: string): string {
  const [path = ''] = target
    .replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '')
    .split(/[?#]/, 1);
  return path.toLowerCase().replace(/(?<=.)\/$/, '');
}

/** Tells whether the span asks for a decoy, reporting it if so. */
export function createDecoyRouteDetector(
  paths: readonly string[],
  report: SignalReport,
): (span: ReadableSpanLike, writable?: MutableSpanLike) => boolean {
  const decoys = new Map(paths.map((path) => [comparablePath(path), path]));

  return (span, writable) => {
    // This service calling such a path elsewhere is not someone touching ours.
    if (decoys.size === 0 || isClientSpan(span)) return false;
    const target = readString(span.attributes, TARGET_KEYS);
    const path =
      target === undefined ? undefined : decoys.get(comparablePath(target));
    if (path === undefined) return false;

    const client = readString(span.attributes, [
      'client.address',
      'http.client_ip',
    ]);
    report.signal({
      signal: 'decoy_route_touched',
      path,
      ...(client !== undefined && { client }),
    });
    if (!writable) return true;
    markDetected(
      writable,
      {
        name: 'decoy.touched',
        category: 'authorization',
        severity: 'critical',
        reason: 'decoy_route',
        targetType: 'route',
        targetId: path,
      },
      { metrics: report.metrics },
    );
    return true;
  };
}

export interface DecoyCredentialOptions {
  /** Names the decoy in the event, e.g. `legacy-admin-key`. Never the value. */
  name: string;
  /**
   * The planted value. Keep it in configuration, the same in every process,
   * and give it no access to anything.
   */
  value: string;
}

export interface DecoyCredential {
  /**
   * Whether `candidate` is the planted value. A match records a critical
   * `decoy.touched` event; reject the request as you would any wrong
   * credential.
   */
  matches(candidate: string, options?: SecurityEventOptions): boolean;
}

/**
 * A credential nobody should ever present. Plant the value where an intruder
 * would look, and check what clients send against it.
 *
 * ```typescript
 * const decoy = createDecoyCredential({
 *   name: 'legacy-admin-key',
 *   value: process.env.DECOY_ADMIN_KEY!,
 * });
 *
 * if (decoy.matches(apiKey)) return unauthorized();
 * ```
 */
export function createDecoyCredential(
  options: DecoyCredentialOptions,
): DecoyCredential {
  if (options.value === '') {
    throw new Error(
      `[autotel-audit] createDecoyCredential("${options.name}") needs a value: an empty one would match every blank credential.`,
    );
  }
  const planted = digest(options.value);
  return {
    matches(candidate, eventOptions) {
      if (!timingSafeEqual(digest(candidate), planted)) return false;
      securityEvent(
        {
          name: 'decoy.touched',
          category: 'secrets',
          outcome: 'detected',
          severity: 'critical',
          reason: 'decoy_credential',
          targetType: 'credential',
          targetId: options.name,
        },
        eventOptions,
      );
      return true;
    },
  };
}

/** Equal lengths, which `timingSafeEqual` requires. */
function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
