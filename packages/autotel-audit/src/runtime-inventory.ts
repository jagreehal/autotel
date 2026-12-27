import {
  AUTOTEL_SAMPLING_TAIL_EVALUATED,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  getTracer,
  hasTracerProvider,
  isInitialized,
} from 'autotel';
import { SECURITY_INVENTORY_ATTR } from 'autotel/security-schema';
import { randomUUID } from 'node:crypto';
import { watchLoadedPackages } from './loaded-packages.js';

/** One package version this process has loaded. */
export interface LoadedPackage {
  name: string;
  version: string;
}

export interface RuntimeInventoryOptions {
  /** How often to repeat the report. Default one hour. */
  intervalMs?: number;
  /**
   * How often to look for packages loaded since the last report. A change is
   * reported once a check finds nothing newer. Default 5_000.
   */
  checkMs?: number;
  /**
   * Packages a bundler inlined into your build, which no longer load as
   * packages. Write the list at build time.
   */
  bundledPackages?: readonly LoadedPackage[];
}

export interface RuntimeInventory {
  /** Packages loaded so far, by name and version. */
  packages(): LoadedPackage[];
  /** Report now. Call it from a short-lived process, such as a Lambda. */
  report(): void;
  stop(): void;
}

/** Below 2_048, where some backends cut an attribute. */
const MAX_CHUNK_LENGTH = 2000;

/**
 * Report which package versions this process has loaded, so
 * `autotel security exposure` can match them with known vulnerabilities.
 *
 * It sends the names and versions of your dependencies to your telemetry
 * backend. Call it before the application is imported: ES modules imported
 * earlier are not listed.
 *
 * ```typescript
 * import { init } from 'autotel';
 * import { startRuntimeInventory } from 'autotel-audit';
 *
 * init({ service: 'api' });
 * startRuntimeInventory();
 * ```
 */
export function startRuntimeInventory(
  options: RuntimeInventoryOptions = {},
): RuntimeInventory {
  const intervalMs = options.intervalMs ?? 3_600_000;
  const watched = watchLoadedPackages();
  const instanceId = randomUUID();
  let reported = 0;
  let previous = 0;
  let reportedAt = 0;

  function packages(): LoadedPackage[] {
    const byEntry = new Map<string, LoadedPackage>();
    for (const item of [
      ...(options.bundledPackages ?? []),
      ...watched.packages(),
    ]) {
      byEntry.set(`${item.name} ${item.version}`, item);
    }
    return [...byEntry.values()];
  }

  function report(): void {
    // Nothing to export to yet: leave the report due.
    if (!isInitialized() && !hasTracerProvider()) return;
    const loaded = packages();
    const chunks = chunked(
      loaded.map(({ name, version }) => `${name} ${version}`),
    );
    const reportId = randomUUID();
    const tracer = getTracer('autotel-audit');
    for (const [index, chunk] of chunks.entries()) {
      tracer
        .startSpan('autotel.security.inventory', {
          root: true,
          attributes: {
            [AUTOTEL_SAMPLING_TAIL_EVALUATED]: true,
            [AUTOTEL_SAMPLING_TAIL_KEEP]: true,
            [SECURITY_INVENTORY_ATTR.packages]: chunk,
            [SECURITY_INVENTORY_ATTR.packageCount]: loaded.length,
            [SECURITY_INVENTORY_ATTR.reportId]: reportId,
            [SECURITY_INVENTORY_ATTR.chunk]: index,
            [SECURITY_INVENTORY_ATTR.chunks]: chunks.length,
            [SECURITY_INVENTORY_ATTR.instanceId]: instanceId,
            [SECURITY_INVENTORY_ATTR.intervalMs]: intervalMs,
            [SECURITY_INVENTORY_ATTR.coverage]: watched.coverage,
          },
        })
        .end();
    }
    reported = watched.size();
    reportedAt = Date.now();
  }

  function check(): void {
    const size = watched.size();
    const hasSettled = size === previous;
    previous = size;
    const isDue = Date.now() - reportedAt >= intervalMs;
    if (hasSettled && (size !== reported || isDue)) report();
  }

  const timer = setInterval(check, options.checkMs ?? 5000);
  timer.unref?.();

  return {
    packages,
    report,
    stop() {
      clearInterval(timer);
      watched.stop();
    },
  };
}

/** Entries joined by commas, in pieces no longer than an attribute may be. */
function chunked(entries: readonly string[]): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const entry of entries) {
    const next = current === '' ? entry : `${current},${entry}`;
    if (next.length <= MAX_CHUNK_LENGTH) {
      current = next;
      continue;
    }
    chunks.push(current);
    current = entry;
  }
  // An empty inventory is still a report: it says the service is watched.
  return [...chunks, current];
}
