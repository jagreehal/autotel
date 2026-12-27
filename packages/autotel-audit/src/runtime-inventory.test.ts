import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { flush, init, shutdown } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SECURITY_INVENTORY_ATTR } from 'autotel/security-schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startRuntimeInventory } from './runtime-inventory.js';

const run = promisify(execFile);

/** Reads one report back from the spans that carried it. */
function reports(exporter: InMemorySpanExporter) {
  return exporter
    .getFinishedSpans()
    .filter((span) => span.name === 'autotel.security.inventory')
    .map((span) => span.attributes);
}

describe('reporting', () => {
  let exporter: InMemorySpanExporter;
  beforeEach(() => {
    exporter = new InMemorySpanExporter();
  });
  afterEach(async () => {
    vi.useRealTimers();
    await shutdown();
  });

  it('survives redaction and sampling, in chunks a backend will not cut', async () => {
    init({
      service: 'api',
      spanExporters: [exporter],
      attributeRedactor: 'strict',
      sampling: 'errors-only',
    });
    const bundledPackages = [
      { name: 'jsonwebtoken', version: '9.0.2' },
      { name: 'password-hash', version: '1.2.2' },
      { name: '@scope/api-key', version: '1.0.0-beta.com' },
      ...Array.from({ length: 300 }, (_, i) => ({
        name: `some-package-${String(i).padStart(3, '0')}`,
        version: '4.17.21',
      })),
    ];
    const inventory = startRuntimeInventory({ bundledPackages });
    inventory.report();
    inventory.stop();
    await flush();

    const spans = reports(exporter);
    expect(spans.length).toBeGreaterThan(1);
    const texts = spans.map((s) => String(s[SECURITY_INVENTORY_ATTR.packages]));
    expect(Math.max(...texts.map((text) => text.length))).toBeLessThan(2048);
    const entries = texts.join(',').split(',');
    for (const { name, version } of bundledPackages) {
      expect(entries).toContain(`${name} ${version}`);
    }
    expect(spans[0]?.[SECURITY_INVENTORY_ATTR.chunks]).toBe(spans.length);
  });

  it('reports once loading settles, then on the interval', async () => {
    init({ service: 'api', spanExporters: [exporter] });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const inventory = startRuntimeInventory({ checkMs: 10, intervalMs: 1000 });
    const reportsSoFar = async () => {
      await flush();
      return new Set(
        reports(exporter).map((s) => s[SECURITY_INVENTORY_ATTR.reportId]),
      ).size;
    };
    vi.advanceTimersByTime(100);
    expect(await reportsSoFar()).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(await reportsSoFar()).toBe(3);
    inventory.stop();
    vi.advanceTimersByTime(5000);
    expect(await reportsSoFar()).toBe(3);
  });
});

describe('what a process loaded', () => {
  let app: string;
  beforeEach(async () => {
    app = await mkdtemp(path.join(tmpdir(), 'inventory-'));
    const add = async (
      folder: string,
      name: string,
      version: string,
      type: string,
    ) => {
      const dir = path.join(app, 'node_modules', folder);
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({ name, version, type, main: 'index.js' }),
      );
      await writeFile(
        path.join(dir, 'index.js'),
        type === 'module' ? 'export default 1;' : 'module.exports = 1;',
      );
    };
    await add('esm-one', 'esm-one', '1.0.0', 'module');
    await add('@scope/cjs-one', '@scope/cjs-one', '2.0.0', 'commonjs');
    await add('alias', 'real-name', '3.0.0', 'commonjs');
    await add('installed-only', 'installed-only', '4.0.0', 'commonjs');
    await add('esm-one/node_modules/nested', 'nested', '5.0.0', 'module');
    await writeFile(
      path.join(app, 'node_modules/esm-one/index.js'),
      "import 'nested'; export default 1;",
    );
  });
  afterEach(async () => {
    await rm(app, { recursive: true, force: true });
  });

  it('lists imports and requires by real name, and nothing merely installed', async () => {
    const source = path.resolve(import.meta.dirname, 'loaded-packages.ts');
    await writeFile(
      path.join(app, 'main.mjs'),
      `import { createRequire } from 'node:module';
       import { watchLoadedPackages } from ${JSON.stringify(source)};
       const watch = watchLoadedPackages();
       await import('esm-one');
       const require = createRequire(import.meta.url);
       require('@scope/cjs-one');
       require('alias');
       await import('missing-package').catch(() => {});
       console.log(JSON.stringify([watch.coverage, watch.packages()]));`,
    );
    const { stdout } = await run(
      process.execPath,
      ['--no-warnings', 'main.mjs'],
      { cwd: app },
    );
    const [coverage, packages] = JSON.parse(stdout);
    expect(coverage).toBe('modules');
    expect(packages).toEqual([
      { name: 'esm-one', version: '1.0.0' },
      { name: 'nested', version: '5.0.0' },
      { name: '@scope/cjs-one', version: '2.0.0' },
      { name: 'real-name', version: '3.0.0' },
    ]);
  });

  it('does not list a package whose path was resolved without loading it', async () => {
    const source = path.resolve(import.meta.dirname, 'loaded-packages.ts');
    await writeFile(
      path.join(app, 'resolve-only.mjs'),
      `import { createRequire } from 'node:module';
       import { watchLoadedPackages } from ${JSON.stringify(source)};
       const watch = watchLoadedPackages();
       const require = createRequire(import.meta.url);
       require.resolve('installed-only');
       import.meta.resolve('installed-only');
       require('installed-only/package.json');
       console.log(JSON.stringify(watch.packages()));
       watch.stop();`,
    );
    const { stdout } = await run(
      process.execPath,
      ['--no-warnings', 'resolve-only.mjs'],
      { cwd: app },
    );
    expect(JSON.parse(stdout)).toEqual([]);
  });
});
