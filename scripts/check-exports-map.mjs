// Every subpath a package advertises resolves to a file the build wrote, and
// every `require` condition resolves to `.d.cts` types.
//
// Run after a build. A package with no dist/ is skipped.
//
// Usage: node scripts/check-exports-map.mjs [rootDir]
//        node scripts/check-exports-map.mjs --self-test
/* oxlint-disable anti-slop/no-runtime-typeof -- package.json conditions are strings or nested objects; these checks decode them. */
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

/** Every file path an exports/bin/main entry points at, flattened. */
function targets(value) {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object')
    return Object.values(value).flatMap(targets);
  return [];
}

/**
 * @returns {{ pkg: string, entry: string, target: string }[]} one row per
 * declared path that does not exist on disk.
 */
export function findMissingExportTargets(rootDir) {
  const packagesDir = join(rootDir, 'packages');
  if (!existsSync(packagesDir)) return [];
  const missing = [];

  for (const name of readdirSync(packagesDir)) {
    const pkgDir = join(packagesDir, name);
    const manifest = join(pkgDir, 'package.json');
    if (!existsSync(manifest)) continue;

    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    if (!existsSync(join(pkgDir, 'dist'))) continue;

    const declared = [
      ...Object.entries(pkg.exports ?? {}).map(([entry, value]) => [
        entry,
        value,
      ]),
      ...(pkg.bin ? [['bin', pkg.bin]] : []),
      ...(pkg.main ? [['main', pkg.main]] : []),
      ...(pkg.module ? [['module', pkg.module]] : []),
      ...(pkg.types ? [['types', pkg.types]] : []),
    ];

    for (const [entry, value] of declared) {
      for (const target of targets(value)) {
        if (!target.startsWith('./')) continue;
        // A subpath pattern (`./schemas/*.json`) names a set, not a file. The
        // directory it reads from is the part that can be missing.
        const probe = target.includes('*')
          ? target.slice(0, target.indexOf('*'))
          : target;
        if (!existsSync(join(pkgDir, probe))) {
          missing.push({ pkg: pkg.name ?? name, entry, target });
        }
      }
    }
  }

  return missing;
}

/** Whether any `require` condition, at any depth, resolves to ESM types. */
function sharesRequireTypes(value) {
  if (!value || typeof value !== 'object') return false;
  if (value.require && (value.types ?? value.require.types)?.endsWith('.d.ts'))
    return true;
  return Object.values(value).some(sharesRequireTypes);
}

/**
 * `exports` and `imports` entries whose `require` points at ESM `.d.ts` types.
 * TypeScript reads `.d.ts` as ESM in a `type: module` package, so CommonJS
 * consumers need `.d.cts`.
 *
 * @returns {{ pkg: string, entry: string }[]}
 */
export function findSharedRequireTypes(rootDir) {
  const packagesDir = join(rootDir, 'packages');
  if (!existsSync(packagesDir)) return [];
  return readdirSync(packagesDir).flatMap((name) => {
    const manifest = join(packagesDir, name, 'package.json');
    if (!existsSync(manifest)) return [];
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    if (pkg.type !== 'module') return [];
    return Object.entries({ ...pkg.exports, ...pkg.imports })
      .filter(([, value]) => sharesRequireTypes(value))
      .map(([entry]) => ({ pkg: pkg.name ?? name, entry }));
  });
}

function selfTest() {
  const root = mkdtempSync(join(tmpdir(), 'exports-check-'));
  const good = join(root, 'packages', 'good');
  const bad = join(root, 'packages', 'bad');
  mkdirSync(join(good, 'dist'), { recursive: true });
  mkdirSync(join(bad, 'dist'), { recursive: true });
  writeFileSync(join(good, 'dist', 'index.js'), '');
  writeFileSync(join(bad, 'dist', 'index.js'), '');
  writeFileSync(
    join(good, 'package.json'),
    JSON.stringify({
      name: 'good',
      exports: { '.': { import: './dist/index.js' } },
    }),
  );
  writeFileSync(
    join(bad, 'package.json'),
    JSON.stringify({
      name: 'bad',
      exports: {
        '.': { import: './dist/index.js' },
        './testing': { import: './dist/testing/index.js' },
      },
    }),
  );

  const found = findMissingExportTargets(root);
  const expected = [
    { pkg: 'bad', entry: './testing', target: './dist/testing/index.js' },
  ];
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    console.error(
      'self-test failed\n  expected:',
      expected,
      '\n  found:   ',
      found,
    );
    process.exit(1);
  }

  const split = {
    import: { types: './dist/index.d.ts', default: './dist/index.js' },
    require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
  };
  const shared = {
    types: './dist/index.d.ts',
    import: './dist/index.js',
    require: './dist/index.cjs',
  };
  writeFileSync(
    join(good, 'package.json'),
    JSON.stringify({
      name: 'good',
      type: 'module',
      exports: { '.': split, './package.json': './package.json' },
    }),
  );
  writeFileSync(
    join(bad, 'package.json'),
    JSON.stringify({
      name: 'bad',
      type: 'module',
      exports: { '.': shared },
      imports: { '#runtime': { worker: shared, ...split } },
    }),
  );
  const sharedTypes = JSON.stringify(findSharedRequireTypes(root));
  const expectedShared = [
    { pkg: 'bad', entry: '.' },
    { pkg: 'bad', entry: '#runtime' },
  ];
  if (sharedTypes !== JSON.stringify(expectedShared)) {
    console.error('self-test failed: shared require types', sharedTypes);
    process.exit(1);
  }
  console.log(
    'self-test passed: broken subpath and shared require types found, the sound ones ignored.',
  );
}

const invokedDirectly =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    const root =
      process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..');
    const missing = findMissingExportTargets(root);
    if (missing.length > 0) {
      console.error('Declared entry points that do not exist:\n');
      for (const { pkg, entry, target } of missing) {
        console.error(`  ${pkg} "${entry}" -> ${target}`);
      }
      console.error(
        '\nEach one throws ERR_MODULE_NOT_FOUND on import. Add the entry to the' +
          " package's tsdown config, or drop it from the exports map.",
      );
      process.exit(1);
    }
    const shared = findSharedRequireTypes(root);
    if (shared.length > 0) {
      console.error('Entry points whose `require` uses ESM types:\n');
      for (const { pkg, entry } of shared) console.error(`  ${pkg} "${entry}"`);
      console.error(
        '\nCommonJS TypeScript projects fail on these with TS1479. Give `import`' +
          ' and `require` their own `types`, `.d.ts` and `.d.cts`.',
      );
      process.exit(1);
    }
    console.log('Every declared entry point resolves to a built file.');
  }
}
