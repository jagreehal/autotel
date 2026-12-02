import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runMapScan } from './map';
import type { MapOptions } from '../types/index';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/* Routes declared in an object, the shape no built-in adapter reads. */
const ROUTES = `import { trace } from 'autotel';
export const routing = {
  traced: trace('list orders', async () => []),
  dark: async () => [],
};
`;

/* Plain ESM so the test needs no type stripping. */
const ADAPTER = `export default {
  version: 1,
  name: 'object-routes',
  extractRoutes({ parse, projectRoot, tsMorph, options }) {
    const source = parse(projectRoot + '/' + options.file);
    return ['traced', 'dark'].map((key) => {
      const node = source.getVariableDeclarationOrThrow('routing')
        .getInitializerIfKindOrThrow(tsMorph.SyntaxKind.ObjectLiteralExpression)
        .getPropertyOrThrow(key);
      return {
        kind: 'api',
        method: 'GET',
        path: '/' + key,
        file: 'src/routes.ts',
        handler: { line: node.getStartLineNumber(), column: 3 },
      };
    });
  },
  scopesFor(route, source) {
    const key = route.path.slice(1);
    return [source.getVariableDeclarationOrThrow('routing')
      .getInitializerOrThrow().getPropertyOrThrow(key)];
  },
};
`;

interface MapFixture {
  adapter?: string;
  options: { file: string };
}

const CONFIG: MapFixture = { options: { file: 'src/routes.ts' } };

function project(adapter: string, map: MapFixture = CONFIG): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'autotel-map-adapter-'));
  roots.push(root);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'fixture',
      dependencies: { autotel: '^1.0.0' },
      autotel: { map },
    }),
  );
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'routes.ts'), ROUTES);
  fs.writeFileSync(path.join(root, 'map-adapter.mjs'), adapter);
  return root;
}

const options = (cwd: string, adapter?: string): MapOptions => ({
  cwd,
  dryRun: false,
  noInstall: false,
  printInstallCmd: false,
  verbose: false,
  quiet: false,
  workspaceRoot: false,
  all: false,
  write: false,
  json: false,
  adapter,
});

describe('map --adapter', () => {
  it('scans the routes a project adapter finds, under its name', () => {
    // Arrange
    const root = project(ADAPTER);

    // Act
    const result = runMapScan(options(root, './map-adapter.mjs'));

    // Assert
    expect(result.framework).toBe('object-routes');
    const trace = Object.fromEntries(
      result.scan.map.routes.map((route) => [
        route.path,
        route.checks.trace?.status,
      ]),
    );
    expect(trace).toEqual({ '/traced': 'pass', '/dark': 'fail' });
    expect(
      result.scan.map.routes.every((r) => r.framework === 'object-routes'),
    ).toBe(true);
  });

  it('loads a published adapter named in package.json', () => {
    // Arrange
    const root = project('', {
      adapter: 'autotel-map-fixture',
      options: CONFIG.options,
    });
    const pkg = path.join(root, 'node_modules', 'autotel-map-fixture');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(
      path.join(pkg, 'package.json'),
      JSON.stringify({ name: 'autotel-map-fixture', main: 'index.mjs' }),
    );
    fs.writeFileSync(path.join(pkg, 'index.mjs'), ADAPTER);

    // Act
    const result = runMapScan(options(root));

    // Assert
    expect(result.scan.map.routes.map((route) => route.path)).toEqual([
      '/traced',
      '/dark',
    ]);
  });

  it('rejects an adapter written for another contract version', () => {
    // Arrange
    const root = project(ADAPTER.replace('version: 1', 'version: 2'));

    // Act / Assert
    expect(() => runMapScan(options(root, './map-adapter.mjs'))).toThrow(
      /contract version 2; this autotel-cli speaks version 1/,
    );
  });

  it('rejects a module without name and extractRoutes', () => {
    // Arrange
    const root = project('export default { name: "x" };');

    // Act / Assert
    expect(() => runMapScan(options(root, './map-adapter.mjs'))).toThrow(
      /must default-export \{ version: 1, name: string, extractRoutes\(context\) \}/,
    );
  });
});
