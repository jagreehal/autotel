import type { SpanRecord, TelemetryBackend, TraceRecord } from 'autotel-mcp';
import { SECURITY_INVENTORY_ATTR } from 'autotel/security-schema';
import type {
  Advisory,
  AdvisorySeverity,
  AffectedPackage,
  PackageVersion,
} from './security-advisories.js';
import {
  endedAtMs,
  isServerSpan,
  isTruncated,
  isoTime,
  tagText,
  groupBy,
} from './security-spans.js';

/** What one process said it had loaded, at one moment. */
export interface InventoryReport {
  service: string;
  serviceVersion?: string;
  instance: string;
  atMs: number;
  intervalMs: number;
  /** `modules`, or `commonjs` when ES module imports are missing from it. */
  coverage: string;
  packages: PackageVersion[];
  /** Some of its spans are missing, so a package not listed may still be there. */
  isPartial: boolean;
}

export interface InventoryResult {
  reports: InventoryReport[];
  truncated: boolean;
}

export interface ExposureWindow {
  startMs: number;
  endMs: number;
}

/**
 * - `exposed`: loaded now, and requests reached the service while it was.
 * - `running`: loaded now, with no request seen.
 * - `unconfirmed`: seen earlier, and what reports now cannot show it is gone.
 * - `cleared`: every instance reporting now lists all it loaded, without it.
 */
export type ExposureStatus = 'exposed' | 'running' | 'unconfirmed' | 'cleared';

export interface EntryPoint {
  service: string;
  operation: string;
  requests: number;
  lastSeen: string;
}

export interface ExposureFinding {
  id: string;
  aliases: string[];
  summary?: string;
  severity: AdvisorySeverity;
  service: string;
  package: string;
  versions: string[];
  fixedIn: string[];
  status: ExposureStatus;
  instances: number;
  firstSeen: string;
  /** Already loaded when the window opened, so `firstSeen` is a latest bound. */
  isOlderThanWindow: boolean;
  lastSeen: string;
  published?: string;
  /** From the later of first seen and published, to last seen or now. */
  exposedForMs: number;
  lastRequest?: string;
  entryPoints: EntryPoint[];
}

/** An instance is taken as stopped after missing this many reports. */
const MISSED_REPORTS = 2;
const TRACE_SAMPLE = 100;
const MAX_ENTRY_POINTS = 10;

const STATUS_ORDER = ['exposed', 'running', 'unconfirmed', 'cleared'];
const SEVERITY_ORDER = ['critical', 'high', 'moderate', 'low', 'unknown'];

export async function readInventory(
  backend: TelemetryBackend,
  query: Parameters<TelemetryBackend['searchSpans']>[0] & { limit: number },
): Promise<InventoryResult> {
  const result = await backend.searchSpans({
    ...query,
    filters: [{ field: SECURITY_INVENTORY_ATTR.packages, operator: 'exists' }],
  });
  const byReport = groupBy(
    result.items.filter(
      (span) => SECURITY_INVENTORY_ATTR.packages in span.tags,
    ),
    (span) => tagText(span, SECURITY_INVENTORY_ATTR.reportId) ?? span.spanId,
  );
  return {
    reports: [...byReport.values()].flatMap((spans) => toReport(spans) ?? []),
    truncated: isTruncated(result, query.limit),
  };
}

function toReport(spans: SpanRecord[]): InventoryReport | undefined {
  const [first] = spans;
  if (!first) return undefined;
  const chunks = new Map(
    spans.map((span) => [
      tagText(span, SECURITY_INVENTORY_ATTR.chunk),
      tagText(span, SECURITY_INVENTORY_ATTR.packages) ?? '',
    ]),
  );
  const packages = [...chunks.values()]
    .flatMap((text) => text.split(','))
    .flatMap((entry) => {
      const [name, version] = entry.split(' ');
      return name && version ? [{ name, version }] : [];
    });
  const expected = Number(first.tags[SECURITY_INVENTORY_ATTR.packageCount]);
  return {
    service: first.serviceName,
    // Datadog calls it `version`.
    serviceVersion:
      tagText(first, 'service.version') ?? tagText(first, 'version'),
    instance: tagText(first, SECURITY_INVENTORY_ATTR.instanceId) ?? '',
    atMs: Math.min(...spans.map((span) => span.startTimeUnixMs)),
    intervalMs: Number(first.tags[SECURITY_INVENTORY_ATTR.intervalMs]),
    coverage: tagText(first, SECURITY_INVENTORY_ATTR.coverage) ?? 'none',
    packages,
    // Without a count there is no telling, which reads as partial.
    isPartial: !(packages.length >= expected),
  };
}

/** Every package version the reports name, once. */
export function loadedPackages(
  reports: readonly InventoryReport[],
): PackageVersion[] {
  const byEntry = new Map(
    reports
      .flatMap((report) => report.packages)
      .map((item) => [`${item.name} ${item.version}`, item]),
  );
  return [...byEntry.values()];
}

/** Findings without the requests that reached them; see {@link addRequests}. */
export function findExposures(
  inventory: InventoryResult,
  advisories: readonly Advisory[],
  window: ExposureWindow,
): ExposureFinding[] {
  const byService = groupBy(inventory.reports, (report) => report.service);
  return [...byService.values()].flatMap((own) =>
    advisories.flatMap((advisory) =>
      advisory.affected.flatMap(
        (affected) =>
          exposureOf(
            { ...inventory, reports: own },
            advisory,
            affected,
            window,
          ) ?? [],
      ),
    ),
  );
}

function affectedVersions(
  report: InventoryReport,
  affected: AffectedPackage,
): string[] {
  return report.packages
    .filter(
      ({ name, version }) =>
        name === affected.name && affected.matches(version),
    )
    .map(({ version }) => version);
}

/** Whether a package missing from this report is really not loaded. */
function listsEverything(report: InventoryReport): boolean {
  return !report.isPartial && report.coverage === 'modules';
}

/** The last report of each instance that is still reporting. */
function liveReports(
  reports: readonly InventoryReport[],
  endMs: number,
): InventoryReport[] {
  const latest = new Map<string, InventoryReport>();
  for (const report of reports) {
    const known = latest.get(report.instance);
    if (!known || report.atMs > known.atMs) latest.set(report.instance, report);
  }
  return [...latest.values()].filter(
    (report) => endMs - report.atMs <= MISSED_REPORTS * report.intervalMs,
  );
}

function exposureOf(
  inventory: InventoryResult,
  advisory: Advisory,
  affected: AffectedPackage,
  window: ExposureWindow,
): ExposureFinding | undefined {
  const { reports } = inventory;
  const hits = reports.filter(
    (report) => affectedVersions(report, affected).length > 0,
  );
  const [first] = hits;
  if (!first) return undefined;

  const live = liveReports(reports, window.endMs);
  const running = live.filter((report) => hits.includes(report));
  const isGone =
    running.length === 0 &&
    !inventory.truncated &&
    live.length > 0 &&
    live.every((report) => listsEverything(report));
  const times = hits.map((report) => report.atMs);
  const firstMs = Math.min(...times);
  const lastMs = running.length > 0 ? window.endMs : Math.max(...times);
  const { publishedAtMs } = advisory;

  return {
    id: advisory.id,
    aliases: advisory.aliases,
    summary: advisory.summary,
    severity: advisory.severity,
    service: first.service,
    package: affected.name,
    versions: [
      ...new Set(hits.flatMap((report) => affectedVersions(report, affected))),
    ],
    fixedIn: affected.fixedIn,
    status: running.length > 0 ? 'running' : isGone ? 'cleared' : 'unconfirmed',
    instances: new Set(
      (running.length > 0 ? running : hits).map((r) => r.instance),
    ).size,
    firstSeen: isoTime(firstMs),
    isOlderThanWindow: firstMs - window.startMs <= first.intervalMs,
    lastSeen: isoTime(Math.max(...times)),
    ...(publishedAtMs !== undefined && { published: isoTime(publishedAtMs) }),
    exposedForMs: Math.max(0, lastMs - Math.max(firstMs, publishedAtMs ?? 0)),
    entryPoints: [],
  };
}

/** The request that started the work in a trace, wherever it came in. */
function entrySpan(trace: TraceRecord): SpanRecord | undefined {
  const ids = new Set(trace.spans.map((span) => span.spanId));
  return trace.spans
    .filter((span) => !span.parentSpanId || !ids.has(span.parentSpanId))
    .filter((span) => isServerSpan(span))
    .toSorted((a, b) => a.startTimeUnixMs - b.startTimeUnixMs)[0];
}

/** When one instance is known to have had an affected package loaded. */
interface AffectedPeriod {
  serviceVersion?: string;
  fromMs: number;
  /** Its last report of the package, or the window's end while it still runs. */
  toMs: number;
}

function affectedPeriods(
  finding: ExposureFinding,
  reports: readonly InventoryReport[],
  window: ExposureWindow,
): AffectedPeriod[] {
  const affected = reports.filter((report) =>
    report.packages.some(
      (item) =>
        item.name === finding.package &&
        finding.versions.includes(item.version),
    ),
  );
  const live = new Set(liveReports(reports, window.endMs));
  const byInstance = groupBy(affected, (report) => report.instance);
  return [...byInstance.values()].map((own) => {
    const times = own.map((report) => report.atMs);
    return {
      serviceVersion: own.find((report) => report.serviceVersion)
        ?.serviceVersion,
      fromMs: Math.min(...times),
      toMs: own.some((report) => live.has(report))
        ? window.endMs
        : Math.max(...times),
    };
  });
}

/** Whether this span may be an affected instance at work. */
function ranAffected(
  span: SpanRecord,
  service: string,
  periods: readonly AffectedPeriod[],
): boolean {
  if (span.serviceName !== service) return false;
  const version = tagText(span, 'service.version') ?? tagText(span, 'version');
  return periods.some(
    (period) =>
      period.fromMs <= endedAtMs(span) &&
      span.startTimeUnixMs <= period.toMs &&
      // During a rollout two versions serve at once; this tells them apart.
      (version === undefined ||
        period.serviceVersion === undefined ||
        period.serviceVersion === version),
  );
}

/** Add the requests that reached each finding, from a sample of traces. */
export async function addRequests(
  backend: Pick<TelemetryBackend, 'searchTraces'>,
  findings: readonly ExposureFinding[],
  reports: readonly InventoryReport[],
  window: ExposureWindow,
): Promise<ExposureFinding[]> {
  const traces = new Map<string, TraceRecord[]>();
  // One service after another: hosted backends allow few searches a minute.
  for (const service of new Set(findings.map((finding) => finding.service))) {
    const { items } = await backend.searchTraces({
      service,
      startTimeUnixMs: window.startMs,
      endTimeUnixMs: window.endMs,
      limit: TRACE_SAMPLE,
    });
    traces.set(service, items);
  }

  return findings
    .map((finding) => {
      const periods = affectedPeriods(
        finding,
        reports.filter((report) => report.service === finding.service),
        window,
      );
      const entries = (traces.get(finding.service) ?? [])
        .filter((trace) =>
          trace.spans.some((span) =>
            ranAffected(span, finding.service, periods),
          ),
        )
        .flatMap((trace) => entrySpan(trace) ?? []);
      return withRequests(finding, entries);
    })
    .toSorted(
      (a, b) =>
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        SEVERITY_ORDER.indexOf(a.severity) -
          SEVERITY_ORDER.indexOf(b.severity) ||
        b.exposedForMs - a.exposedForMs,
    );
}

/** `GET /orders/:id`, or the span's name when it has no route. */
function entryName(span: SpanRecord): string {
  const route = tagText(span, 'http.route');
  if (route === undefined) return span.operationName;
  const method =
    tagText(span, 'http.request.method') ?? tagText(span, 'http.method');
  return method === undefined ? route : `${method} ${route}`;
}

function withRequests(
  finding: ExposureFinding,
  entries: SpanRecord[],
): ExposureFinding {
  if (entries.length === 0) return finding;
  const byEntry = groupBy(entries, (span) =>
    JSON.stringify([span.serviceName, entryName(span)]),
  );
  const latest = (spans: SpanRecord[]) =>
    isoTime(Math.max(...spans.map((span) => span.startTimeUnixMs)));
  const entryPoints = [...byEntry.values()]
    .flatMap((spans) =>
      spans.slice(0, 1).map((span) => ({
        service: span.serviceName,
        operation: entryName(span),
        requests: spans.length,
        lastSeen: latest(spans),
      })),
    )
    .toSorted((a, b) => b.requests - a.requests)
    .slice(0, MAX_ENTRY_POINTS);
  return {
    ...finding,
    status: finding.status === 'running' ? 'exposed' : finding.status,
    lastRequest: latest(entries),
    entryPoints,
  };
}

/** The mean time from exposure to the fix running, over what was cleared. */
export function meanTimeToClearMs(
  findings: readonly ExposureFinding[],
): number | null {
  const cleared = findings.filter((finding) => finding.status === 'cleared');
  if (cleared.length === 0) return null;
  const total = cleared.reduce((sum, finding) => sum + finding.exposedForMs, 0);
  return Math.round(total / cleared.length);
}
