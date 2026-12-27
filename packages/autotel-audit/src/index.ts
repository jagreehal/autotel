import {
  AUTOTEL_SAMPLING_TAIL_EVALUATED,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  createNoopRequestLogger,
  forceKeep,
  getRequestLoggerSafe,
} from 'autotel';
import type { RequestLogger } from 'autotel';
import {
  MISSING_CONTEXT_MESSAGE,
  noopAuditContext,
  resolveContextSafe,
  resolveOnMissingContext,
  toAttributeValue,
  warnMissingContextOnce,
  warnMissingLoggerOnce,
  type AuditContext,
  type OnMissingContext,
} from './context';

export type { AuditContext, OnMissingContext } from './context';
export { configureAudit } from './context';
export * from './security';
export * from './security-signals';
export * from './security-heartbeat';
export * from './runtime-inventory';
export {
  createDecoyCredential,
  type DecoyCredential,
  type DecoyCredentialOptions,
} from './decoys';
export * from './mcp-bridge';

export interface AuditMetadata {
  action: string;
  resource?: string;
  actorId?: string;
  category?: string;
  outcome?: 'success' | 'failure' | (string & {});
  /** Extra fields ride along as span attributes, so they must be attribute-shaped. */
  [key: string]: AuditMetadataValue;
}

/**
 * What a metadata field can hold: anything `toAttributeValue` can render onto a
 * span. Scalars and scalar arrays pass through; a Date becomes an ISO string;
 * anything else nested is JSON-serialized.
 */
export type AuditMetadataValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | Array<AuditMetadataValue>
  | { [key: string]: AuditMetadataValue };

export interface WithAuditOptions {
  ctx?: AuditContext;
  emitNow?: boolean;
  forceKeep?: boolean;
  logger?: RequestLogger;
  /**
   * Behaviour when no trace context can be resolved. Defaults to the
   * configureAudit() value, else `skip` when telemetry is off and `warn`
   * otherwise. See {@link OnMissingContext}.
   */
  onMissingContext?: OnMissingContext;
}

/** An attribute value, as OpenTelemetry allows one on a span. */
type AuditAttributeValue =
  string | number | boolean | string[] | number[] | boolean[];

function flattenAuditAttributes(
  metadata: AuditMetadata,
): Record<string, AuditAttributeValue> {
  const custom: Array<[string, AuditAttributeValue]> = [];
  for (const [key, value] of Object.entries(metadata)) {
    const attr = toAttributeValue(value);
    if (attr !== undefined) custom.push([`audit.${key}`, attr]);
  }

  return Object.fromEntries([['autotel.audit', true], ...custom]);
}

export function forceKeepAuditEvent(ctx?: AuditContext): void {
  const traceCtx = resolveContextSafe(ctx);
  if (!traceCtx) return;
  traceCtx.setAttribute(AUTOTEL_SAMPLING_TAIL_EVALUATED, true);
  traceCtx.setAttribute(AUTOTEL_SAMPLING_TAIL_KEEP, true);
  traceCtx.setAttribute('autotel.audit.force_keep', true);
  // Setting the attributes is not enough on its own: the tracing wrapper
  // writes the sampler's tail verdict after the body has run, which would
  // overwrite this one. forceKeep() also marks the span as claimed.
  forceKeep();
}

export function setAuditAttributes(
  metadata: AuditMetadata,
  ctx?: AuditContext,
): void {
  const traceCtx = resolveContextSafe(ctx);
  if (!traceCtx) return;
  traceCtx.setAttributes(flattenAuditAttributes(metadata));
}

export async function withAudit<T>(
  metadata: AuditMetadata,
  fn: (ctx: AuditContext, logger: RequestLogger) => T | Promise<T>,
  options: WithAuditOptions = {},
): Promise<T> {
  const traceCtx = resolveContextSafe(options.ctx);

  // No trace context: degrade per onMissingContext instead of throwing into
  // business logic. Audit is observability — it must never crash the caller.
  if (!traceCtx) {
    const mode = resolveOnMissingContext(options.onMissingContext);
    if (mode === 'throw') {
      throw new Error(MISSING_CONTEXT_MESSAGE);
    }
    if (mode === 'warn') {
      warnMissingContextOnce(metadata.action);
    }
    return fn(noopAuditContext(), options.logger ?? createNoopRequestLogger());
  }

  if (options.forceKeep !== false) {
    forceKeepAuditEvent(traceCtx);
  }

  setAuditAttributes(metadata, traceCtx);

  // A trace context may exist (e.g. caller-supplied options.ctx) without a
  // resolvable request logger. Record span attributes regardless and only skip
  // the canonical log line — never throw.
  let logger = options.logger ?? getRequestLoggerSafe() ?? undefined;
  if (!logger) {
    if (resolveOnMissingContext(options.onMissingContext) === 'warn') {
      warnMissingLoggerOnce(metadata.action);
    }
    logger = createNoopRequestLogger();
  }
  logger.set({
    audit: {
      ...metadata,
      forceKeep: options.forceKeep !== false,
    },
  });

  try {
    const result = await fn(traceCtx, logger);

    if (!metadata.outcome) {
      setAuditAttributes({ ...metadata, outcome: 'success' }, traceCtx);
    }

    if (options.emitNow) {
      logger.emitNow();
    }

    return result;
  } catch (error) {
    const asError = error instanceof Error ? error : new Error(String(error));
    setAuditAttributes({ ...metadata, outcome: 'failure' }, traceCtx);
    logger.error(asError, {
      audit: {
        action: metadata.action,
        resource: metadata.resource,
      },
    });

    if (options.emitNow) {
      logger.emitNow();
    }

    throw asError;
  }
}
