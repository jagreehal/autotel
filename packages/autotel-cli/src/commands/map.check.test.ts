import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runMap } from './map';
import type { MapOptions } from '../types/index';

const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const TRACED = `import { Hono } from 'hono';
import { instrument } from 'autotel';
const app = new Hono();
app.get('/users/:id', instrument({ key: 'get user', fn: async (c) => c.json({}) }));
`;

const UNTRACED_ROUTE = `app.get('/orders', async (c) => c.json([]));\n`;

function project(source: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'autotel-map-check-'));
  roots.push(root);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'fixture',
      dependencies: { hono: '^4.0.0', autotel: '^1.0.0' },
    }),
  );
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), source);
  return root;
}

function run(cwd: string, flags: Partial<MapOptions> = {}): string {
  const out: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  runMap({
    cwd,
    dryRun: false,
    noInstall: false,
    printInstallCmd: false,
    verbose: false,
    quiet: false,
    workspaceRoot: false,
    all: false,
    write: true,
    json: false,
    ...flags,
  });
  vi.restoreAllMocks();
  return out.join('');
}

const mapFile = (root: string) => path.join(root, 'autotel.map.json');

describe('map --check', () => {
  it('passes when only the lines around a handler moved, and writes nothing', () => {
    // Arrange
    const root = project(TRACED);
    run(root);
    const committed = fs.readFileSync(mapFile(root), 'utf8');
    fs.writeFileSync(
      path.join(root, 'src', 'index.ts'),
      `// a comment above everything\n\n${TRACED}`,
    );

    // Act
    run(root, { check: true });

    // Assert
    expect(process.exitCode).toBeUndefined();
    expect(fs.readFileSync(mapFile(root), 'utf8')).toBe(committed);
  });

  it('fails and names the entry point when the findings changed', () => {
    // Arrange
    const root = project(TRACED);
    run(root);
    fs.appendFileSync(path.join(root, 'src', 'index.ts'), UNTRACED_ROUTE);

    // Act
    const output = run(root, { check: true });

    // Assert
    expect(process.exitCode).toBe(1);
    expect(output).toContain('GET /orders is not in the committed map');
  });
});

describe('map --require-trace-on-new', () => {
  it('fails a new untraced route against the baseline', () => {
    // Arrange
    const root = project(TRACED);
    run(root);
    fs.appendFileSync(path.join(root, 'src', 'index.ts'), UNTRACED_ROUTE);

    // Act
    const lenient = run(root, { baseline: true, write: false });
    const lenientExit = process.exitCode;
    process.exitCode = undefined;
    const strict = run(root, {
      baseline: true,
      write: false,
      requireTraceOnNew: true,
    });

    // Assert
    expect(lenientExit).toBeUndefined();
    expect(lenient).not.toContain('not traced');
    expect(process.exitCode).toBe(1);
    expect(strict).toContain('GET /orders');
    expect(strict).toContain('new and not traced');
  });
});
