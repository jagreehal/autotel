/**
 * Page loads as Core Web Vitals, from the `browser.web_vital` events
 * `autotel-web` (or any OpenTelemetry browser SDK) sends as log records.
 */
import { stringAttr } from '../attrs';
import type { LogData, SpanAttributes } from '../types';

export type VitalName = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb';
export type VitalRating = 'good' | 'needs improvement' | 'poor';

/** Upper bounds for good and for needs-improvement: https://web.dev/articles/vitals */
export const VITALS = {
  lcp: { title: 'Largest Contentful Paint', good: 2500, poor: 4000 },
  inp: { title: 'Interaction to Next Paint', good: 200, poor: 500 },
  cls: { title: 'Cumulative Layout Shift', good: 0.1, poor: 0.25 },
  fcp: { title: 'First Contentful Paint', good: 1800, poor: 3000 },
  ttfb: { title: 'Time to First Byte', good: 800, poor: 1800 },
} satisfies Record<VitalName, { title: string; good: number; poor: number }>;
export const VITAL_NAMES =
  // SAFETY: `satisfies` above holds the keys to exactly the vital names.
  Object.keys(VITALS) as VitalName[];

const PREFIX = 'browser.web_vital.';
/** Shown on the sample's own line, so not repeated among its details. */
const SUMMARY_KEYS = new Set(['name', 'value', 'rating', 'delta', 'id']);

export interface VitalSample {
  id: string;
  value: number;
  timestamp: number;
  traceId?: string;
  spanId?: string;
  /** What the browser blamed: element, resource, script, phase timings. */
  details: Array<[string, string]>;
}

export interface VitalPage {
  page: string;
  /** Newest first. */
  samples: Partial<Record<VitalName, VitalSample[]>>;
}

export function rateVital(name: VitalName, value: number): VitalRating {
  const { good, poor } = VITALS[name];
  if (value <= good) return 'good';
  return value <= poor ? 'needs improvement' : 'poor';
}

export function formatVital(name: VitalName, value: number): string {
  return name === 'cls' ? value.toFixed(3) : `${Math.round(value)} ms`;
}

export function median(samples: readonly VitalSample[]): number {
  const sorted = samples.map((s) => s.value).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The route pattern when there is one, so `/orders/1` and `/orders/2` are one page. */
function pageOf(attributes: SpanAttributes): string {
  return (
    stringAttr(
      attributes,
      'app.screen.name',
      'browser.web_vital.navigation_url',
      'url.path',
    ) ?? 'Unknown page'
  );
}

function detailsOf(attributes: SpanAttributes): VitalSample['details'] {
  const details: VitalSample['details'] = [];
  for (const [key, value] of Object.entries(attributes)) {
    const short = key.slice(PREFIX.length);
    if (!key.startsWith(PREFIX) || SUMMARY_KEYS.has(short)) continue;
    // Timings arrive with a dozen decimals; three are plenty to read.
    details.push([
      short.replaceAll('_', ' '),
      String(Number.isFinite(value) ? +Number(value).toFixed(3) : value),
    ]);
  }
  return details;
}

export function groupWebVitals(logs: readonly LogData[]): VitalPage[] {
  const pages = new Map<string, VitalPage>();
  const seen = new Set<string>();
  const newestFirst = [...logs].sort((a, b) => b.timestamp - a.timestamp);
  for (const log of newestFirst) {
    const attributes = log.attributes ?? {};
    const name = VITAL_NAMES.find(
      (vital) =>
        vital ===
        String(attributes['browser.web_vital.name'] ?? '').toLowerCase(),
    );
    const value = Number(attributes['browser.web_vital.value'] ?? Number.NaN);
    if (!name || !Number.isFinite(value)) continue;
    // One measurement is reported again as it grows, under the same id. The
    // newest report is the measurement; the rest are how it got there.
    const id = String(attributes['browser.web_vital.id'] ?? log.id);
    if (seen.has(`${name}:${id}`)) continue;
    seen.add(`${name}:${id}`);

    const page = pageOf(attributes);
    let entry = pages.get(page);
    if (!entry) pages.set(page, (entry = { page, samples: {} }));
    (entry.samples[name] ??= []).push({
      id,
      value,
      timestamp: log.timestamp,
      traceId: log.traceId,
      spanId: log.spanId,
      details: detailsOf(attributes),
    });
  }
  return [...pages.values()];
}
