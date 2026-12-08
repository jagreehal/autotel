// A peer dependency on another package in this repo needs a floor when the
// package imports from it. Tests link the workspace's current version, so they
// cannot tell which published versions a `"*"` range lets a package manager
// pick.
//
// A peer on a workspace package that the package's source imports declares a
// floor: the first published version with everything the package uses. The
// check reads imports only, so a method called on an imported object (such as
// `ctx.recordError`) still needs its version chosen by hand. A peer the source
// never imports is left alone.
//
// Usage: node scripts/check-peer-ranges.mjs [rootDir]
//        node scripts/check-peer-ranges.mjs --self-test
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

const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const TEST = /\.(?:test|spec|story)\.[cm]?[jt]sx?$|(?:^|\/)__tests__\//;

/** Non-test source files under `dir`, relative to it. */
function sourceFiles(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return sourceFiles(join(dir, entry.name), rel);
    return SOURCE.test(entry.name) && !TEST.test(rel) ? [rel] : [];
  });
}

const escape = (name) => name.replaceAll(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

/** Whether `source` imports `name` or one of its subpaths. */
function importsPackage(source, name) {
  return new RegExp(
    String.raw`(?:from|import|require\()\s*\(?\s*['"]${escape(name)}(?:/[^'"]*)?['"]`,
  ).test(source);
}

/**
 * @returns {{ pkg: string, peer: string }[]} one row per imported workspace
 * peer whose range is `"*"`.
 */
export function findUnflooredPeers(rootDir) {
  const packagesDir = join(rootDir, 'packages');
  if (!existsSync(packagesDir)) return [];

  const manifests = readdirSync(packagesDir)
    .map((dir) => join(packagesDir, dir))
    .filter((dir) => existsSync(join(dir, 'package.json')))
    .map((dir) => ({
      dir,
      pkg: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')),
    }));
  const workspace = new Set(manifests.map(({ pkg }) => pkg.name));

  const unfloored = [];
  for (const { dir, pkg } of manifests) {
    const loose = Object.entries(pkg.peerDependencies ?? {}).filter(
      ([peer, range]) => workspace.has(peer) && range.trim() === '*',
    );
    if (loose.length === 0) continue;

    const sources = sourceFiles(join(dir, 'src')).map((file) =>
      readFileSync(join(dir, 'src', file), 'utf8'),
    );
    for (const [peer] of loose) {
      if (sources.some((source) => importsPackage(source, peer))) {
        unfloored.push({ pkg: pkg.name, peer });
      }
    }
  }
  return unfloored;
}

function selfTest() {
  const root = mkdtempSync(join(tmpdir(), 'peer-ranges-check-'));
  const write = (pkgDir, manifest, files) => {
    mkdirSync(join(root, 'packages', pkgDir, 'src'), { recursive: true });
    writeFileSync(
      join(root, 'packages', pkgDir, 'package.json'),
      JSON.stringify(manifest),
    );
    for (const [file, body] of Object.entries(files)) {
      writeFileSync(join(root, 'packages', pkgDir, 'src', file), body);
    }
  };

  write('core', { name: 'core' }, {});
  write('edge', { name: 'edge' }, {});
  // Imports a workspace peer declared "*": the case this script exists for.
  write(
    'loose',
    { name: 'loose', peerDependencies: { core: '*', edge: '>=7.0.1' } },
    { 'index.ts': "export { SpanKind } from 'core/sub';\nimport 'edge';\n" },
  );
  // "*" on peers nobody imports outside tests, and on a package outside the
  // repo: none of these need a floor, so none are reported.
  write(
    'unused',
    { name: 'unused', peerDependencies: { core: '*', react: '*' } },
    {
      'index.ts': "import React from 'react';\n",
      'index.test.ts': "import { x } from 'core';\n",
    },
  );

  const found = findUnflooredPeers(root);
  const expected = [{ pkg: 'loose', peer: 'core' }];
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    console.error(
      'self-test failed\n  expected:',
      expected,
      '\n  found:   ',
      found,
    );
    process.exit(1);
  }
  console.log(
    'self-test passed: one imported "*" peer found; floored, unused and external peers ignored.',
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
    const unfloored = findUnflooredPeers(root);
    if (unfloored.length > 0) {
      console.error('Workspace peers that are imported but declared "*":\n');
      for (const { pkg, peer } of unfloored) {
        console.error(`  ${pkg} -> ${peer}`);
      }
      console.error(
        '\n"*" lets a package manager install any version, including one that' +
          ' predates what the import needs. Set the range to ">=" the first' +
          ' published version that exports everything the package uses.',
      );
      process.exit(1);
    }
    console.log('Every imported workspace peer declares a floor.');
  }
}
