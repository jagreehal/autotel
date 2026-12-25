import { describe, expect, it } from 'vitest';
import { parseBreadcrumbs } from '../breadcrumbs';

describe('parseBreadcrumbs', () => {
  it('keeps well-formed steps and drops the rest', () => {
    const raw = JSON.stringify([
      { timestamp: 1, message: 'opened checkout', category: 'navigation' },
      { timestamp: 'soon', message: 'bad time' },
      { timestamp: 2 },
      null,
      { timestamp: 3, message: 'click pay', data: { level: 'log' } },
    ]);
    expect(parseBreadcrumbs(raw)).toEqual([
      { timestamp: 1, message: 'opened checkout', category: 'navigation' },
      { timestamp: 3, message: 'click pay' },
    ]);
  });

  it('reads anything else as no trail', () => {
    for (const raw of [undefined, 42, 'not json', '{"a":1}', 'null']) {
      expect(parseBreadcrumbs(raw)).toEqual([]);
    }
  });
});
