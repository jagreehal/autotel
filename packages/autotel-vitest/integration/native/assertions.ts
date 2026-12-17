import { expect, type TestContext } from 'vitest';
import { getTraceContext, trace } from 'autotel';

const traceIds = new Set<string>();
let previous: TestContext['task'] | undefined;

/** Run in each of two tests: the second sees what the first recorded. */
export async function expectOwnTrace(task: TestContext['task']) {
  await trace.run('work', async () => {});
  traceIds.add(getTraceContext()?.traceId ?? 'none');
  if (previous) {
    expect(traceIds.size).toBe(2);
    const spans = previous.meta.otelSpans ?? [];
    expect(spans.map((span) => span.name)).toContain('work');
    const own = spans.find((span) => span.name === `test:${previous?.name}`);
    expect(own?.links).toHaveLength(1);
    expect(traceIds).not.toContain(own?.links?.[0]?.traceId);
  }
  previous = task;
}
