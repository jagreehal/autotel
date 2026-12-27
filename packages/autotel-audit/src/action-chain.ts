import {
  markDetected,
  readAttribute,
  readString,
  startedAtMs,
} from './span-shape.js';
import type { MutableSpanLike, ReadableSpanLike } from './span-shape.js';
import type { SignalReport } from './security-signals.js';

export interface LlmActionChainSuspiciousSignal {
  signal: 'llm_action_chain_suspicious';
  /** Trace where the suspicious chain was observed. */
  traceId: string;
  /** Tool that followed untrusted-content processing. */
  toolName?: string;
  /** Milliseconds from the untrusted call's end to the end of this one. */
  elapsedMs: number;
  untrustedTool?: string;
}

const MCP_TOOL_UNTRUSTED = 'mcp.tool.untrusted_content';
const MCP_TOOL_DESTRUCTIVE = 'mcp.tool.destructive';
const TOOL_NAME = ['gen_ai.tool.name', 'mcp.tool.name'] as const;

interface UntrustedToolHit {
  toolName?: string;
  endedAt: number;
}

/**
 * A destructive MCP tool call that started after a tool returned untrusted
 * content, on the same trace.
 */
export function createActionChainDetector(
  options: { windowMs: number; now: () => number },
  report: SignalReport,
): (span: ReadableSpanLike, writable?: MutableSpanLike) => void {
  const untrustedByTrace = new Map<string, UntrustedToolHit>();

  return (span, writable) => {
    const { attributes } = span;
    const isUntrusted =
      readAttribute(attributes, [MCP_TOOL_UNTRUSTED]) === true;
    if (
      !isUntrusted &&
      readAttribute(attributes, [MCP_TOOL_DESTRUCTIVE]) !== true
    ) {
      return;
    }

    const { traceId } = span.spanContext();
    const now = options.now();
    // Insertion order is time order, so the first fresh hit ends the sweep.
    for (const [id, hit] of untrustedByTrace) {
      if (hit.endedAt >= now - options.windowMs) break;
      untrustedByTrace.delete(id);
    }

    const toolName = readString(attributes, TOOL_NAME);
    if (isUntrusted) {
      untrustedByTrace.delete(traceId);
      untrustedByTrace.set(traceId, {
        endedAt: now,
        ...(toolName !== undefined && { toolName }),
      });
      return;
    }

    const prior = untrustedByTrace.get(traceId);
    // One that was already running cannot have acted on what the other returned.
    if (!prior || (startedAtMs(span) ?? now) < prior.endedAt) return;
    untrustedByTrace.delete(traceId);

    const elapsedMs = now - prior.endedAt;
    const tools = {
      ...(toolName !== undefined && { toolName }),
      ...(prior.toolName !== undefined && { untrustedTool: prior.toolName }),
    };
    report.signal(
      { signal: 'llm_action_chain_suspicious', traceId, elapsedMs, ...tools },
      { signal: 'llm_action_chain_suspicious' },
    );
    if (!writable) return;
    markDetected(
      writable,
      {
        name: 'llm.action_chain.suspicious',
        category: 'llm',
        severity: 'warning',
        reason: 'untrusted_then_destructive',
        targetType: 'trace',
        targetId: traceId,
        ...(toolName !== undefined && { destructiveTool: toolName }),
        ...(prior.toolName !== undefined && { untrustedTool: prior.toolName }),
        elapsedMs,
      },
      { metrics: false },
    );
  };
}
