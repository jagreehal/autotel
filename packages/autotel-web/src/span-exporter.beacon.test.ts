// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  configureExporter,
  flushSpans,
  newestRuns,
  pendingSpanCount,
  recordSpan,
  resetForTesting,
  setRawFetch,
} from './span-exporter';
import { resetSessionForTesting } from './session';

const beacon = vi.fn((_url: string, _body: Blob) => true);

/** A span of about 6 KB, named so a request body shows which one it carries. */
function bigSpan(index: number): void {
  recordSpan(
    'a'.repeat(32),
    'b'.repeat(16),
    `s${index}-${'x'.repeat(6000)}`,
    1,
    2,
  );
}

async function sentNames(call: number): Promise<string[]> {
  const body = await beacon.mock.calls[call]![1].text();
  return [...body.matchAll(/"name":"(s\d+)-/g)].map((match) => match[1]!);
}

beforeEach(() => {
  resetForTesting();
  resetSessionForTesting();
  beacon.mockReset().mockReturnValue(true);
  // Never resolves: the spans stay queued until the beacon flush below.
  setRawFetch(() => new Promise(() => {}));
  Object.defineProperty(navigator, 'sendBeacon', {
    value: beacon,
    configurable: true,
  });
  Object.defineProperty(navigator, 'onLine', {
    value: false,
    configurable: true,
  });
  configureExporter('web', 'https://collector.example.com', false);
  for (let index = 0; index < 6; index++) bigSpan(index);
});

afterEach(() => {
  resetForTesting();
  Object.defineProperty(navigator, 'onLine', {
    value: true,
    configurable: true,
  });
});

it('beacons the newest spans first, in requests small enough to share the quota', async () => {
  flushSpans({ beacon: true });

  // One request for the whole queue would be refused outright past 64 KiB.
  expect(beacon).toHaveBeenCalledTimes(3);
  expect(await sentNames(0)).toEqual(['s4', 's5']);
  expect(await sentNames(2)).toEqual(['s0', 's1']);
  expect(pendingSpanCount()).toBe(0);
});

it('keeps the older spans the browser refused', async () => {
  beacon.mockReturnValueOnce(true).mockReturnValue(false);

  flushSpans({ beacon: true });

  expect(await sentNames(0)).toEqual(['s4', 's5']);
  expect(pendingSpanCount()).toBe(4);
});

it('stops at the byte budget it was given', () => {
  flushSpans({ beacon: true, beaconBudget: 14_000 });

  expect(beacon).toHaveBeenCalledTimes(1);
  expect(pendingSpanCount()).toBe(4);
});

it('splits newest first, a record bigger than the limit on its own', () => {
  expect(newestRuns(['aaaa', 'bb', 'cc', 'dddddddddd'], 10)).toEqual([
    [3, 4],
    [1, 3],
    [0, 1],
  ]);
});
