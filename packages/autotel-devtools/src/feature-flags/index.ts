/* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unsafe-dictionary-type -- Decodes OTLP log attributes, whose values arrive untyped; each is type-checked before it joins a cohort. */
/** Log-based flag cohorts. Only the exact correlated span supplies outcomes. */
export interface FlagEvaluationRecord {
  traceId?: string;
  spanId?: string;
  service?: string;
  attributes?: Readonly<Record<string, unknown>>;
  body?: unknown;
}

export interface FlagOutcome {
  traceId: string;
  spanId: string;
  durationMs: number;
  failed: boolean;
}

export interface FlagCohort {
  key: string;
  service: string;
  variant?: string;
  value?: string | number | boolean;
  reason?: string;
  evaluations: number;
  spans: number;
  errors: number;
  errorRate: number | null;
  p95Ms: number | null;
  traceIds: string[];
}

export function isFlagEvaluation(log: FlagEvaluationRecord): boolean {
  return (
    log.body === 'feature_flag.evaluation' ||
    log.attributes?.['event.name'] === 'feature_flag.evaluation'
  );
}

/** Repeated evaluations count once per span for latency and errors. */
export function compareFlagEvaluations(
  logs: readonly FlagEvaluationRecord[],
  outcomes: readonly FlagOutcome[],
): FlagCohort[] {
  const bySpan = new Map(
    outcomes.map((span) => [JSON.stringify([span.traceId, span.spanId]), span]),
  );
  const groups = new Map<
    string,
    { row: FlagCohort; spans: Map<string, FlagOutcome> }
  >();
  for (const log of logs) {
    if (!isFlagEvaluation(log)) continue;
    const attrs = log.attributes ?? {};
    const key = attrs['feature_flag.key'];
    if (typeof key !== 'string' || !key) continue;
    const variant =
      typeof attrs['feature_flag.result.variant'] === 'string'
        ? attrs['feature_flag.result.variant']
        : undefined;
    const raw = attrs['feature_flag.result.value'];
    const value =
      typeof raw === 'string' ||
      typeof raw === 'boolean' ||
      typeof raw === 'number'
        ? raw
        : undefined;
    const reason =
      typeof attrs['feature_flag.result.reason'] === 'string'
        ? attrs['feature_flag.result.reason']
        : undefined;
    const service = log.service ?? '';
    const id = JSON.stringify([service, key, variant, value, reason]);
    let group = groups.get(id);
    if (!group) {
      group = {
        row: {
          key,
          service,
          variant,
          value,
          reason,
          evaluations: 0,
          spans: 0,
          errors: 0,
          errorRate: null,
          p95Ms: null,
          traceIds: [],
        },
        spans: new Map(),
      };
      groups.set(id, group);
    }
    group.row.evaluations++;
    if (log.traceId && log.spanId) {
      const spanKey = JSON.stringify([log.traceId, log.spanId]);
      const outcome = bySpan.get(spanKey);
      if (outcome) group.spans.set(spanKey, outcome);
    }
    if (
      log.traceId &&
      !group.row.traceIds.includes(log.traceId) &&
      group.row.traceIds.length < 5
    )
      group.row.traceIds.push(log.traceId);
  }
  return [...groups.values()]
    .map(({ row, spans }) => {
      const durations = [...spans.values()]
        .map((span) => span.durationMs)
        .sort((a, b) => a - b);
      row.spans = spans.size;
      row.errors = [...spans.values()].filter((span) => span.failed).length;
      row.errorRate = spans.size ? row.errors / spans.size : null;
      row.p95Ms = durations.length
        ? durations[Math.ceil(durations.length * 0.95) - 1]
        : null;
      return row;
    })
    .sort((a, b) => b.evaluations - a.evaluations);
}
