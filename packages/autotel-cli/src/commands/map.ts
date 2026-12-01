import type { MapOptions } from '../types/index';
import {
  detectFramework,
  isFramework,
  SUPPORTED_FRAMEWORKS,
} from '../lib/map/adapters';
import {
  compareToBaseline,
  hasRegressed,
  loadBaseline,
  MAP_FILE_NAME,
  readCommittedMap,
  staleEntries,
  writeMapFile,
  type BaselineComparison,
} from '../lib/map/baseline';
import { formatGithubAnnotations } from '../lib/map/github';
import { collectProjectFacts } from '../lib/map/project-facts';
import {
  findEntry,
  formatBaseline,
  formatEntryNotFound,
  formatGate,
  formatInspect,
  formatMatrix,
  formatReport,
  formatStale,
  formatWarnings,
} from '../lib/map/report';
import { scan } from '../lib/map/scan';
import type { Framework, ScanResult } from '../lib/map/types';
import { AutotelError, AutotelErrorCodes } from '../lib/errors';
import { configureJsonOutput, printJson } from '../lib/json-output';
import { discoverProject } from '../lib/project';

export interface MapResult {
  projectRoot: string;
  framework: Framework;
  frameworkWarnings: string[];
  scan: ScanResult;
  /** Where `autotel.map.json` was written, or `null` with `--no-write`. */
  mapPath: string | null;
  /** Diff against the committed map, when `--baseline` was passed. */
  baseline: BaselineComparison | null;
  /** With `--check`: how the committed map differs from the code; empty when current. */
  stale: string[] | null;
  /** Whether the baseline comparison fails the run, under the flags passed. */
  regressed: boolean;
}

/**
 * Read `--min-score`, rejecting anything that is not a whole 0-100.
 *
 * The whole string has to parse: `parseInt` reads `80oops` as 80 and `abc` as
 * nothing at all, and a threshold that quietly becomes `undefined` turns the
 * gate off — CI then reports success for a bar it never checked.
 */
function parseMinScore(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const threshold = Number(value);
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100) {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_FLAG,
      message: `--min-score expects a whole number from 0 to 100, got "${value}"`,
      fix: 'Pass e.g. --min-score 70',
    });
  }
  return threshold;
}

const FORMATS = ['human', 'json', 'github'] as const;
type MapFormat = (typeof FORMATS)[number];

/**
 * Read `--format`, with `--json` as the long-standing spelling of `--format
 * json`. Two formats cannot share stdout, so asking for both is refused rather
 * than letting one silently win.
 */
function parseFormat(value: string | undefined, json: boolean): MapFormat {
  if (value === undefined || value === '') return json ? 'json' : 'human';
  const format = FORMATS.find((name) => name === value);
  if (!format) {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_FLAG,
      message: `Unknown --format "${value}"`,
      fix: `Pass one of: ${FORMATS.join(', ')}`,
      expected: { formats: [...FORMATS] },
    });
  }
  if (json && format !== 'json') {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_FLAG,
      message: `--json and --format ${format} both claim stdout`,
      fix: 'Drop --json, or pass --format json',
    });
  }
  return format;
}

/** GitHub's cap: it keeps this many annotations per level per step and drops the rest. */
export const DEFAULT_ANNOTATION_LIMIT = 10;

/** Read `--limit`; the whole string has to parse, for the same reason as `--min-score`. */
function parseLimit(value: string | undefined): number {
  if (value === undefined || value === '') return DEFAULT_ANNOTATION_LIMIT;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_FLAG,
      message: `--limit expects a whole number of 1 or more, got "${value}"`,
      fix: 'Pass e.g. --limit 10',
    });
  }
  return limit;
}

/** What resolveFramework() answers with. */
interface ResolveFrameworkResult {
  framework: Framework;
  warnings: string[];
}

function resolveFramework(
  requested: string | undefined,
  projectRoot: string,
  deps: ReadonlySet<string>,
): ResolveFrameworkResult {
  if (requested !== undefined && requested !== '') {
    if (!isFramework(requested)) {
      throw new AutotelError({
        type: 'validation',
        code: AutotelErrorCodes.E_INVALID_FLAG,
        message: `Unknown framework "${requested}"`,
        fix: `Use one of: ${SUPPORTED_FRAMEWORKS.join(', ')}`,
        expected: { frameworks: [...SUPPORTED_FRAMEWORKS] },
      });
    }
    return { framework: requested, warnings: [] };
  }

  const detected = detectFramework(projectRoot, deps);
  if (!detected.framework) {
    throw new AutotelError({
      type: 'environment',
      code: AutotelErrorCodes.E_INVALID_INPUT,
      message: 'Could not detect a supported framework in this project',
      fix: `Pass --framework <name>. Supported: ${SUPPORTED_FRAMEWORKS.join(', ')}`,
      expected: { frameworks: [...SUPPORTED_FRAMEWORKS] },
    });
  }
  return { framework: detected.framework, warnings: detected.warnings };
}

/**
 * Scan the project for entry points and score their observability.
 *
 * Pure with respect to the filesystem except for the `autotel.map.json` write.
 */
export function runMapScan(options: MapOptions): MapResult {
  const project = discoverProject(options.cwd);
  if (!project) {
    throw new AutotelError({
      type: 'environment',
      code: AutotelErrorCodes.E_NO_PACKAGE_JSON,
      message: `No package.json found from ${options.cwd}`,
      fix: 'Run autotel map from inside a package, or pass --cwd <path>.',
    });
  }

  const projectRoot = options.workspaceRoot
    ? (project.workspace.workspaceRoot ?? project.packageRoot)
    : project.packageRoot;

  const facts = collectProjectFacts(projectRoot);
  const { framework, warnings } = resolveFramework(
    options.framework,
    projectRoot,
    facts.deps,
  );

  /* Read before the scan writes: writeMapFile overwrites autotel.map.json in
     place, so loading the baseline afterwards would compare this run against
     itself and never report a regression. */
  const baselineMap = options.baseline
    ? loadBaseline(
        projectRoot,
        options.baseline === true ? undefined : options.baseline,
      )
    : null;

  const committedMap = options.check ? readCommittedMap(projectRoot) : null;

  const result = scan({ projectRoot, framework, project: facts });

  const baseline = baselineMap
    ? compareToBaseline(baselineMap.map, result.map, baselineMap.source)
    : null;
  const regressed =
    baseline !== null &&
    hasRegressed(baseline, { requireTraceOnNew: options.requireTraceOnNew });

  /* A run that just reported a regression must not overwrite the file it
     compared against: that moves the ratchet down to the worse state, and the
     same command run a second time reports no regression and exits 0. A
     --check run only reads the map it checks. */
  const mapPath =
    options.write && !options.check && !regressed
      ? writeMapFile(projectRoot, result.map)
      : null;

  return {
    projectRoot,
    framework,
    frameworkWarnings: warnings,
    scan: result,
    mapPath,
    baseline,
    stale: committedMap ? staleEntries(committedMap, result.map) : null,
    regressed,
  };
}

/**
 * Pick the view for the flags that were passed.
 *
 * The three views answer three different questions — "how am I doing", "show
 * me everything", "explain this one file" — so they are separate renderers
 * rather than one renderer with three modes.
 */
export function formatMapResult(
  result: MapResult,
  options: {
    all?: boolean;
    entry?: string;
    minScore?: number;
    requireTraceOnNew?: boolean;
  },
): string {
  const sections: string[] = [];

  /* Framework detection and disable-comment problems share one channel: both
     mean "the numbers below were produced under an assumption you should see",
     and both have to appear above every view. */
  const warnings = [...result.frameworkWarnings, ...result.scan.warnings];
  if (warnings.length > 0) sections.push(formatWarnings(warnings));

  if (options.entry) {
    const route = findEntry(result.scan, options.entry);
    sections.push(
      route
        ? formatInspect(route)
        : formatEntryNotFound(result.scan, options.entry),
    );
  } else if (options.all) {
    sections.push(formatMatrix(result.scan));
  } else {
    sections.push(formatReport(result.scan, { mapPath: result.mapPath }));
  }

  if (result.stale) sections.push(formatStale(result.stale));
  if (result.baseline) {
    sections.push(
      formatBaseline(result.baseline, {
        requireTraceOnNew: options.requireTraceOnNew,
      }),
    );
  }
  if (options.minScore !== undefined) {
    sections.push(formatGate(result.scan.map.score, options.minScore));
  }

  return sections.join('\n');
}

/** `autotel map` — static observability map of every entry point. */
export function runMap(options: MapOptions): void {
  configureJsonOutput({
    outputFile: options.outputFile,
    outputRoot: options.cwd,
  });

  /* Before the scan, not after: an unusable threshold should cost nothing, and
     validating it afterwards means reading the whole project and writing
     autotel.map.json before admitting it cannot gate on the result. */
  const format = parseFormat(options.format, options.json);
  const limit = parseLimit(options.limit);
  const minScore = parseMinScore(options.minScore);
  const result = runMapScan(options);

  const human = () =>
    formatMapResult(result, {
      all: options.all,
      entry: options.entry,
      minScore,
      requireTraceOnNew: options.requireTraceOnNew,
    });

  if (format === 'github') {
    /* Annotations are the stdout contract; the report goes to stderr so the
       job log reads the same as a local run. */
    process.stdout.write(
      `${formatGithubAnnotations(
        result.scan,
        result.baseline,
        {
          projectRoot: result.projectRoot,
          workspace: process.env.GITHUB_WORKSPACE,
        },
        {
          limit,
          minScore,
          requireTraceOnNew: options.requireTraceOnNew,
          stale: result.stale ?? undefined,
        },
      )}\n`,
    );
    process.stderr.write(`${human()}\n`);
  } else if (format === 'json') {
    printJson({
      ok: true,
      command: 'map',
      mapFile: MAP_FILE_NAME,
      mapPath: result.mapPath,
      framework: result.framework,
      grade: result.scan.grade,
      summary: result.scan.summary,
      suggestions: result.scan.suggestions,
      warnings: [...result.frameworkWarnings, ...result.scan.warnings],
      // undefined, not null, so JSON.stringify leaves the key out
      baseline: result.baseline ?? undefined,
      stale: result.stale ?? undefined,
      map: result.scan.map,
    });
  } else {
    process.stdout.write(`${human()}\n`);
  }

  if (minScore !== undefined && result.scan.map.score < minScore) {
    process.exitCode = 1;
    return;
  }
  if (result.regressed || (result.stale && result.stale.length > 0)) {
    process.exitCode = 1;
  }
}
