import type { TelemetryBackend } from '../backends/telemetry';
import type { SpanRecord, SpanSearchQuery, TagValue } from '../types';
import { sampleSpans } from './window-sample';

/** One search, so a busy server stays inside Datadog's spans limit. */
const MAX_POLLS = 1000;

/** The call answered with a background task whose outcome is not known yet. */
export const isRunningTask = (span: SpanRecord): boolean =>
  span.tags['mcp.task.augmented'] === true;

const FINISHED = new Set<TagValue | undefined>([
  'completed',
  'failed',
  'cancelled',
]);

/** The last poll that reported on each task, or the first to see it finished. */
function pollsByTask(spans: readonly SpanRecord[]): Map<TagValue, SpanRecord> {
  const polls = new Map<TagValue, SpanRecord>();
  const reports = spans
    .filter(
      (span) =>
        span.tags['mcp.method.name'] === 'tasks/get' &&
        span.tags['mcp.task.status'] !== undefined,
    )
    .toSorted((a, b) => a.startTimeUnixMs - b.startTimeUnixMs);
  for (const span of reports) {
    const id = span.tags['mcp.task.id'];
    if (id === undefined) continue;
    if (!FINISHED.has(polls.get(id)?.tags['mcp.task.status']))
      polls.set(id, span);
  }
  return polls;
}

/** Tool-call spans across the window, with the `tasks/get` polls of any that ran as tasks. */
export async function sampleToolCalls(
  backend: Pick<TelemetryBackend, 'searchSpans'>,
  query: SpanSearchQuery,
): Promise<{ calls: SpanRecord[]; polls: SpanRecord[]; capped: boolean }> {
  const { items: calls, capped } = await sampleSpans(backend, {
    ...query,
    tags: { 'mcp.method.name': 'tools/call' },
  });
  if (!calls.some((span) => isRunningTask(span)))
    return { calls, polls: [], capped };
  const { items: polls, truncated } = await backend.searchSpans({
    ...query,
    tags: { 'mcp.method.name': 'tasks/get' },
    limit: MAX_POLLS,
  });
  return {
    calls,
    polls,
    capped: capped || (truncated ?? polls.length >= MAX_POLLS),
  };
}

/**
 * A tool call that ran as a task answers with the task, and `tasks/get` tells
 * how the work went. Give each such call its task's outcome, ending when the
 * agent learned it, so it reads like a call that answered directly.
 */
export function settleTasks(
  calls: readonly SpanRecord[],
  spans: readonly SpanRecord[],
): SpanRecord[] {
  const polls = pollsByTask(spans);
  return calls.map((call) => {
    if (!isRunningTask(call)) return call;
    const tags = { ...call.tags };
    // The size of the task handle, not of the tool's result.
    delete tags['mcp.tool.result.size'];
    const poll = polls.get(call.tags['mcp.task.id'] ?? '');
    const status = poll?.tags['mcp.task.status'];
    if (!poll || status === 'working') return { ...call, tags };

    delete tags['mcp.task.augmented'];
    if (status === 'input_required') {
      tags['mcp.input_required'] = true;
      return { ...call, tags };
    }
    const category =
      status === 'cancelled' ? status : poll.tags['mcp.failure.category'];
    if (category !== undefined) tags['mcp.failure.category'] = category;
    return {
      ...call,
      tags,
      hasError: poll.hasError || status !== 'completed',
      durationMs: Math.max(
        call.durationMs,
        poll.startTimeUnixMs + poll.durationMs - call.startTimeUnixMs,
      ),
    };
  });
}
