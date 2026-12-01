import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AutotelError, AutotelErrorCodes } from '../errors';
import { atomicWrite } from '../fs';
import { asRecord, readProperty } from '../values';
import { checkEntries, classifyRouteObservability, scoreGlobal } from './score';
import type { CheckId, MapFile, RouteEntry } from './types';

/** Committed alongside the code, so the score can be tracked over time. */
export const MAP_FILE_NAME = 'autotel.map.json';

export function writeMapFile(projectRoot: string, map: MapFile): string {
  const target = path.join(projectRoot, MAP_FILE_NAME);
  atomicWrite(target, `${JSON.stringify(map, null, 2)}\n`, {
    root: projectRoot,
  });
  return target;
}

/** Where a baseline map was read from — the label keeps the spelling the user typed. */
export interface BaselineSource {
  kind: 'file' | 'git';
  label: string;
}

/** A requirement that used to pass on this entry point and no longer does. */
export interface CheckRegression {
  routeId: string;
  path: string;
  method: string | null;
  file: string;
  check: CheckId;
  /** Both gate; the distinction is printed because the fix differs. */
  to: 'fail' | 'suppressed';
}

export interface CheckFix {
  routeId: string;
  path: string;
  method: string | null;
  file: string;
  check: CheckId;
}

export interface AddedRoute {
  path: string;
  method: string | null;
  file: string;
  /** No requirement passes on it — the case a baseline gate is meant to surface. */
  dark: boolean;
  /**
   * Its trace check fails. What `--require-trace-on-new` gates on; an exempt
   * route or a suppressed check is not untraced.
   */
  untraced: boolean;
}

export interface BaselineComparison {
  source: BaselineSource;
  baselineScore: number;
  score: number;
  /**
   * Score movement across the entry points that existed in the baseline.
   *
   * Not `current.score - baseline.score`: that is a weighted average over every
   * route, so a new dark endpoint drags it down and would fail the pull
   * requests this comparison promises not to fail.
   */
  delta: number;
  /** `current.score - baseline.score`, for the report. Never gates. */
  totalDelta: number;
  /** Requirements that went from pass to fail or suppressed. These gate. */
  regressions: CheckRegression[];
  /** Requirements that went from fail to pass — the report's good news. */
  fixed: CheckFix[];
  added: AddedRoute[];
  removed: { path: string; method: string | null }[];
}

function baselineError(source: string, reason: string): AutotelError {
  return new AutotelError({
    type: 'validation',
    code: AutotelErrorCodes.E_INVALID_INPUT,
    message: `Baseline "${source}" ${reason}`,
    fix: `Run "autotel map" on the baseline commit and commit ${MAP_FILE_NAME}, or pass --baseline git:<ref>.`,
  });
}

function readGitBaseline(cwd: string, ref: string): string | null {
  try {
    const prefix = execFileSync(
      'git',
      ['-C', cwd, 'rev-parse', '--show-prefix'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    return execFileSync(
      'git',
      ['-C', cwd, 'show', `${ref}:${prefix}${MAP_FILE_NAME}`],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
  } catch {
    return null;
  }
}

function parseMapFile(raw: string, label: string): MapFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw baselineError(label, 'is not valid JSON');
  }
  const map = asRecord(parsed);
  if (
    map?.version !== 1 ||
    !Array.isArray(map.routes) ||
    !Number.isFinite(map.score)
  ) {
    throw baselineError(label, `is not an ${MAP_FILE_NAME} (version 1)`);
  }
  // SAFETY: version, routes and score are checked above; the rest of the file
  // is this CLI's own output.
  return parsed as MapFile;
}

/** What loadBaseline() answers with. */
interface LoadBaselineResult {
  map: MapFile;
  source: BaselineSource;
}

/**
 * Read the map to compare against. Local-only: no network, no token, no
 * repository access, so a private repo gates like a public one.
 *
 * @param spec `git:<ref>` to read the committed copy through git, otherwise a
 * path. Defaults to `autotel.map.json`, falling back to `git:HEAD`.
 */
export function loadBaseline(
  projectRoot: string,
  spec?: string,
): LoadBaselineResult {
  if (spec?.startsWith('git:')) {
    const ref = spec.slice(4) || 'HEAD';
    const raw = readGitBaseline(projectRoot, ref);
    if (raw === null) throw baselineError(spec, 'could not be read');
    return {
      map: parseMapFile(raw, spec),
      source: { kind: 'git', label: spec },
    };
  }

  if (spec) {
    const target = path.isAbsolute(spec)
      ? spec
      : path.resolve(projectRoot, spec);
    let raw: string;
    try {
      raw = fs.readFileSync(target, 'utf8');
    } catch {
      throw baselineError(spec, 'could not be read');
    }
    return {
      map: parseMapFile(raw, spec),
      source: { kind: 'file', label: spec },
    };
  }

  let raw: string;
  try {
    raw = fs.readFileSync(path.resolve(projectRoot, MAP_FILE_NAME), 'utf8');
  } catch (error) {
    if (readProperty(error, 'code') !== 'ENOENT') {
      throw baselineError(MAP_FILE_NAME, 'could not be read');
    }
    /* Run twice in a row, the second scan would otherwise compare against the
       first one's output. */
    const gitRaw = readGitBaseline(projectRoot, 'HEAD');
    if (gitRaw === null)
      throw baselineError(MAP_FILE_NAME, 'could not be read');
    return {
      map: parseMapFile(gitRaw, 'git:HEAD'),
      source: { kind: 'git', label: 'git:HEAD' },
    };
  }

  return {
    map: parseMapFile(raw, MAP_FILE_NAME),
    source: { kind: 'file', label: MAP_FILE_NAME },
  };
}

/**
 * Compare a fresh scan against a baseline, per entry point and per check.
 *
 * The unit is the requirement, not the score: a refactor that instruments one
 * route and breaks another leaves the number untouched. A deleted route is not
 * a regression, and a new one is reported but gates only under
 * `--require-trace-on-new` (an untraced one) or `--min-score`.
 */
export function compareToBaseline(
  baseline: MapFile,
  current: MapFile,
  source: BaselineSource,
): BaselineComparison {
  const pairs = pairRoutes(baseline.routes, current.routes);

  const regressions: CheckRegression[] = [];
  const fixed: CheckFix[] = [];
  const removed: { path: string; method: string | null }[] = [];

  for (const { before, after } of pairs) {
    if (!before) continue;
    if (!after) {
      removed.push({ path: before.path, method: before.method });
      continue;
    }

    for (const [id, was] of checkEntries(before.checks)) {
      const now = after.checks[id];
      if (!was || !now) continue;

      const entry = {
        routeId: after.id,
        path: after.path,
        method: after.method,
        file: after.file,
        check: id,
      };

      if (was.status === 'pass' && now.status === 'fail') {
        regressions.push({ ...entry, to: 'fail' });
      } else if (
        was.status === 'pass' &&
        now.status === 'n/a' &&
        now.suppressed
      ) {
        regressions.push({ ...entry, to: 'suppressed' });
      } else if (was.status === 'fail' && now.status === 'pass') {
        fixed.push(entry);
      }
    }
  }

  const added: AddedRoute[] = pairs
    .flatMap(({ before, after }) => (before || !after ? [] : [after]))
    .map((route) => {
      // The scan's own classifier, so an exempt route stays exempt here.
      const observability = classifyRouteObservability(route);
      return {
        path: route.path,
        method: route.method,
        file: route.file,
        dark: observability === 'dark',
        untraced:
          observability !== 'exempt' &&
          route.checks['trace']?.status === 'fail',
      };
    });

  const carried = pairs.filter((pair) => pair.before && pair.after);

  return {
    source,
    baselineScore: baseline.score,
    score: current.score,
    delta:
      scoreGlobal(carried.map((pair) => pair.after!)) -
      scoreGlobal(carried.map((pair) => pair.before!)),
    totalDelta: current.score - baseline.score,
    regressions,
    fixed,
    added,
    removed,
  };
}

export interface RegressionPolicy {
  /** A new entry point whose trace check fails also fails the command. */
  requireTraceOnNew?: boolean;
}

/** Whether the comparison should fail the command (exit 1). */
export function hasRegressed(
  comparison: BaselineComparison,
  { requireTraceOnNew = false }: RegressionPolicy = {},
): boolean {
  return (
    comparison.regressions.length > 0 ||
    comparison.delta < 0 ||
    (requireTraceOnNew && comparison.added.some((route) => route.untraced))
  );
}

interface RoutePair {
  /** Method (`*` for none) and path when unique in its map, else the route's `id`. */
  label: string;
  before?: RouteEntry;
  after?: RouteEntry;
}

/**
 * Matches routes across two maps: by `id` (which includes the file) first,
 * then leftovers by method and path, so a handler moved to another file is
 * still the same entry point. Exact ids go first, so a route that stayed put
 * always compares with itself, even beside another route on the same path.
 */
function pairRoutes(
  before: readonly RouteEntry[],
  after: readonly RouteEntry[],
): RoutePair[] {
  // `*` for a route without a method (a wildcard handler), as in `routeId`.
  const endpoint = (route: RouteEntry) =>
    `${route.method ?? '*'} ${route.path}`;
  // An endpoint key only when it names one route among `routes`.
  const uniqueEndpoint = (routes: readonly RouteEntry[]) => {
    const counts = new Map<string, number>();
    for (const route of routes) {
      const key = endpoint(route);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return (route: RouteEntry) => {
      const key = endpoint(route);
      return counts.get(key) === 1 ? key : null;
    };
  };
  const labelBefore = uniqueEndpoint(before);
  const labelAfter = uniqueEndpoint(after);
  const pairOf = (was?: RouteEntry, now?: RouteEntry): RoutePair => {
    const route = (now ?? was)!;
    const label = (now ? labelAfter : labelBefore)(route) ?? route.id;
    return { label, before: was, after: now };
  };

  const pairs: RoutePair[] = [];
  const unmatched = new Map(after.map((route) => [route.id, route]));
  const leftBefore: RouteEntry[] = [];
  for (const was of before) {
    const now = unmatched.get(was.id);
    if (now) {
      unmatched.delete(was.id);
      pairs.push(pairOf(was, now));
    } else leftBefore.push(was);
  }

  const leftAfter = [...unmatched.values()];
  const movedKey = uniqueEndpoint(leftBefore);
  const landedKey = uniqueEndpoint(leftAfter);
  const landed = new Map<string, RouteEntry>();
  for (const now of leftAfter) {
    const key = landedKey(now);
    if (key) landed.set(key, now);
  }
  const matched = new Set<RouteEntry>();
  for (const was of leftBefore) {
    const key = movedKey(was);
    const now = key ? landed.get(key) : undefined;
    if (now) matched.add(now);
    pairs.push(pairOf(was, now));
  }
  for (const now of leftAfter)
    if (!matched.has(now)) pairs.push(pairOf(undefined, now));
  return pairs;
}

/** What the map says about an entry point, without where its code sits. */
function findings(route: RouteEntry): string {
  const statuses = (results: RouteEntry['checks']) =>
    Object.fromEntries(
      checkEntries(results)
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([id, result]) => [
          id,
          `${result.status}${result.suppressed ? ' (suppressed)' : ''}`,
        ]),
    );
  return JSON.stringify({
    kind: route.kind,
    score: route.score,
    sensitivity: route.sensitivity.level,
    checks: statuses(route.checks),
    suggestions: statuses(route.suggestions),
  });
}

/**
 * How a committed map differs from a fresh scan, one line per entry point; an
 * empty list means it is current.
 *
 * Only findings count: when the map was generated, which file a handler is in
 * and the lines it sits on are left out, so moving code doesn't make the map
 * stale.
 */
export function staleEntries(committed: MapFile, fresh: MapFile): string[] {
  return pairRoutes(committed.routes, fresh.routes).flatMap(
    ({ label, before, after }) => {
      if (!before) return [`${label} is not in the committed map`];
      if (!after)
        return [`${label} is in the committed map but no longer in the code`];
      return findings(before) === findings(after) ? [] : [`${label} changed`];
    },
  );
}

/** The committed `autotel.map.json`, for `--check`. */
export function readCommittedMap(projectRoot: string): MapFile {
  let raw: string;
  try {
    raw = fs.readFileSync(path.resolve(projectRoot, MAP_FILE_NAME), 'utf8');
  } catch {
    throw baselineError(MAP_FILE_NAME, 'could not be read');
  }
  return parseMapFile(raw, MAP_FILE_NAME);
}
