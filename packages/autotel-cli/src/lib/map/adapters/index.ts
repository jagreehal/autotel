import { createRequire } from 'node:module';
import * as path from 'node:path';
import { fileExists } from '../../fs';
import * as tsMorph from 'ts-morph';
import type { MapAdapter } from '../../../adapter';
import type { Framework } from '../types';
import { cloudflareAdapter } from './cloudflare';
import { nextAdapter } from './next';
import { nitroAdapter } from './nitro';
import { routerAdapter } from './router';
import type { FrameworkAdapter } from './shared';
import { svelteKitAdapter } from './sveltekit';
import { tanstackAdapter } from './tanstack';

export type { AdapterContext, FrameworkAdapter } from './shared';
export { resolveImport } from './router';

export function getAdapter(framework: Framework): FrameworkAdapter {
  switch (framework) {
    case 'next':
      return nextAdapter;
    case 'nitro':
      return nitroAdapter;
    case 'sveltekit':
      return svelteKitAdapter;
    case 'tanstack-start':
      return tanstackAdapter;
    case 'cloudflare':
      return cloudflareAdapter;
    case 'hono':
    case 'express':
    case 'fastify':
    case 'elysia':
      return routerAdapter(framework);
  }
}

/* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unsafe-dictionary-type, anti-slop/no-chained-type-assertions -- Decodes a module loaded with require(): its shape is checked here before the scan calls it. */
/**
 * Load an adapter the project names: a path (`./autotel-map.adapter.ts`) or
 * a package (`autotel-map-express-zod-api`), resolved from the project root.
 *
 * Its default export satisfies `MapAdapter` from `autotel-cli/adapter`. It is
 * loaded with `require()`, which keeps the scan synchronous: Node loads ESM
 * that way (no top-level await), and `.ts` where it strips types.
 */
export function loadAdapter(
  projectRoot: string,
  specifier: string,
  options: Record<string, unknown> = {},
): FrameworkAdapter {
  const isPath = specifier.startsWith('.') || path.isAbsolute(specifier);
  const load = createRequire(path.join(projectRoot, 'package.json'));
  const loaded: unknown = load(
    isPath ? path.resolve(projectRoot, specifier) : specifier,
  );
  const candidate =
    isRecord(loaded) && 'default' in loaded ? loaded.default : loaded;
  if (
    !isRecord(candidate) ||
    typeof candidate.name !== 'string' ||
    candidate.name === '' ||
    typeof candidate.extractRoutes !== 'function'
  ) {
    throw new TypeError(
      `${specifier} must default-export { version: 1, name: string, extractRoutes(context) }`,
    );
  }
  if (candidate.version !== 1) {
    throw new TypeError(
      `${specifier} is written for map adapter contract version ${String(candidate.version)}; this autotel-cli speaks version 1`,
    );
  }
  // SAFETY: version, name and extractRoutes are checked above; the optional members are read defensively.
  const adapter = candidate as unknown as MapAdapter;
  const name = adapter.name;
  return {
    framework: name,
    autoImports: adapter.autoImports ?? [],
    extractRoutes: ({ projectRoot: root, parse }) =>
      adapter
        .extractRoutes({ projectRoot: root, parse, tsMorph, options })
        .map((route) => ({ ...route, framework: name })),
    scopesFor: adapter.scopesFor,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
/* oxlint-enable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unsafe-dictionary-type, anti-slop/no-chained-type-assertions */

export const SUPPORTED_FRAMEWORKS: readonly Framework[] = [
  'next',
  'nitro',
  'tanstack-start',
  'sveltekit',
  'hono',
  'express',
  'fastify',
  'elysia',
  'cloudflare',
];

export function isFramework(value: string): value is Framework {
  return SUPPORTED_FRAMEWORKS.some((framework) => framework === value);
}

/** What detectFramework() answers with. */
interface DetectFrameworkResult {
  framework: Framework | null;
  warnings: string[];
}

/**
 * Pick the framework to scan for.
 *
 * Meta-frameworks are checked first: a Nuxt app has `h3` installed and an
 * Express app does not become a Next app because it renders one page.
 */
export function detectFramework(
  projectRoot: string,
  deps: ReadonlySet<string>,
): DetectFrameworkResult {
  const warnings: string[] = [];

  const candidates: [Framework, boolean][] = [
    ['next', deps.has('next')],
    ['nitro', deps.has('nuxt') || deps.has('nitropack') || deps.has('h3')],
    [
      'tanstack-start',
      deps.has('@tanstack/react-start') || deps.has('@tanstack/start'),
    ],
    ['sveltekit', deps.has('@sveltejs/kit')],
    [
      'cloudflare',
      fileExists(path.join(projectRoot, 'wrangler.toml')) ||
        fileExists(path.join(projectRoot, 'wrangler.jsonc')) ||
        fileExists(path.join(projectRoot, 'wrangler.json')),
    ],
    ['hono', deps.has('hono')],
    ['elysia', deps.has('elysia')],
    ['fastify', deps.has('fastify')],
    ['express', deps.has('express')],
  ];

  const matched = candidates
    .filter(([, present]) => present)
    .map(([name]) => name);
  if (matched.length === 0) return { framework: null, warnings };
  if (matched.length > 1) {
    warnings.push(
      `Multiple frameworks detected (${matched.join(', ')}); scanning as ${matched[0]}. Use --framework to override.`,
    );
  }
  return { framework: matched[0] ?? null, warnings };
}
