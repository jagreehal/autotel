import { HTTP_STATUS_ATTRIBUTES } from 'autotel/security-schema';
import type { SignalReport } from './security-signals.js';
import { SlidingWindow } from './sliding-window.js';
import {
  isClientSpan,
  markDetected,
  readNumber,
  readString,
  startedAtMs,
} from './span-shape.js';
import type { MutableSpanLike, ReadableSpanLike } from './span-shape.js';

export interface AutomatedClientSignal {
  signal: 'automated_client';
  /**
   * `rapid_fallback`: each failed request was followed at once by a different
   * one. `fast_tool_use`: an MCP tool was called sooner after the tool list was
   * read than a model can choose one.
   */
  pattern: 'rapid_fallback' | 'fast_tool_use';
  /** MCP session or client address. */
  key?: string;
}

export interface AutomationOptions {
  /** Longest pause between a failure and the next, different attempt. Default 2_000. */
  switchWithinMs?: number;
  /** Such switches inside `windowMs` that raise the signal. Default 5. */
  threshold?: number;
  /** Default 60_000. */
  windowMs?: number;
  /** Tool calls this soon after a tool list raise the signal. Default 500. */
  toolUseWithinMs?: number;
  /** Clients tracked; past it the oldest is forgotten. Default 10_000. */
  maxKeys?: number;
}

const SINCE_LIST = 'mcp.tool.since_list_ms';
const CLIENT_KEYS = [
  'mcp.session.id',
  'client.address',
  'http.client_ip',
] as const;
const TARGET_KEYS = [
  'gen_ai.tool.name',
  'url.path',
  'http.target',
  'http.route',
] as const;

/** What a client asked for last, when that failed. */
interface FailedAttempt {
  target: string;
  endedAt: number;
}

function hasFailed(span: ReadableSpanLike): boolean {
  const status = readNumber(span.attributes, HTTP_STATUS_ATTRIBUTES);
  if (status !== undefined) return status >= 400 && status < 500;
  return readString(span.attributes, ['error.type']) !== undefined;
}

export function createAutomationDetector(
  options: AutomationOptions,
  now: () => number,
  report: SignalReport,
): (span: ReadableSpanLike, writable?: MutableSpanLike) => void {
  const switchWithinMs = options.switchWithinMs ?? 2000;
  const threshold = options.threshold ?? 5;
  const toolUseWithinMs = options.toolUseWithinMs ?? 500;
  const maxKeys = options.maxKeys ?? 10_000;
  const switches = new SlidingWindow(options.windowMs ?? 60_000, maxKeys);
  const failures = new Map<string, FailedAttempt>();

  function raise(
    pattern: AutomatedClientSignal['pattern'],
    key: string | undefined,
    writable: MutableSpanLike | undefined,
  ): void {
    report.signal(
      {
        signal: 'automated_client',
        pattern,
        ...(key !== undefined && { key }),
      },
      { signal: 'automated_client', pattern },
    );
    if (!writable) return;
    markDetected(
      writable,
      {
        name: 'client.automation.suspected',
        category: 'network',
        severity: 'warning',
        reason: pattern,
      },
      { metrics: report.metrics },
    );
  }

  /** Whether this request came right after a different one failed. */
  function isSwitch(key: string, target: string, startedAt: number): boolean {
    const last = failures.get(key);
    // Started before the failure was known: requests sent side by side, as a
    // browser loads a page.
    if (!last || last.target === target || startedAt < last.endedAt) {
      return false;
    }
    return startedAt - last.endedAt <= switchWithinMs;
  }

  function remember(key: string, target: string, endedAt: number): void {
    failures.delete(key);
    if (failures.size >= maxKeys) {
      const [oldest] = failures.keys();
      if (oldest !== undefined) failures.delete(oldest);
    }
    failures.set(key, { target, endedAt });
  }

  return (span, writable) => {
    if (isClientSpan(span)) return;
    const { attributes } = span;
    const key = readString(attributes, CLIENT_KEYS);

    const sinceList = readNumber(attributes, [SINCE_LIST]);
    if (sinceList !== undefined && sinceList < toolUseWithinMs) {
      raise('fast_tool_use', key, writable);
    }

    const target = readString(attributes, TARGET_KEYS);
    if (key === undefined || target === undefined) return;
    const endedAt = now();
    if (isSwitch(key, target, startedAtMs(span) ?? endedAt)) {
      const { before, after } = switches.record(key, endedAt);
      if (before < threshold && after >= threshold) {
        raise('rapid_fallback', key, writable);
      }
    }
    if (hasFailed(span)) remember(key, target, endedAt);
    else failures.delete(key);
  };
}
