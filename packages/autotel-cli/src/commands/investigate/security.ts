import { Command } from 'commander';
import { toSpanSearchQuery, type SpanRecord } from 'autotel-mcp';
import { runInvestigate, type InvestigateFlags } from './runtime';
import {
  addBackendFlags,
  addTimeWindowFlags,
  backendFlagsFromOpts,
  intArg,
  windowFlagsFromOpts,
  type TimeWindowFlags,
} from './cli-helpers';
import { AutotelError, AutotelErrorCodes } from '../../lib/errors';
import { boolOpt, numberOpt, stringOpt } from '../../lib/opts.js';
import { SECURITY_DENIED_STATUSES } from 'autotel/security-schema';
import { loadAdvisories, type AdvisorySource } from './security-advisories.js';
import { findNewDestinations } from './security-destinations.js';
import {
  addRequests,
  findExposures,
  loadedPackages,
  meanTimeToClearMs,
  readInventory,
} from './security-exposure.js';
import { collectEvidence, type IncidentSubject } from './security-evidence.js';
import { investigateIncident } from './security-incident.js';
import { dedupeSpans, httpStatus, isTruncated } from './security-spans.js';

/**
 * `autotel security` — security telemetry for incident triage.
 *
 * Reads the stable schema emitted by autotel-audit:
 * - `security.event` / `security.category` / `security.severity` /
 *   `security.outcome` span attributes (securityEvent / withSecurity)
 * - `security.suspicious_request` + `security.signal`
 *   (createSecuritySignalProcessor)
 * - denied HTTP responses (401/403/429)
 */

export type SecurityWindowFlags = InvestigateFlags & TimeWindowFlags;

export type SecuritySummaryFlags = SecurityWindowFlags & {
  deniedStatuses?: number[];
};

export type SecurityEventsFlags = SecurityWindowFlags & {
  category?: string;
  severity?: string;
};

const DEFAULT_LIMIT = 500;
const SAMPLE_TRACE_IDS = 10;

function countBy(spans: SpanRecord[], tagKey: string) {
  const counts: Record<string, number> = {};
  for (const span of spans) {
    const value = span.tags[tagKey];
    if (value === undefined) continue;
    const key = String(value);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function topEntries(
  counts: Record<string, number>,
  n: number,
): Array<{ value: string; count: number }> {
  return Object.entries(counts)
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([value, count]) => ({ value, count }));
}

function sampleTraceIds(spans: SpanRecord[]): string[] {
  const ids = new Set<string>();
  for (const span of spans) {
    ids.add(span.traceId);
    if (ids.size >= SAMPLE_TRACE_IDS) break;
  }
  return [...ids];
}

function countByService(spans: SpanRecord[]) {
  const counts: Record<string, number> = {};
  for (const span of spans) {
    counts[span.serviceName] = (counts[span.serviceName] ?? 0) + 1;
  }
  return counts;
}

export async function runSecuritySummary(
  flags: SecuritySummaryFlags,
): Promise<void> {
  await runInvestigate('security summary', flags, async (backend) => {
    const limit = flags.limit ?? DEFAULT_LIMIT;
    const deniedStatuses = flags.deniedStatuses ?? [
      ...SECURITY_DENIED_STATUSES,
    ];
    const base = toSpanSearchQuery({
      serviceName: flags.serviceName,
      lookbackMinutes: flags.lookbackMinutes,
      from: flags.from,
      to: flags.to,
      limit,
    });

    const [events, suspicious, deniedNew, deniedLegacy] = await Promise.all([
      backend.searchSpans({
        ...base,
        filters: [{ field: 'security.event', operator: 'exists' }],
      }),
      backend.searchSpans({
        ...base,
        filters: [{ field: 'security.suspicious_request', operator: 'exists' }],
      }),
      backend.searchSpans({
        ...base,
        filters: [
          {
            field: 'http.response.status_code',
            operator: 'in',
            value: deniedStatuses,
            valueType: 'number',
          },
        ],
      }),
      backend.searchSpans({
        ...base,
        filters: [
          {
            field: 'http.status_code',
            operator: 'in',
            value: deniedStatuses,
            valueType: 'number',
          },
        ],
      }),
    ]);

    const denied = dedupeSpans(deniedNew.items, deniedLegacy.items);
    const deniedByStatus: Record<string, number> = {};
    for (const span of denied) {
      const status = httpStatus(span);
      if (status === undefined) continue;
      deniedByStatus[status] = (deniedByStatus[status] ?? 0) + 1;
    }

    return {
      window: {
        lookbackMinutes: flags.lookbackMinutes ?? 60,
        from: flags.from,
        to: flags.to,
        limitPerQuery: limit,
      },
      securityEvents: {
        total: events.items.length,
        truncated: isTruncated(events, limit),
        bySeverity: countBy(events.items, 'security.severity'),
        byCategory: countBy(events.items, 'security.category'),
        byOutcome: countBy(events.items, 'security.outcome'),
        topEvents: topEntries(countBy(events.items, 'security.event'), 10),
        sampleTraceIds: sampleTraceIds(events.items),
      },
      suspiciousRequests: {
        total: suspicious.items.length,
        truncated: isTruncated(suspicious, limit),
        bySignal: countBy(suspicious.items, 'security.signal'),
        byService: countByService(suspicious.items),
        sampleTraceIds: sampleTraceIds(suspicious.items),
      },
      deniedResponses: {
        total: denied.length,
        truncated:
          isTruncated(deniedNew, limit) || isTruncated(deniedLegacy, limit),
        byStatus: deniedByStatus,
        topClients: topEntries(countBy(denied, 'client.address'), 10),
        sampleTraceIds: sampleTraceIds(denied),
      },
    };
  });
}

export async function runSecurityEvents(
  flags: SecurityEventsFlags,
): Promise<void> {
  await runInvestigate('security events', flags, async (backend) => {
    const base = toSpanSearchQuery({
      serviceName: flags.serviceName,
      lookbackMinutes: flags.lookbackMinutes,
      from: flags.from,
      to: flags.to,
      limit: flags.limit ?? DEFAULT_LIMIT,
    });

    const filters: NonNullable<typeof base.filters> = [
      { field: 'security.event', operator: 'exists' },
    ];
    if (flags.category !== undefined) {
      filters.push({
        field: 'security.category',
        operator: 'equals',
        value: flags.category,
      });
    }
    if (flags.severity !== undefined) {
      filters.push({
        field: 'security.severity',
        operator: 'equals',
        value: flags.severity,
      });
    }

    const result = await backend.searchSpans({ ...base, filters });
    return {
      totalCount: result.totalCount,
      truncated: isTruncated(result, flags.limit ?? DEFAULT_LIMIT),
      items: result.items.map((span) => ({
        traceId: span.traceId,
        spanId: span.spanId,
        serviceName: span.serviceName,
        operationName: span.operationName,
        startTimeUnixMs: span.startTimeUnixMs,
        event: span.tags['security.event'],
        category: span.tags['security.category'],
        outcome: span.tags['security.outcome'],
        severity: span.tags['security.severity'],
        reason: span.tags['security.reason'],
      })),
    };
  });
}

/**
 * `autotel security mcp` — MCP protocol-boundary security signals emitted by
 * `autotel-mcp-instrumentation`:
 * - `mcp.security.injection.*` — pluggable classifier verdicts on tool args/results
 * - `mcp.security.budget.exceeded` — tool output over the configured char budget
 * - `mcp.tool.untrusted_content` — tools flagged via the WebMCP untrustedContentHint
 *
 * Keep these field literals in sync with `MCP_SEMCONV` in
 * `autotel-mcp-instrumentation/semantic-conventions`.
 */
const MCP_TOOL_NAME = 'gen_ai.tool.name';
const MCP_INJECTION_VERDICT = 'mcp.security.injection.verdict';
const MCP_INJECTION_SOURCE = 'mcp.security.injection.source';
const MCP_BUDGET_EXCEEDED = 'mcp.security.budget.exceeded';
const MCP_UNTRUSTED_CONTENT = 'mcp.tool.untrusted_content';

export async function runSecurityMcp(
  flags: SecurityWindowFlags,
): Promise<void> {
  await runInvestigate('security mcp', flags, async (backend) => {
    const limit = flags.limit ?? DEFAULT_LIMIT;
    const base = toSpanSearchQuery({
      serviceName: flags.serviceName,
      lookbackMinutes: flags.lookbackMinutes,
      from: flags.from,
      to: flags.to,
      limit,
    });

    const [injection, budget, untrusted] = await Promise.all([
      backend.searchSpans({
        ...base,
        filters: [{ field: MCP_INJECTION_VERDICT, operator: 'exists' }],
      }),
      backend.searchSpans({
        ...base,
        filters: [{ field: MCP_BUDGET_EXCEEDED, operator: 'exists' }],
      }),
      backend.searchSpans({
        ...base,
        filters: [{ field: MCP_UNTRUSTED_CONTENT, operator: 'exists' }],
      }),
    ]);

    const suspected = injection.items.filter(
      (span) =>
        span.tags[MCP_INJECTION_VERDICT] !== undefined &&
        String(span.tags[MCP_INJECTION_VERDICT]) !== 'clean',
    );
    const untrustedTrue = untrusted.items.filter(
      (span) => String(span.tags[MCP_UNTRUSTED_CONTENT]) === 'true',
    );

    return {
      window: {
        lookbackMinutes: flags.lookbackMinutes ?? 60,
        from: flags.from,
        to: flags.to,
        limitPerQuery: limit,
      },
      injection: {
        scanned: injection.items.length,
        truncated: isTruncated(injection, limit),
        suspected: suspected.length,
        byVerdict: countBy(injection.items, MCP_INJECTION_VERDICT),
        bySource: countBy(suspected, MCP_INJECTION_SOURCE),
        byTool: topEntries(countBy(suspected, MCP_TOOL_NAME), 10),
        sampleTraceIds: sampleTraceIds(suspected),
      },
      budgetBreaches: {
        total: budget.items.length,
        truncated: isTruncated(budget, limit),
        byTool: topEntries(countBy(budget.items, MCP_TOOL_NAME), 10),
        byService: countByService(budget.items),
        sampleTraceIds: sampleTraceIds(budget.items),
      },
      untrustedContent: {
        toolCalls: untrustedTrue.length,
        truncated: isTruncated(untrusted, limit),
        byTool: topEntries(countBy(untrustedTrue, MCP_TOOL_NAME), 10),
      },
    };
  });
}

export type SecurityExposureFlags = SecurityWindowFlags & AdvisorySource;

const DAY_MINUTES = 24 * 60;
/** Each instance reports hourly, in a few spans. */
const INVENTORY_LIMIT = 1000;

/** The flags' window as times, with this command's own default length. */
function windowOf(flags: SecurityWindowFlags, defaultMinutes: number) {
  const query = toSpanSearchQuery({
    from: flags.from,
    to: flags.to,
    lookbackMinutes: flags.lookbackMinutes ?? defaultMinutes,
  });
  const endMs = query.endTimeUnixMs ?? Date.now();
  return {
    startMs: query.startTimeUnixMs ?? endMs - defaultMinutes * 60_000,
    endMs,
  };
}

/** `autotel security exposure`: known vulnerabilities in what is running. */
export async function runSecurityExposure(
  flags: SecurityExposureFlags,
): Promise<void> {
  if (!flags.osv && flags.file === undefined && flags.affected === undefined) {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_INPUT,
      message: 'security exposure needs vulnerabilities to look for',
      fix: "Pass --affected 'lodash@<4.17.21', --advisories <osv.json>, or --osv to ask api.osv.dev (it receives your package names and versions)",
    });
  }
  await runInvestigate('security exposure', flags, async (backend) => {
    const window = windowOf(flags, DAY_MINUTES);
    const inventory = await readInventory(backend, {
      ...(flags.serviceName !== undefined && { service: flags.serviceName }),
      startTimeUnixMs: window.startMs,
      endTimeUnixMs: window.endMs,
      limit: flags.limit ?? INVENTORY_LIMIT,
    });
    const { reports, truncated } = inventory;
    const advisories = await loadAdvisories(flags, () =>
      loadedPackages(reports),
    );
    const findings = await addRequests(
      backend,
      findExposures(inventory, advisories, window),
      reports,
      window,
    );
    const reporting = new Set(reports.map((report) => report.service));
    const { services } = await backend.listServices();
    const count = (status: string) =>
      findings.filter((finding) => finding.status === status).length;
    return {
      window: {
        from: new Date(window.startMs).toISOString(),
        to: new Date(window.endMs).toISOString(),
      },
      summary: {
        exposed: count('exposed'),
        running: count('running'),
        unconfirmed: count('unconfirmed'),
        cleared: count('cleared'),
        meanTimeToClearMs: meanTimeToClearMs(findings),
      },
      findings,
      coverage: {
        servicesReporting: [...reporting],
        servicesWithoutInventory: services.filter(
          (service) =>
            !reporting.has(service) &&
            (flags.serviceName ?? service) === service,
        ),
        servicesMissingEsModules: [
          ...new Set(
            reports
              .filter((report) => report.coverage !== 'modules')
              .map((report) => report.service),
          ),
        ],
        partialReports: reports.filter((report) => report.isPartial).length,
        truncated,
      },
    };
  });
}

export type SecurityDestinationsFlags = SecurityWindowFlags & {
  baselineMinutes?: number;
  maxChecks?: number;
};

/** `autotel security destinations`: hosts called now and not before. */
export async function runSecurityDestinations(
  flags: SecurityDestinationsFlags,
): Promise<void> {
  await runInvestigate('security destinations', flags, async (backend) => {
    const { startMs, endMs } = windowOf(flags, 60);
    const baselineStartMs =
      startMs - (flags.baselineMinutes ?? 7 * DAY_MINUTES) * 60_000;
    const result = await findNewDestinations(backend, {
      service: flags.serviceName,
      startMs,
      endMs,
      baselineStartMs,
      limit: flags.limit ?? DEFAULT_LIMIT,
      maxChecks: flags.maxChecks ?? 50,
    });
    return {
      window: {
        from: new Date(startMs).toISOString(),
        to: new Date(endMs).toISOString(),
        baselineFrom: new Date(baselineStartMs).toISOString(),
      },
      ...result,
    };
  });
}

export type SecurityInvestigateFlags = SecurityWindowFlags & {
  traceId?: string;
  client?: string;
};

/** What to investigate, when the flags name exactly one thing. */
function subjectOf(
  flags: SecurityInvestigateFlags,
): IncidentSubject | undefined {
  const { traceId, client } = flags;
  if (traceId !== undefined && client !== undefined) return undefined;
  if (traceId !== undefined) return { traceId };
  return client === undefined ? undefined : { client };
}

/** `autotel security investigate`: one trace, or one client's traces. */
export async function runSecurityInvestigate(
  flags: SecurityInvestigateFlags,
): Promise<void> {
  const subject = subjectOf(flags);
  if (!subject) {
    throw new AutotelError({
      type: 'validation',
      code: AutotelErrorCodes.E_INVALID_INPUT,
      message: 'security investigate needs a trace ID or --client, not both',
      fix: 'Pass a trace ID, or --client <address> for everything that client sent',
    });
  }
  await runInvestigate('security investigate', flags, async (backend) => {
    const { traces, evidence } = await collectEvidence(backend, {
      ...windowOf(flags, 60),
      subject,
      service: flags.serviceName,
      limit: flags.limit ?? DEFAULT_LIMIT,
    });
    return {
      subject,
      traces,
      ...investigateIncident(evidence),
    };
  });
}

function csvIntArg(value: string): number[] {
  return value
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((n) => !Number.isNaN(n));
}

export function registerSecurityCommands(program: Command): void {
  const securityCmd = new Command('security').description(
    'Security telemetry: events, suspicious requests, denied responses (JSON)',
  );

  const summaryCmd = addTimeWindowFlags(new Command('summary'))
    .description(
      'Security posture summary: events by severity/category, probe signals, denied responses with top clients',
    )
    .option(
      '--denied-statuses <csv>',
      'HTTP statuses counted as denied (default 401,403,429)',
      csvIntArg,
    )
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runSecuritySummary({
        ...backendFlagsFromOpts(o),
        ...windowFlagsFromOpts(o),
        // SAFETY: csvIntArg is this option's parser, so a present value is the
        // number[] it returned.
        deniedStatuses: o.deniedStatuses as number[] | undefined,
      });
    });

  const eventsCmd = addTimeWindowFlags(new Command('events'))
    .description('List spans carrying security events (security.* schema)')
    .option('--category <name>', 'Filter by security.category')
    .option('--severity <level>', 'Filter by security.severity')
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runSecurityEvents({
        ...backendFlagsFromOpts(o),
        ...windowFlagsFromOpts(o),
        category: stringOpt(o, 'category'),
        severity: stringOpt(o, 'severity'),
      });
    });

  const mcpCmd = addTimeWindowFlags(new Command('mcp'))
    .description(
      'MCP protocol-boundary security: prompt-injection verdicts, output-budget breaches, untrusted-content tool calls',
    )
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runSecurityMcp({
        ...backendFlagsFromOpts(o),
        ...windowFlagsFromOpts(o),
      });
    });

  const exposureCmd = addTimeWindowFlags(new Command('exposure'))
    .description(
      'Known vulnerabilities in the packages your services have loaded, the requests that reach them, and how long they have run (needs startRuntimeInventory())',
    )
    .option(
      '--affected <package@range>',
      "Look for one package, e.g. 'lodash@<4.17.21'",
    )
    .option('--advisories <file>', 'Look for the OSV advisories in this file')
    .option(
      '--osv',
      'Ask api.osv.dev, which receives your package names and versions',
    )
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runSecurityExposure({
        ...backendFlagsFromOpts(o),
        ...windowFlagsFromOpts(o),
        affected: stringOpt(o, 'affected'),
        file: stringOpt(o, 'advisories'),
        osv: boolOpt(o, 'osv'),
      });
    });

  const destinationsCmd = addTimeWindowFlags(new Command('destinations'))
    .description('Hosts your services called in the window and not before it')
    .option(
      '--baseline-minutes <n>',
      'How far back a host must be absent to count as new (default 7 days)',
      intArg,
    )
    .option(
      '--max-checks <n>',
      'Hosts to look up in the baseline, one search each (default 50)',
      intArg,
    )
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runSecurityDestinations({
        ...backendFlagsFromOpts(o),
        ...windowFlagsFromOpts(o),
        baselineMinutes: numberOpt(o, 'baselineMinutes'),
        maxChecks: numberOpt(o, 'maxChecks'),
      });
    });

  const investigateCmd = addTimeWindowFlags(new Command('investigate'))
    .description(
      'One incident as a timeline: what is confirmed, what is inferred from it, and what the telemetry cannot show',
    )
    .argument('[traceId]', 'Trace ID')
    .option('--client <address>', 'Everything this client address sent')
    .action(async function (this: Command, traceId: string | undefined) {
      const o = this.optsWithGlobals();
      await runSecurityInvestigate({
        ...backendFlagsFromOpts(o),
        ...windowFlagsFromOpts(o),
        traceId,
        client: stringOpt(o, 'client'),
      });
    });

  addBackendFlags(securityCmd);
  securityCmd.addCommand(summaryCmd);
  securityCmd.addCommand(eventsCmd);
  securityCmd.addCommand(mcpCmd);
  securityCmd.addCommand(exposureCmd);
  securityCmd.addCommand(destinationsCmd);
  securityCmd.addCommand(investigateCmd);
  program.addCommand(securityCmd);
}
