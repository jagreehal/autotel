import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { DevtoolsServer } from '../server';

const AT = Date.now();
const TRACE = 'a'.repeat(32);
let devtools: DevtoolsServer | undefined;
afterEach(() => devtools?.close());

interface TestSpan {
  id: string;
  parent?: string;
  failed?: boolean;
  steps?: string;
}

/** The steps reported for the one issue these spans make. */
function stepsFor(spans: TestSpan[]) {
  devtools = new DevtoolsServer({
    server: createServer(),
    retentionIntervalMs: 0,
  });
  devtools.ingestOtlp('traces', {
    resourceSpans: [
      {
        scopeSpans: [
          {
            spans: spans.map(({ id, parent, failed, steps }) => ({
              traceId: TRACE,
              spanId: id.repeat(16),
              parentSpanId: parent?.repeat(16),
              name: id,
              startTimeUnixNano: String(BigInt(AT) * 1_000_000n),
              endTimeUnixNano: String(BigInt(AT + 5) * 1_000_000n),
              status: { code: failed ? 2 : 0 },
              attributes: steps
                ? [
                    {
                      key: 'exception.breadcrumbs',
                      value: {
                        stringValue: JSON.stringify([
                          { timestamp: AT, message: steps },
                        ]),
                      },
                    },
                  ]
                : [],
            })),
          },
        ],
      },
    ],
  });
  const [issue] = devtools.issueStore.list({ start: AT - 1, end: AT + 10 });
  const [occurrence] = devtools.issueStore.occurrences(issue!.fingerprint);
  return devtools.issueEngine
    .payload(issue!, 'manual', occurrence!)
    .breadcrumbs?.map((crumb) => crumb.message);
}

describe('steps before an error', () => {
  it("are the failing span's own when it has some", () => {
    expect(
      stepsFor([
        { id: '1', failed: true, steps: 'page load' },
        { id: '2', parent: '1', failed: true, steps: 'click Pay' },
      ]),
    ).toEqual(['click Pay']);
  });

  it('come from the nearest ancestor when the failing span has none', () => {
    expect(
      stepsFor([
        { id: '1', steps: 'page load' },
        { id: '2', parent: '1', steps: 'click Pay' },
        { id: '3', parent: '2' },
        { id: '4', parent: '3', failed: true },
      ]),
    ).toEqual(['click Pay']);
  });

  it('are left out rather than borrowed from a sibling', () => {
    expect(
      stepsFor([
        { id: '1' },
        { id: '2', parent: '1', steps: 'something else' },
        { id: '3', parent: '1', failed: true },
      ]),
    ).toBeUndefined();
  });

  it('end the search when parents form a loop', () => {
    expect(
      stepsFor([
        { id: '1', parent: '2', failed: true },
        { id: '2', parent: '1' },
      ]),
    ).toBeUndefined();
  });
});
