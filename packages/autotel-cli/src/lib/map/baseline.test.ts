import { expect, it } from 'vitest';
import { compareToBaseline, hasRegressed, staleEntries } from './baseline';
import { routeId } from './scan';
import type { MapFile, RouteEntry } from './types';

function route(file: string, traced: boolean): RouteEntry {
  const entry: RouteEntry = {
    id: '',
    framework: 'hono',
    kind: 'api',
    method: 'GET',
    path: '/users',
    file,
    handler: { line: 1, column: 1 },
    checks: { trace: { status: traced ? 'pass' : 'fail' } },
    suggestions: {},
    sensitivity: { level: 'none', reasons: [] },
    score: traced ? 100 : 0,
  };
  return { ...entry, id: routeId(entry) };
}

function map(routes: RouteEntry[]): MapFile {
  return {
    version: 1,
    generatedAt: '',
    framework: 'hono',
    projectName: 'test',
    score: 100,
    routes,
  };
}

it('still detects a trace regression when another same-path router is removed', () => {
  const before = map([route('src/a.ts', true), route('src/b.ts', true)]);
  const after = map([route('src/a.ts', false)]);
  const comparison = compareToBaseline(before, after, {
    kind: 'file',
    label: 'baseline',
  });
  expect(comparison.regressions).toEqual([
    expect.objectContaining({ file: 'src/a.ts', check: 'trace', to: 'fail' }),
  ]);
  expect(hasRegressed(comparison)).toBe(true);
});

function worker(file: string, traced: boolean): RouteEntry {
  const entry: RouteEntry = {
    ...route(file, traced),
    framework: 'cloudflare',
    method: null,
    path: '/*',
  };
  return { ...entry, id: routeId(entry) };
}

it('does not mark an unchanged Cloudflare wildcard handler stale after a file move', () => {
  const before = map([worker('src/index.ts', true)]);
  const after = map([worker('src/worker.ts', true)]);
  expect(staleEntries(before, after)).toEqual([]);
});

it('detects lost tracing when the Cloudflare wildcard handler moves files', () => {
  const before = map([worker('src/index.ts', true)]);
  const after = map([worker('src/worker.ts', false)]);
  const comparison = compareToBaseline(before, after, {
    kind: 'file',
    label: 'baseline',
  });
  expect(hasRegressed(comparison)).toBe(true);
});
