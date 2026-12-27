import type { LogRecord, SpanRecord } from 'autotel-mcp';
import {
  SECURITY_ATTR,
  parseSecuritySeverity,
  SECURITY_SEVERITIES,
  type SecuritySeverity,
} from 'autotel/security-schema';
import {
  endedAtMs,
  httpStatus,
  isDenied,
  isServerSpan,
  isoTime,
  tagText,
  groupBy,
} from './security-spans.js';

/** Everything the investigation could read. */
export interface IncidentEvidence {
  spans: readonly SpanRecord[];
  logs: readonly LogRecord[];
  /** Whether the backend keeps logs at all. */
  hasLogs: boolean;
  truncated: boolean;
}

/** Something the telemetry states. */
export interface ConfirmedFact {
  at: string;
  service: string;
  operation: string;
  traceId: string;
  spanId?: string;
  severity: SecuritySeverity;
  what: string;
}

/** A conclusion drawn from facts, with the spans it rests on. */
export interface InferredFinding {
  what: string;
  because: string;
  severity: SecuritySeverity;
  evidence: Array<{ traceId: string; spanId: string }>;
}

export interface IncidentReport {
  severity: SecuritySeverity | null;
  confirmed: ConfirmedFact[];
  inferred: InferredFinding[];
  /** What this telemetry cannot answer, and what would close the gap. */
  notVisible: string[];
}

/** Denials on one operation before a success there reads as a way in. */
const DENIALS_BEFORE_SUCCESS = 5;
const MAX_LOG_LENGTH = 200;

export function investigateIncident(
  evidence: IncidentEvidence,
): IncidentReport {
  const spans = evidence.spans.toSorted(
    (a, b) => a.startTimeUnixMs - b.startTimeUnixMs,
  );
  const confirmed = [
    ...spans.flatMap((span) => factsOf(span)),
    ...evidence.logs.flatMap((log) => factOfLog(log) ?? []),
  ].toSorted((a, b) => a.at.localeCompare(b.at));
  const inferred = [
    ...guessedIn(spans),
    ...untrustedThenActed(spans),
    ...suspectThenNewHost(spans),
  ];
  return {
    severity: highestSeverity([...confirmed, ...inferred]),
    confirmed,
    inferred,
    notVisible: gaps({ ...evidence, spans }),
  };
}

function highestSeverity(
  items: ReadonlyArray<{ severity: SecuritySeverity }>,
): SecuritySeverity | null {
  const found = new Set(items.map((item) => item.severity));
  return (
    SECURITY_SEVERITIES.findLast((severity) => found.has(severity)) ?? null
  );
}

function factsOf(span: SpanRecord): ConfirmedFact[] {
  const found: Array<[SecuritySeverity, string]> = [];
  const event = tagText(span, SECURITY_ATTR.event);
  if (event !== undefined) {
    const details = [
      tagText(span, SECURITY_ATTR.outcome),
      tagText(span, SECURITY_ATTR.reason),
      tagText(span, SECURITY_ATTR.targetId),
    ].filter((detail) => detail !== undefined);
    found.push([
      parseSecuritySeverity(tagText(span, SECURITY_ATTR.severity)),
      details.length > 0 ? `${event} (${details.join(', ')})` : event,
    ]);
  }
  if (SECURITY_ATTR.suspiciousRequest in span.tags) {
    const pattern = tagText(span, SECURITY_ATTR.signal) ?? 'unknown pattern';
    found.push(['warning', `probe: ${pattern}`]);
  }
  if (isServerSpan(span) && isDenied(span)) {
    found.push(['info', `denied with ${httpStatus(span)}`]);
  }
  if (isInjectionSuspect(span)) {
    found.push([
      'error',
      `prompt injection verdict: ${tagText(span, 'mcp.security.injection.verdict')}`,
    ]);
  }
  if (isTrue(span, 'mcp.tool.destructive')) {
    found.push(['info', `destructive tool ran: ${toolName(span)}`]);
  }
  return found.map(([severity, what]) => ({
    at: isoTime(span.startTimeUnixMs),
    service: span.serviceName,
    operation: span.operationName,
    traceId: span.traceId,
    spanId: span.spanId,
    severity,
    what,
  }));
}

function factOfLog(log: LogRecord): ConfirmedFact | undefined {
  if (!/^(error|fatal|critical)/i.test(log.severityText)) return undefined;
  return {
    at: isoTime(log.timestampUnixMs),
    service: log.serviceName ?? 'unknown',
    operation: 'log',
    traceId: log.traceId ?? '',
    ...(log.spanId !== undefined && { spanId: log.spanId }),
    severity: 'error',
    what: `logged: ${log.body.slice(0, MAX_LOG_LENGTH)}`,
  };
}

function isTrue(span: SpanRecord, key: string): boolean {
  return tagText(span, key) === 'true';
}

function toolName(span: SpanRecord): string {
  return tagText(span, 'gen_ai.tool.name') ?? span.operationName;
}

function isInjectionSuspect(span: SpanRecord): boolean {
  const verdict = tagText(span, 'mcp.security.injection.verdict');
  return verdict !== undefined && verdict !== 'clean';
}

function refs(...spans: SpanRecord[]): InferredFinding['evidence'] {
  return spans.map(({ traceId, spanId }) => ({ traceId, spanId }));
}

/** Many 401s or 403s on one operation, then a success from the same client. */
function guessedIn(spans: readonly SpanRecord[]): InferredFinding[] {
  const attempts = groupBy(
    spans.filter(
      (span) =>
        isServerSpan(span) && tagText(span, 'client.address') !== undefined,
    ),
    (span) =>
      JSON.stringify([
        span.tags['client.address'],
        span.serviceName,
        span.operationName,
      ]),
  );
  return [...attempts.values()].flatMap((own) => {
    const denials: SpanRecord[] = [];
    for (const span of own) {
      if (isDenied(span, [401, 403])) denials.push(span);
      const status = httpStatus(span);
      const isSuccess = status !== undefined && status >= 200 && status < 300;
      if (!isSuccess || denials.length < DENIALS_BEFORE_SUCCESS) continue;
      return [
        {
          what: `${String(span.tags['client.address'])} may have guessed its way into ${span.operationName}`,
          because: `${denials.length} denied attempts there, then a ${status}`,
          severity: 'critical' as const,
          evidence: refs(...denials.slice(-3), span),
        },
      ];
    }
    return [];
  });
}

function laterInTrace(
  spans: readonly SpanRecord[],
  earlier: (span: SpanRecord) => boolean,
  later: (span: SpanRecord) => boolean,
): Array<[SpanRecord, SpanRecord]> {
  return spans
    .filter((span) => earlier(span))
    .flatMap((first) => {
      const next = spans.find(
        (span) =>
          span.traceId === first.traceId &&
          span.startTimeUnixMs >= endedAtMs(first) &&
          later(span),
      );
      return next ? [[first, next] satisfies [SpanRecord, SpanRecord]] : [];
    });
}

function untrustedThenActed(spans: readonly SpanRecord[]): InferredFinding[] {
  return laterInTrace(
    spans,
    (span) =>
      isTrue(span, 'mcp.tool.untrusted_content') || isInjectionSuspect(span),
    (span) => isTrue(span, 'mcp.tool.destructive'),
  ).map(([read, acted]) => ({
    what: `${toolName(acted)} may have acted on instructions from outside content`,
    because: `${toolName(read)} returned untrusted content earlier in the same trace`,
    severity: 'error',
    evidence: refs(read, acted),
  }));
}

function suspectThenNewHost(spans: readonly SpanRecord[]): InferredFinding[] {
  return laterInTrace(
    spans,
    (span) =>
      isInjectionSuspect(span) || SECURITY_ATTR.suspiciousRequest in span.tags,
    (span) => tagText(span, SECURITY_ATTR.event) === 'egress.destination.new',
  ).map(([suspect, call]) => ({
    what: `data may have been sent to ${tagText(call, SECURITY_ATTR.targetId) ?? 'a new host'}`,
    because: `a first call to that host followed ${suspect.operationName} in the same trace`,
    severity: 'critical',
    evidence: refs(suspect, call),
  }));
}

function gaps(evidence: IncidentEvidence): string[] {
  const { spans } = evidence;
  const found: string[] = [];
  if (spans.length === 0) {
    return [
      'No spans matched. Check the trace ID or address, and the time window.',
    ];
  }
  if (evidence.truncated) {
    found.push(
      'The backend returned only part of the telemetry. Narrow the window or raise --limit.',
    );
  }
  const ids = new Set(spans.map((span) => span.spanId));
  const orphans = spans.filter(
    (span) => span.parentSpanId && !ids.has(span.parentSpanId),
  );
  if (orphans.length > 0) {
    found.push(
      `${orphans.length} spans have a parent that is missing here: a caller that is not traced, was sampled out, or belongs to another team's backend.`,
    );
  }
  const requests = spans.filter((span) => isServerSpan(span));
  const services = (from: readonly SpanRecord[]) =>
    [...new Set(from.map((span) => span.serviceName))].join(', ');
  const anonymous = requests.filter(
    (span) => tagText(span, 'client.address') === undefined,
  );
  if (anonymous.length > 0) {
    found.push(
      `Who sent ${anonymous.length} of ${requests.length} requests: no client.address on spans from ${services(anonymous)}.`,
    );
  }
  const reporting = new Set(
    spans
      .filter((span) => SECURITY_ATTR.event in span.tags)
      .map((span) => span.serviceName),
  );
  const silent = requests.filter((span) => !reporting.has(span.serviceName));
  if (silent.length > 0) {
    found.push(
      `Sign-in and permission decisions in ${services(silent)}: no securityEvent() was recorded there.`,
    );
  }
  if (!evidence.hasLogs) {
    found.push('Logs: this backend does not hold them.');
  }
  found.push(
    'Requests that sampling dropped, and services that send no telemetry: neither leaves a span to find.',
  );
  return found;
}
