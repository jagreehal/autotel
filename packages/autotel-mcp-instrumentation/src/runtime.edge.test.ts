import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('edge runtime split', () => {
  it('keeps Node and edge runtimes on separate packages', () => {
    const nodeRuntime = readFileSync(path.join(root, 'src/runtime.ts'), 'utf8');
    const edgeRuntime = readFileSync(
      path.join(root, 'src/runtime.edge.ts'),
      'utf8',
    );
    expect(nodeRuntime).toMatch(/from ['"]autotel['"]/);
    expect(nodeRuntime).not.toMatch(/autotel-edge/);
    expect(edgeRuntime).toMatch(/from ['"]autotel-edge['"]/);
    expect(edgeRuntime).not.toMatch(/from ['"]autotel['"]/);
  });

  it('routes server and client through the runtime shim, not Node autotel', () => {
    for (const file of ['server.ts', 'client.ts']) {
      const source = readFileSync(path.join(root, 'src', file), 'utf8');
      expect(source).not.toMatch(/^import\s+[^;]*from ['"]autotel['"]/m);
      expect(source).toMatch(/from ['"]#runtime['"]/);
    }
  });

  it('depends on autotel-edge and resolves #runtime to it under Workers conditions', () => {
    const runtime = (name: string) => ({
      import: { types: `./dist/${name}.d.ts`, default: `./dist/${name}.js` },
      require: {
        types: `./dist/${name}.d.cts`,
        default: `./dist/${name}.cjs`,
      },
    });
    const edge = runtime('runtime.edge');
    const pkg = JSON.parse(
      readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    expect(pkg.peerDependencies).not.toHaveProperty('autotel-edge');
    expect(pkg).toMatchObject({
      dependencies: { 'autotel-edge': 'workspace:^' },
      peerDependenciesMeta: { autotel: { optional: true } },
      imports: {
        '#runtime': {
          workerd: edge,
          worker: edge,
          browser: edge,
          ...runtime('runtime'),
        },
      },
    });
  });
});
