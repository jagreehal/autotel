import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { context } from '@opentelemetry/api';
import { parseConfig, setConfig } from 'autotel-edge';
import { track } from './runtime.edge';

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
    const nodeImport = /^import\s+[^;]*from ['"]autotel['"]/m;
    const read = (file: string) =>
      readFileSync(path.join(root, 'src', file), 'utf8');
    for (const file of ['server.ts', 'request-tracing.ts'])
      expect(read(file)).not.toMatch(nodeImport);
    for (const file of ['traced-handler.ts', 'client.ts']) {
      expect(read(file)).not.toMatch(nodeImport);
      expect(read(file)).toMatch(/from ['"]#runtime['"]/);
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

  it('delivers a tracked call to the edge subscribers before it resolves', async () => {
    const delivered: string[] = [];
    const config = parseConfig({
      service: { name: 'worker' },
      spanProcessors: [],
      subscribers: [
        async (event) => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          delivered.push(event.name);
        },
      ],
    });
    await context.with(setConfig(config), () =>
      track('mcp.tool_call', { 'gen_ai.tool.name': 'find' }),
    );
    expect(delivered).toEqual(['mcp.tool_call']);
  });

  it('tracks nothing, and does not fail, with no edge config', async () => {
    await expect(track('mcp.tool_call', {})).resolves.toBeUndefined();
  });
});
