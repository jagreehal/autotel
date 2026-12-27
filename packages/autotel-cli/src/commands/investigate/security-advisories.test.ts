import { describe, expect, it, vi } from 'vitest';
import type { UnknownRecord } from '../../lib/values.js';
import {
  loadAdvisories,
  parseAffected,
  parseOsvRecord,
  type FetchJson,
} from './security-advisories';

const record = (events: UnknownRecord[], extra: UnknownRecord = {}) => ({
  id: 'GHSA-x',
  affected: [
    {
      package: { name: 'pkg', ecosystem: 'npm' },
      ranges: [{ type: 'SEMVER', events }],
      ...extra,
    },
  ],
});

function hits(value: UnknownRecord, versions: string[]): string[] {
  const affected = parseOsvRecord(value)?.affected[0];
  return versions.filter((version) => affected?.matches(version));
}

describe('OSV ranges', () => {
  it.each([
    [
      [{ introduced: '0' }, { fixed: '1.2.0' }],
      ['0.0.1', '1.1.9', '1.2.0-rc.1'],
    ],
    [[{ introduced: '1.0.0' }, { last_affected: '1.1.9' }], ['1.1.9']],
    [
      [
        { introduced: '0' },
        { fixed: '1.0.0' },
        { introduced: '1.2.0' },
        { fixed: '1.3.0' },
      ],
      ['0.0.1', '1.2.0'],
    ],
  ])('%j', (events, expected) => {
    const versions = ['0.0.1', '1.1.9', '1.2.0-rc.1', '1.2.0', '1.3.0'];
    expect(hits(record(events), versions)).toEqual(expected);
  });

  it('reads listed versions, and treats a malicious package as critical', () => {
    const value = {
      ...record([], { versions: ['6.6.6'] }),
      id: 'MAL-2026-1',
    };
    expect(hits(value, ['6.6.6', '6.6.5'])).toEqual(['6.6.6']);
    expect(parseOsvRecord(value)?.severity).toBe('critical');
  });

  it('matches nothing for a withdrawn record, another ecosystem or a masked version', () => {
    const events = [{ introduced: '0' }];
    expect(
      parseOsvRecord({ ...record(events), withdrawn: '2026-01-01' })?.affected,
    ).toEqual([]);
    expect(
      parseOsvRecord(
        record(events, { package: { name: 'pkg', ecosystem: 'PyPI' } }),
      )?.affected,
    ).toEqual([]);
    expect(hits(record(events), ['0.0.0-***'])).toEqual([]);
  });
});

it('reads --affected, scoped names included', () => {
  const [affected] = parseAffected('@scope/pkg@>=1.0.0 <1.4.0').affected;
  expect(affected?.name).toBe('@scope/pkg');
  expect(affected?.matches('1.3.9')).toBe(true);
  expect(affected?.matches('1.4.0')).toBe(false);
  for (const bad of ['lodash', '@scope/pkg', 'lodash@', 'lodash@nonsense']) {
    expect(() => parseAffected(bad)).toThrow('--affected expects');
  }
});

it('asks OSV for every page, then for each record once', async () => {
  const fetchJson = vi.fn<FetchJson>(async (path, body) => {
    if (path !== '/querybatch') return record([{ introduced: '0' }]);
    return JSON.stringify(body).includes('page_token')
      ? { results: [{ vulns: [{ id: 'GHSA-b' }] }] }
      : {
          results: [
            { vulns: [{ id: 'GHSA-a' }], next_page_token: 'more' },
            { vulns: [{ id: 'GHSA-a' }] },
          ],
        };
  });
  const found = await loadAdvisories(
    { osv: true },
    () => [
      { name: 'pkg', version: '1.0.0' },
      { name: 'other', version: '1.0.0' },
    ],
    fetchJson,
  );
  expect(found).toHaveLength(2);
  expect(fetchJson.mock.calls.map(([path]) => path)).toEqual([
    '/querybatch',
    '/querybatch',
    '/vulns/GHSA-a',
    '/vulns/GHSA-b',
  ]);
});
