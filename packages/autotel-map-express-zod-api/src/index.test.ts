import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tsMorph from 'ts-morph';
import { afterEach, describe, expect, it } from 'vitest';
import adapter from './index';
import type { ExpressZodApiOptions } from './index';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function scan(
  files: Record<string, string>,
  options: ExpressZodApiOptions = {},
) {
  const projectRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'autotel-map-ezapi-'),
  );
  roots.push(projectRoot);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(projectRoot, file)), {
      recursive: true,
    });
    fs.writeFileSync(path.join(projectRoot, file), text);
  }
  const project = new tsMorph.Project({ skipAddingFilesFromTsConfig: true });
  const parse = (file: string) =>
    fs.existsSync(file) ? project.addSourceFileAtPath(file) : null;

  return adapter
    .extractRoutes({ projectRoot, parse, tsMorph, options })
    .map(
      (route) =>
        `${route.method} ${route.path} ${route.file}:${route.handler?.line}${route.ambient ? ' ambient' : ''}`,
    );
}

describe('express-zod-api adapter', () => {
  it('reads a const Routing with nested paths, method keys, and method arrays', () => {
    const routes = scan({
      'src/routing.ts': `import { defaultEndpointsFactory as f } from 'express-zod-api';
const listUsers = f.build({ method: 'get', handler: async () => ({}) });
export const routing = {
  v1: {
    users: listUsers,
    'post /users': f.build({ handler: async () => ({}) }),
    user: { ':id': { get: listUsers, delete: listUsers } },
    search: f.build({ method: ['get', 'post'], handler: async () => ({}) }),
  },
};
`,
    });

    expect(routes).toEqual([
      'GET /v1/users src/routing.ts:2',
      'POST /v1/users src/routing.ts:6',
      'GET /v1/user/:id src/routing.ts:2',
      'DELETE /v1/user/:id src/routing.ts:2',
      'GET /v1/search src/routing.ts:8',
      'POST /v1/search src/routing.ts:8',
    ]);
  });

  it('follows spreads and calls into imported route functions, with options', () => {
    const routes = scan(
      {
        'src/http/routing.ts': `import { healthRoutes } from './routes/health.ts';
import { trackRoutes } from './routes/tracks.ts';
export function createRouting(deps) {
  return { ...healthRoutes(deps), v1: { tracks: trackRoutes(deps) } };
}
`,
        'src/http/routes/health.ts': `export function healthRoutes(deps) {
  const health = f.build({ method: 'get', handler: async () => ({}) });
  const ready = f.build({ method: 'get', handler: async () => ({}) });
  return { health, ready };
}
`,
        'src/http/routes/tracks.ts': `import { getTrack } from './get-track.ts';
export const trackRoutes = (deps) => ({
  ':id': { get: getTrack },
});
`,
        'src/http/routes/get-track.ts': `export const getTrack = f.build({
  method: 'get',
  handler: async () => ({}),
});
`,
      },
      {
        routing: { file: 'src/http/routing.ts', export: 'createRouting' },
        ambient: true,
        ignore: ['/ready'],
      },
    );

    expect(routes).toEqual([
      'GET /health src/http/routes/health.ts:2 ambient',
      'GET /v1/tracks/:id src/http/routes/get-track.ts:3 ambient',
    ]);
  });

  it('says where to point it when the Routing object is not found', () => {
    expect(() => scan({ 'src/routing.ts': 'export {};\n' })).toThrow(
      /no Routing object at routing in src\/routing\.ts/,
    );
  });

  it('follows extensionless relative endpoint imports in TypeScript', () => {
    const routes = scan({
      'src/routing.ts': `import { listUsers } from './users';
export const routing = { users: listUsers };
`,
      'src/users.ts': `export const listUsers = f.build({ method: 'get', handler: async () => ({}) });
`,
    });

    expect(routes).toEqual(['GET /users src/users.ts:1']);
  });

  it('reads a Routing object declared with as const satisfies', () => {
    const routes = scan({
      'src/routing.ts': `import type { Routing } from 'express-zod-api';
export const routing = {
  users: f.build({ method: 'get', handler: async () => ({}) }),
} as const satisfies Routing;
`,
    });

    expect(routes).toEqual(['GET /users src/routing.ts:3']);
  });

  it('resolves endpoint variables in the route factory that declared them', () => {
    const routes = scan({
      'src/routing.ts': `export function userRoutes() {
  const endpoint = f.build({ method: 'get', handler: async () => ({}) });
  return { users: endpoint };
}
export function orderRoutes() {
  const endpoint = f.build({ method: 'post', handler: async () => ({}) });
  return { orders: endpoint };
}
export const routing = { ...userRoutes(), ...orderRoutes() };
`,
    });

    expect(routes).toEqual([
      'GET /users src/routing.ts:2',
      'POST /orders src/routing.ts:6',
    ]);
  });
});
