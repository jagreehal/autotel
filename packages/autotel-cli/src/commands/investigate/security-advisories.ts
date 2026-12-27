import { readFile } from 'node:fs/promises';
import * as semver from 'semver';
import { AutotelError, AutotelErrorCodes } from '../../lib/errors';
import { asRecord, asString, type UnknownRecord } from '../../lib/values.js';

export type AdvisorySeverity =
  'critical' | 'high' | 'moderate' | 'low' | 'unknown';

/** A known vulnerability, reduced to what an exposure report needs. */
export interface Advisory {
  id: string;
  aliases: string[];
  summary?: string;
  severity: AdvisorySeverity;
  publishedAtMs?: number;
  affected: AffectedPackage[];
}

export interface AffectedPackage {
  name: string;
  /** Versions that fix it, one per affected range. */
  fixedIn: string[];
  matches(version: string): boolean;
}

/** Where to look vulnerabilities up. */
export interface AdvisorySource {
  /** OSV records in a local file. */
  file?: string;
  /** Ask api.osv.dev, which sends it the package names and versions. */
  osv?: boolean;
  /** `name@range`, for a vulnerability no database lists yet. */
  affected?: string;
}

export interface PackageVersion {
  name: string;
  version: string;
}

const OSV_API = 'https://api.osv.dev/v1';
/** The most queries OSV takes in one batch. */
const OSV_BATCH = 1000;
const OSV_CONCURRENCY = 10;

export async function loadAdvisories(
  source: AdvisorySource,
  packages: () => PackageVersion[],
  fetchJson: FetchJson = fetchOsv,
): Promise<Advisory[]> {
  const advisories: Advisory[] = [];
  if (source.affected !== undefined) {
    advisories.push(parseAffected(source.affected));
  }
  if (source.file !== undefined) {
    advisories.push(...(await readAdvisoryFile(source.file)));
  }
  if (source.osv) {
    advisories.push(...(await queryOsv(packages(), fetchJson)));
  }
  return advisories;
}

/** `lodash@<4.17.21` or `@scope/name@>=1 <1.4` as an advisory of its own. */
export function parseAffected(input: string): Advisory {
  const at = input.lastIndexOf('@');
  const name = input.slice(0, at).trim();
  const range = input.slice(at + 1).trim();
  if (at <= 0 || range === '' || semver.validRange(range) === null) {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_FLAG,
      message: `--affected expects <package>@<semver range>, got "${input}"`,
      fix: "Pass e.g. --affected 'lodash@<4.17.21'",
    });
  }
  return {
    id: input,
    aliases: [],
    severity: 'unknown',
    affected: [
      {
        name,
        fixedIn: [],
        matches: (version) =>
          semver.satisfies(version, range, { includePrerelease: true }),
      },
    ],
  };
}

async function readAdvisoryFile(path: string): Promise<Advisory[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    const nested = asRecord(parsed)?.vulns;
    const records = Array.isArray(parsed)
      ? parsed
      : Array.isArray(nested)
        ? nested
        : [parsed];
    const advisories = records.map((record) => parseOsvRecord(record));
    if (advisories.includes(undefined)) {
      throw new Error('it holds a record without an OSV `id` and `affected`');
    }
    return advisories.filter((advisory) => advisory !== undefined);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new AutotelError({
      type: 'io',
      code: AutotelErrorCodes.E_READ_FAILED,
      message: `Could not read OSV advisories from ${path}: ${reason}`,
      fix: 'Pass one OSV record, an array of them, or an OSV response with `vulns`. The format is at https://ossf.github.io/osv-schema/',
    });
  }
}

/** One OSV record, or undefined when it is not one. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- JSON from a file or api.osv.dev; every field is checked as it is read.
export function parseOsvRecord(value: unknown): Advisory | undefined {
  const record = asRecord(value);
  const id = asString(record?.id);
  if (!record || id === undefined || !Array.isArray(record.affected)) {
    return undefined;
  }
  const published = Date.parse(asString(record.published) ?? '');
  // A withdrawn record matches nothing.
  const affected = record.withdrawn === undefined ? record.affected : [];
  return {
    id,
    aliases: strings(record.aliases),
    summary: asString(record.summary),
    severity: severityOf(id, record),
    ...(Number.isFinite(published) && { publishedAtMs: published }),
    affected: affected.flatMap((entry) => parseAffectedPackage(entry) ?? []),
  };
}

function severityOf(id: string, record: UnknownRecord): AdvisorySeverity {
  // OSV gives malicious packages a prefix of their own and no severity.
  if (id.startsWith('MAL-')) return 'critical';
  const stated = asString(asRecord(record.database_specific)?.severity);
  const known = ['critical', 'high', 'moderate', 'low'] as const;
  return known.find((name) => name === stated?.toLowerCase()) ?? 'unknown';
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- one `affected` entry of an OSV record; every field is checked as it is read.
function parseAffectedPackage(value: unknown): AffectedPackage | undefined {
  const entry = asRecord(value);
  const target = asRecord(entry?.package);
  const name = asString(target?.name);
  if (name === undefined || asString(target?.ecosystem) !== 'npm') {
    return undefined;
  }
  const versions = new Set(strings(entry?.versions));
  const ranges = (Array.isArray(entry?.ranges) ? entry.ranges : [])
    .map((range) => asRecord(range))
    .filter((range) => asString(range?.type) !== 'GIT')
    .map((range) => rangeEvents(range?.events));
  return {
    name,
    fixedIn: ranges
      .flat()
      .filter((event) => event.kind === 'fixed')
      .map((event) => event.version),
    matches: (version) =>
      versions.has(version) ||
      ranges.some((events) => isInRange(version, events)),
  };
}

interface RangeEvent {
  kind: 'introduced' | 'fixed' | 'last_affected';
  version: string;
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- `events` of an OSV range; every field is checked as it is read.
function rangeEvents(value: unknown): RangeEvent[] {
  if (!Array.isArray(value)) return [];
  const kinds = ['introduced', 'fixed', 'last_affected'] as const;
  return value
    .flatMap((item) => {
      const event = asRecord(item);
      return kinds.flatMap((kind) => {
        const version = asString(event?.[kind]);
        if (version === undefined) return [];
        // OSV writes "from the first version" as 0.
        return [{ kind, version: version === '0' ? '0.0.0-0' : version }];
      });
    })
    .filter((event) => semver.valid(event.version) !== null)
    .toSorted((a, b) => semver.compare(a.version, b.version));
}

/** OSV's own evaluation: walk the events in order, switching on and off. */
function isInRange(version: string, events: readonly RangeEvent[]): boolean {
  if (semver.valid(version) === null) return false;
  let isAffected = false;
  for (const event of events) {
    const order = semver.compare(version, event.version);
    if (event.kind === 'introduced' && order >= 0) isAffected = true;
    if (event.kind === 'fixed' && order >= 0) isAffected = false;
    if (event.kind === 'last_affected' && order > 0) isAffected = false;
  }
  return isAffected;
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a list field of an OSV record; anything but a string is dropped.
function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap((item) => asString(item) ?? [])
    : [];
}

/** Fetches a JSON object from OSV; a batch of queries makes it a POST. */
export type FetchJson = (
  path: string,
  batch?: OsvBatch,
) => Promise<UnknownRecord | undefined>;

async function fetchOsv(
  path: string,
  batch?: OsvBatch,
): Promise<UnknownRecord | undefined> {
  const response = await fetch(`${OSV_API}${path}`, {
    ...(batch && {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new AutotelError({
      type: 'runtime',
      code: AutotelErrorCodes.E_UNKNOWN,
      message: `api.osv.dev answered HTTP ${response.status}`,
      retryable: response.status === 429 || response.status >= 500,
      fix: 'Try again, or pass a downloaded copy with --advisories <file>',
    });
  }
  return asRecord(await response.json());
}

interface OsvBatch {
  queries: OsvQuery[];
}

interface OsvQuery {
  package: { name: string; ecosystem: 'npm' };
  version: string;
  page_token?: string;
}

async function queryOsv(
  packages: PackageVersion[],
  fetchJson: FetchJson,
): Promise<Advisory[]> {
  const ids = new Set<string>();
  let pending: OsvQuery[] = packages.map(({ name, version }) => ({
    package: { name, ecosystem: 'npm' },
    version,
  }));
  while (pending.length > 0) {
    const batch = pending.slice(0, OSV_BATCH);
    pending = pending.slice(OSV_BATCH);
    const answer = await fetchJson('/querybatch', { queries: batch });
    const results = Array.isArray(answer?.results) ? answer.results : [];
    for (const [index, item] of results.entries()) {
      const result = asRecord(item);
      const vulns = Array.isArray(result?.vulns) ? result.vulns : [];
      for (const vuln of vulns) {
        const id = asString(asRecord(vuln)?.id);
        if (id !== undefined) ids.add(id);
      }
      const token = asString(result?.next_page_token);
      const query = batch[index];
      if (token && query) pending.push({ ...query, page_token: token });
    }
  }

  const advisories: Advisory[] = [];
  const queue = [...ids];
  while (queue.length > 0) {
    const records = await Promise.all(
      queue
        .splice(0, OSV_CONCURRENCY)
        .map(async (id) => fetchJson(`/vulns/${encodeURIComponent(id)}`)),
    );
    advisories.push(
      ...records.flatMap((record) => parseOsvRecord(record) ?? []),
    );
  }
  return advisories;
}
