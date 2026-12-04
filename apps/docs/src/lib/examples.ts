import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** Repo root, relative to `apps/docs` (the build cwd). */
const ROOT = resolve(process.cwd(), '../..');
const REGION = /^\s*(?:\/\/|#)\s*#(end)?region\b(.*)$/;
const GITHUB = 'https://github.com/jagreehal/autotel/tree/main';

export interface ExampleApp {
  /** Directory under `apps/`. */
  dir: string;
  /** The workspace package name, for `pnpm --filter`. */
  name: string;
  description: string;
  scripts: Record<string, string>;
  url: string;
}

function appPath(dir: string, ...parts: string[]): string {
  const path = resolve(ROOT, 'apps', dir, ...parts);
  if (!existsSync(path))
    throw new Error(
      `docs reference apps/${dir}/${parts.join('/')}, which does not exist`,
    );
  return path;
}

export function exampleApp(dir: string): ExampleApp {
  const pkg = JSON.parse(readFileSync(appPath(dir, 'package.json'), 'utf8'));
  return {
    dir,
    name: pkg.name,
    description: pkg.description ?? '',
    scripts: pkg.scripts ?? {},
    url: `${GITHUB}/apps/${dir}`,
  };
}

/**
 * A file from an example app, or the lines between `// #region name` and
 * `// #endregion name` (`# #region` in YAML). Region markers are left out and
 * the snippet is dedented. A missing file or region fails the docs build, so
 * a page cannot show code the example no longer runs.
 */
export function exampleSource(
  dir: string,
  file: string,
  region?: string,
): string {
  const lines = readFileSync(appPath(dir, file), 'utf8').split('\n');
  let body = lines;
  if (region) {
    const start = lines.findIndex(
      (l) =>
        REGION.exec(l)?.[1] === undefined &&
        REGION.exec(l)?.[2]?.trim() === region,
    );
    const end = lines.findIndex(
      (l, i) =>
        i > start &&
        REGION.exec(l)?.[1] === 'end' &&
        REGION.exec(l)?.[2]?.trim() === region,
    );
    if (start === -1 || end === -1)
      throw new Error(`apps/${dir}/${file} has no region "${region}"`);
    body = lines.slice(start + 1, end);
  }
  const kept = body.filter((l) => !REGION.test(l));
  const indent = Math.min(
    ...kept.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length),
  );
  return kept
    .map((l) => l.slice(indent))
    .join('\n')
    .trim();
}

/** The runnable examples: `apps/example-*` and `apps/cloudflare-example`. */
export function listExampleApps(): ExampleApp[] {
  return readdirSync(resolve(ROOT, 'apps'), { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        /^example-|-example$/.test(entry.name) &&
        existsSync(resolve(ROOT, 'apps', entry.name, 'package.json')),
    )
    .map((entry) => exampleApp(entry.name))
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

export interface DocsPage {
  title: string;
  href: string;
}

const DOCS = resolve(process.cwd(), 'src/content/docs');

function mdxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return mdxFiles(path);
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  });
}

/** Docs pages that mention each app, by `apps/<dir>` or `app="<dir>"`. */
export function docsPagesByApp(): Map<string, DocsPage[]> {
  const byApp = new Map<string, DocsPage[]>();
  for (const path of mdxFiles(DOCS)) {
    const source = readFileSync(path, 'utf8');
    const title = /^title:\s*(.+)$/m.exec(source)?.[1]?.trim() ?? path;
    const slug = relative(DOCS, path)
      .replace(/\.mdx?$/, '')
      .replace(/(^|\/)index$/, '');
    if (slug === 'examples') continue; // the index lists every app
    const page = { title, href: `/autotel/${slug}${slug ? '/' : ''}` };
    const apps = new Set(
      [...source.matchAll(/apps\/([\w-]+)|app="([\w-]+)"/g)].map(
        (m) => m[1] ?? m[2],
      ),
    );
    for (const app of apps) byApp.set(app, [...(byApp.get(app) ?? []), page]);
  }
  return byApp;
}
