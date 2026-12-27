/* oxlint-disable anti-slop/no-runtime-typeof -- span attributes arrive as OpenTelemetry's AttributeValue union, which typeof narrows. */
import {
  HTTP_STATUS_ATTRIBUTES,
  SECURITY_ATTR,
  SECURITY_DENIED_STATUSES,
  SECURITY_METRICS,
} from 'autotel/security-schema';
import {
  createActionChainDetector,
  type LlmActionChainSuspiciousSignal,
} from './action-chain.js';
import {
  createAutomationDetector,
  type AutomatedClientSignal,
  type AutomationOptions,
} from './automated-client.js';
import { createDecoyRouteDetector, type DecoyRouteSignal } from './decoys.js';
import { lazyCounter } from './lazy-counter';
import {
  createOutboundDetector,
  type NewDestinationSignal,
  type OutboundOptions,
} from './outbound.js';
import { SlidingWindow } from './sliding-window.js';
import {
  keepSpan,
  readAttribute,
  readString,
  type MutableSpanLike,
  type ReadableSpanLike,
} from './span-shape.js';

export type { AttributeValue } from './span-shape.js';
export type { LlmActionChainSuspiciousSignal } from './action-chain.js';
export type {
  AutomatedClientSignal,
  AutomationOptions,
} from './automated-client.js';
export type { DecoyRouteSignal } from './decoys.js';
export type { NewDestinationSignal, OutboundOptions } from './outbound.js';

/**
 * Zero-code security signal derivation from spans you already have.
 *
 * `createSecuritySignalProcessor()` watches ordinary HTTP server spans and:
 *
 * - flags suspicious request paths (traversal, `.env`/`.git` probes,
 *   SQLi/XSS probes) at span start, marking them `security.suspicious_request`
 *   and force-keeping them through tail sampling
 * - counts denied responses (401/403/429 by default) into the
 *   `autotel.security.http.denied` metric
 * - detects auth-failure bursts per client (sliding window) and surfaces
 *   them via the `autotel.security.anomaly` metric and an `onSignal` callback
 * - reports requests to `decoyPaths`, and, when switched on, outbound calls to
 *   new hosts (`outbound`) and clients working at machine speed (`automation`)
 *
 * ```typescript
 * init({
 *   service: 'api',
 *   spanEnrichers: [createSecuritySignalProcessor()],
 * });
 * ```
 *
 * Detection rules, alert thresholds, and dashboards belong in your
 * observability backend — this processor's job is to make the signals
 * exist, survive sampling, and stay queryable under a stable schema.
 */

export interface SecuritySignalProcessor {
  onStart(span: MutableSpanLike): void;
  onEnding(span: MutableSpanLike): void;
  onEnd(span: ReadableSpanLike): void;
  shutdown(): Promise<void>;
  forceFlush(): Promise<void>;
}

export interface SuspiciousRequestSignal {
  signal: 'suspicious_request';
  /** Which pattern matched, e.g. `path_traversal`. */
  pattern: string;
  /** The matched request path/URL (as found on the span). */
  target: string;
}

export interface AuthFailureBurstSignal {
  signal: 'auth_failure_burst';
  /** Value of the configured key attribute (e.g. client address). */
  key: string;
  /** Denied responses observed inside the window. */
  count: number;
  windowMs: number;
  status: number;
}

export interface LlmExcessiveTokensSignal {
  signal: 'llm_excessive_tokens';
  /** Total tokens consumed by the single LLM call. */
  tokens: number;
  maxTokens: number;
  model?: string;
}

export interface LlmTokenBudgetSignal {
  signal: 'llm_token_budget_exceeded';
  /** Value of the configured key attribute (e.g. end-user id). */
  key: string;
  /** Tokens consumed inside the window. */
  tokens: number;
  budget: number;
  windowMs: number;
}

export type SecuritySignal =
  | SuspiciousRequestSignal
  | AuthFailureBurstSignal
  | LlmExcessiveTokensSignal
  | LlmTokenBudgetSignal
  | LlmActionChainSuspiciousSignal
  | DecoyRouteSignal
  | NewDestinationSignal
  | AutomatedClientSignal;

export interface BurstOptions {
  /** HTTP statuses counted toward a burst. Default `[401, 403]`. */
  statuses?: number[];
  /** Denied responses within the window that trigger a signal. Default 10. */
  threshold?: number;
  /** Sliding window size in milliseconds. Default 60_000. */
  windowMs?: number;
  /**
   * Span attribute identifying the client. Default `client.address`
   * (falls back to `http.client_ip`).
   */
  keyAttribute?: string;
  /** Max distinct clients tracked (oldest evicted). Default 10_000. */
  maxKeys?: number;
}

export interface LlmSignalOptions {
  /**
   * Single-call token ceiling (`gen_ai.usage.total_tokens`, or input+output).
   * Default 100_000. Pass `false` to disable the per-call check.
   */
  maxTokensPerCall?: number | false;
  /**
   * Sliding-window token budget per key — catches slow-drip abuse that
   * stays under the per-call ceiling (OWASP LLM10: Unbounded Consumption).
   * Off unless configured.
   */
  tokenBudget?: {
    budget: number;
    /** Window size in milliseconds. Default 300_000 (5 min). */
    windowMs?: number;
    /**
     * Span attribute identifying the consumer. Default `enduser.id`
     * (falls back to `client.address`).
     */
    keyAttribute?: string;
    /** Max distinct keys tracked (oldest evicted). Default 10_000. */
    maxKeys?: number;
  };
}

export interface SecuritySignalProcessorOptions {
  /** Flag suspicious request paths on span start. Default true. */
  detectSuspiciousRequests?: boolean;
  /** Additional name → pattern pairs checked against the request target. */
  extraPatterns?: Record<string, RegExp>;
  /** Force-keep flagged spans through tail sampling. Default true. */
  forceKeepSuspicious?: boolean;
  /** HTTP statuses counted as denied. Default `[401, 403, 429]`. */
  deniedStatuses?: number[];
  /** Burst detection over denied responses. Pass `false` to disable. */
  burst?: BurstOptions | false;
  /**
   * LLM consumption signals from `gen_ai.*` spans (OWASP LLM10).
   * Enabled with the per-call ceiling by default; pass `false` to disable.
   */
  llm?: LlmSignalOptions | false;
  /**
   * Detect destructive MCP tool calls that follow untrusted-content tool usage
   * on the same trace (Google's "read email then send externally" pattern).
   * Default true.
   */
  detectSuspiciousActionChains?: boolean;
  /** Max ms between untrusted and destructive tool calls on one trace. Default 300_000. */
  actionChainWindowMs?: number;
  /**
   * Paths no real client asks for, e.g. `/backup.zip`. A request to one records
   * a critical `decoy.touched` event. No route handler is needed. Matched
   * exactly, ignoring case, the query string and a trailing slash.
   */
  decoyPaths?: readonly string[];
  /**
   * Report outbound calls to a host this process has not called before.
   * Off by default; `true` learns for ten minutes first.
   */
  outbound?: boolean | OutboundOptions;
  /**
   * Report clients that work faster than a person can. Off by default. Needs
   * the real client address on the span, not the proxy's.
   */
  automation?: boolean | AutomationOptions;
  /** Emit `autotel.security.*` metrics. Default true. */
  metrics?: boolean;
  /** Called whenever a signal fires. Keep it fast and non-throwing. */
  onSignal?: (signal: SecuritySignal) => void;
  /** Clock override for tests. */
  now?: () => number;
}

/**
 * Conservative request-target patterns. Tuned for scanner/probe traffic —
 * high signal, low false-positive — not as a WAF. Extend via `extraPatterns`.
 */
export const SUSPICIOUS_REQUEST_PATTERNS = {
  path_traversal: /(\.\.[/\\]|%2e%2e(%2f|%5c|\/)|\.\.%2f|%252e%252e)/i,
  sensitive_file_probe:
    /(\/\.env\b|\/\.git\b|\/etc\/passwd|\/wp-admin\b|\/\.aws\b|\/id_rsa\b)/i,
  sqli_probe:
    /(\bunion\b[\s+%20]+(all[\s+%20]+)?select\b|'[\s+%20]*or[\s+%20]*'?1'?[\s+%20]*=[\s+%20]*'?1)/i,
  xss_probe: /(<script\b|%3cscript)/i,
  null_byte: /%00/,
} satisfies Record<string, RegExp>;

const TARGET_ATTRIBUTES = [
  'url.path',
  'url.full',
  'http.target',
  'http.url',
] as const;

/** Burst detection options with defaults applied and the window attached. */
interface BurstConfig {
  statuses: Set<number>;
  threshold: number;
  windowMs: number;
  keyAttribute: string;
  window: SlidingWindow;
}

function resolveBurstConfig(
  option: BurstOptions | false | undefined,
): BurstConfig | undefined {
  if (option === false) return undefined;
  const opts = option ?? {};
  const windowMs = opts.windowMs ?? 60_000;
  return {
    statuses: new Set(opts.statuses ?? [401, 403]),
    threshold: opts.threshold ?? 10,
    windowMs,
    keyAttribute: opts.keyAttribute ?? 'client.address',
    window: new SlidingWindow(windowMs, opts.maxKeys ?? 10_000),
  };
}

/** LLM consumption options with defaults applied and windows attached. */
interface LlmConfig {
  maxTokensPerCall?: number;
  budget?: {
    budget: number;
    windowMs: number;
    keyAttribute: string;
    window: SlidingWindow;
  };
}

function resolveLlmConfig(
  option: LlmSignalOptions | false | undefined,
): LlmConfig | undefined {
  if (option === false) return undefined;
  const opts = option ?? {};
  const tokenBudget = opts.tokenBudget;
  const windowMs = tokenBudget?.windowMs ?? 300_000;
  return {
    maxTokensPerCall:
      opts.maxTokensPerCall === false
        ? undefined
        : (opts.maxTokensPerCall ?? 100_000),
    budget: tokenBudget && {
      budget: tokenBudget.budget,
      windowMs,
      keyAttribute: tokenBudget.keyAttribute ?? 'enduser.id',
      window: new SlidingWindow(windowMs, tokenBudget.maxKeys ?? 10_000),
    },
  };
}

/** Where a detector sends what it found. */
export interface SignalReport {
  /** Whether `autotel.security.*` metrics are on. */
  metrics: boolean;
  /** Pass `anomaly` to count the signal under those attributes too. */
  signal(
    signal: SecuritySignal,
    anomaly?: Record<string, string | number>,
  ): void;
}

export function createSecuritySignalProcessor(
  options: SecuritySignalProcessorOptions = {},
): SecuritySignalProcessor {
  const detect = options.detectSuspiciousRequests !== false;
  const forceKeep = options.forceKeepSuspicious !== false;
  const metricsEnabled = options.metrics !== false;
  const deniedStatuses = new Set(
    options.deniedStatuses ?? SECURITY_DENIED_STATUSES,
  );
  const now = options.now ?? Date.now;

  const patterns = {
    ...SUSPICIOUS_REQUEST_PATTERNS,
    ...options.extraPatterns,
  };

  const burst = resolveBurstConfig(options.burst);
  const llm = resolveLlmConfig(options.llm);
  const counters = {
    suspicious: lazyCounter(
      SECURITY_METRICS.httpSuspicious,
      'Requests matching suspicious-path patterns',
    ),
    denied: lazyCounter(
      SECURITY_METRICS.httpDenied,
      'HTTP responses with denied status codes (401/403/429)',
    ),
    anomaly: lazyCounter(
      SECURITY_METRICS.anomaly,
      'Security anomaly signals (e.g. auth-failure bursts)',
    ),
  };

  function count(
    which: keyof typeof counters,
    attributes: Record<string, string | number>,
  ): void {
    if (!metricsEnabled) return;
    counters[which].add(1, attributes);
  }

  function emit(signal: SecuritySignal): void {
    try {
      options.onSignal?.(signal);
    } catch {
      // Callbacks must never break the span pipeline.
    }
  }

  function checkDeniedResponse(span: ReadableSpanLike): void {
    const status = readAttribute(span.attributes, HTTP_STATUS_ATTRIBUTES);
    if (typeof status !== 'number' || !deniedStatuses.has(status)) return;

    count('denied', { status });

    if (!burst || !burst.statuses.has(status)) return;

    const key = readAttribute(span.attributes, [
      burst.keyAttribute,
      'client.address',
      'http.client_ip',
    ]);
    if (typeof key !== 'string' || key.length === 0) return;

    const { before, after } = burst.window.record(key, now());
    // Signal once per window on the exact crossing, not on every
    // subsequent hit — keeps anomaly volume bounded under attack.
    if (before < burst.threshold && after >= burst.threshold) {
      count('anomaly', { signal: 'auth_failure_burst', status });
      emit({
        signal: 'auth_failure_burst',
        key,
        count: after,
        windowMs: burst.windowMs,
        status,
      });
    }
  }

  function checkLlmConsumption(span: ReadableSpanLike): void {
    if (!llm) return;

    const total = readAttribute(span.attributes, ['gen_ai.usage.total_tokens']);
    let tokens: number | undefined;
    if (typeof total === 'number') {
      tokens = total;
    } else {
      const input = readAttribute(span.attributes, [
        'gen_ai.usage.input_tokens',
      ]);
      const output = readAttribute(span.attributes, [
        'gen_ai.usage.output_tokens',
      ]);
      if (typeof input === 'number' || typeof output === 'number') {
        tokens =
          (typeof input === 'number' ? input : 0) +
          (typeof output === 'number' ? output : 0);
      }
    }
    if (tokens === undefined || tokens <= 0) return;

    if (llm.maxTokensPerCall !== undefined && tokens > llm.maxTokensPerCall) {
      const model = readAttribute(span.attributes, [
        'gen_ai.response.model',
        'gen_ai.request.model',
      ]);
      count('anomaly', { signal: 'llm_excessive_tokens' });
      emit({
        signal: 'llm_excessive_tokens',
        tokens,
        maxTokens: llm.maxTokensPerCall,
        ...(typeof model === 'string' && { model }),
      });
    }

    const budget = llm.budget;
    if (!budget) return;

    const key = readAttribute(span.attributes, [
      budget.keyAttribute,
      'client.address',
    ]);
    if (typeof key !== 'string' || key.length === 0) return;

    const { before, after } = budget.window.record(key, now(), tokens);
    if (before < budget.budget && after >= budget.budget) {
      count('anomaly', { signal: 'llm_token_budget_exceeded' });
      emit({
        signal: 'llm_token_budget_exceeded',
        key,
        tokens: after,
        budget: budget.budget,
        windowMs: budget.windowMs,
      });
    }
  }

  const report: SignalReport = {
    metrics: metricsEnabled,
    signal(signal, anomaly) {
      if (anomaly) count('anomaly', anomaly);
      emit(signal);
    },
  };
  const decoys = createDecoyRouteDetector(options.decoyPaths ?? [], report);
  // Read once a span has all its attributes: instrumentations set most of them
  // after the span starts.
  const finishedDetectors = [
    options.detectSuspiciousActionChains === false
      ? undefined
      : createActionChainDetector(
          { windowMs: options.actionChainWindowMs ?? 300_000, now },
          report,
        ),
    options.outbound
      ? createOutboundDetector(
          options.outbound === true ? {} : options.outbound,
          now,
          report,
        )
      : undefined,
    options.automation
      ? createAutomationDetector(
          options.automation === true ? {} : options.automation,
          now,
          report,
        )
      : undefined,
  ].filter((detector) => detector !== undefined);

  function inspectFinished(
    span: ReadableSpanLike,
    writable?: MutableSpanLike,
  ): void {
    for (const inspect of finishedDetectors) inspect(span, writable);
  }

  function isProbe(
    span: ReadableSpanLike,
    writable?: MutableSpanLike,
  ): boolean {
    if (!detect) return false;
    const target = readString(span.attributes, TARGET_ATTRIBUTES);
    if (target === undefined) return false;
    // First match wins: one signal per span.
    const match = Object.entries(patterns).find(([, pattern]) =>
      pattern.test(target),
    );
    if (!match) return false;

    const [name] = match;
    writable?.setAttribute(SECURITY_ATTR.suspiciousRequest, true);
    writable?.setAttribute(SECURITY_ATTR.signal, name);
    if (forceKeep && writable) keepSpan(writable);
    count('suspicious', { pattern: name });
    emit({ signal: 'suspicious_request', pattern: name, target });
    return true;
  }

  // The path is read as a span starts, and again as it ends for an
  // instrumentation that sets it later. Each check reports a span once.
  const targetChecks = [decoys, isProbe].map((check) => ({
    check,
    reported: new WeakSet<ReadableSpanLike>(),
  }));

  function inspectTarget(
    span: ReadableSpanLike,
    writable?: MutableSpanLike,
  ): void {
    for (const { check, reported } of targetChecks) {
      if (!reported.has(span) && check(span, writable)) reported.add(span);
    }
  }

  // An SDK or a wrapping processor without `onEnding` leaves only `onEnd`,
  // where the signal still fires but the span can no longer be marked.
  let hasOnEnding = false;

  return {
    onStart(span) {
      inspectTarget(span, span);
    },

    onEnding(span) {
      hasOnEnding = true;
      inspectTarget(span, span);
      inspectFinished(span, span);
    },

    onEnd(span) {
      if (!hasOnEnding) {
        inspectTarget(span);
        inspectFinished(span);
      }
      checkDeniedResponse(span);
      checkLlmConsumption(span);
    },

    shutdown() {
      return Promise.resolve();
    },

    forceFlush() {
      return Promise.resolve();
    },
  };
}
