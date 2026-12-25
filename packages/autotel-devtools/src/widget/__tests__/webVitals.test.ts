import { describe, expect, it } from 'vitest';
import { makeVital } from '../components/__fixtures__/webVitals';
import {
  formatVital,
  groupWebVitals,
  median,
  rateVital,
} from '../utils/webVitals';

describe('groupWebVitals', () => {
  it('keeps the newest report of one measurement', () => {
    const [page] = groupWebVitals([
      makeVital('cls', 0.02, { id: 'v1', at: 1 }),
      makeVital('cls', 0.3, { id: 'v1', at: 2 }),
    ]);
    expect(page!.samples.cls!.map((s) => s.value)).toEqual([0.3]);
  });

  it('groups by route pattern, then by URL', () => {
    const pages = groupWebVitals([
      makeVital('lcp', 1000),
      makeVital('lcp', 2000, {
        attributes: {
          'app.screen.name': undefined,
          'browser.web_vital.navigation_url': 'http://localhost/cart',
        },
      }),
    ]);
    expect(pages.map((p) => p.page)).toEqual([
      '/checkout',
      'http://localhost/cart',
    ]);
  });

  it('skips records that are not a known vital with a value', () => {
    expect(
      groupWebVitals([
        makeVital('fid', 10),
        makeVital('lcp', Number.NaN),
        { id: 'x', body: 'hello', timestamp: 1 },
      ]),
    ).toEqual([]);
  });

  it('keeps what the browser blamed', () => {
    const [page] = groupWebVitals([
      makeVital('lcp', 3000, {
        attributes: {
          'browser.web_vital.target': 'img.hero',
          'browser.web_vital.resource_load_delay': 1200.12345,
        },
      }),
    ]);
    expect(page!.samples.lcp![0]!.details).toEqual([
      ['target', 'img.hero'],
      ['resource load delay', '1200.123'],
    ]);
  });
});

describe('rating and formatting', () => {
  it('rates on the published bounds, inclusive', () => {
    expect(rateVital('lcp', 2500)).toBe('good');
    expect(rateVital('lcp', 4000)).toBe('needs improvement');
    expect(rateVital('cls', 0.26)).toBe('poor');
  });

  it('takes the median of an even and an odd number of visits', () => {
    const samples = (values: number[]) =>
      groupWebVitals(values.map((v) => makeVital('lcp', v)))[0]!.samples.lcp!;
    expect(median(samples([10, 1000, 20]))).toBe(20);
    expect(median(samples([10, 20]))).toBe(15);
  });

  it('shows CLS as a score and the rest in milliseconds', () => {
    expect(formatVital('cls', 0.1234)).toBe('0.123');
    expect(formatVital('inp', 90.6)).toBe('91 ms');
  });
});
