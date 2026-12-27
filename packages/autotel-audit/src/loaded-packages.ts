import type { LoadedPackage } from './runtime-inventory.js';

/** Loaded packages, as far as this runtime lets them be seen. */
export interface LoadedPackageWatch {
  /** `modules` sees every import and require; `commonjs` only `require`d files. */
  coverage: 'modules' | 'commonjs' | 'none';
  /** Packages found so far. Cheap enough to poll. */
  size(): number;
  packages(): LoadedPackage[];
  stop(): void;
}

/** The last `node_modules` package folder in a path, which is the real one. */
const PACKAGE_FOLDER = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/@.][^/]*)\//;

function packageFolder(path: string): string | undefined {
  return PACKAGE_FOLDER.exec(path.replaceAll('\\', '/'))?.[1];
}

/**
 * Watch which package folders this process loads from. Built-ins are fetched
 * through `process.getBuiltinModule`, so importing this file costs nothing
 * where they are missing, such as an edge runtime.
 */
export function watchLoadedPackages(): LoadedPackageWatch {
  const nodeModule = globalThis.process?.getBuiltinModule?.('node:module');
  const fs = globalThis.process?.getBuiltinModule?.('node:fs');
  const url = globalThis.process?.getBuiltinModule?.('node:url');
  if (!nodeModule || !fs || !url) {
    return {
      coverage: 'none',
      size: () => 0,
      packages: () => [],
      stop() {},
    };
  }

  const folders = new Set<string>();
  const manifests = new Map<string, LoadedPackage | undefined>();

  function note(path: string): void {
    const folder = packageFolder(path);
    // Reading a package's manifest, as version checks do, runs none of its code.
    if (folder === undefined || /[\\/]package\.json$/.test(path)) return;
    folders.add(folder);
  }

  // What was `require`d already, plus everything later where there are no hooks.
  const { cache } = nodeModule.createRequire(
    url.pathToFileURL(`${process.cwd()}/`),
  );
  function readRequireCache(): void {
    for (const path of Object.keys(cache)) note(path);
  }
  readRequireCache();

  // Bun and Deno may lack it.
  const hooks = nodeModule.registerHooks?.({
    // Not `resolve`, which also runs for `require.resolve()`.
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (url.startsWith('file:')) note(decodedPath(url));
      return loaded;
    },
  });

  function readManifest(folder: string): LoadedPackage | undefined {
    try {
      // SAFETY: a package.json the module loader has just read; a field that is
      // not a string is caught below.
      const manifest = JSON.parse(
        fs!.readFileSync(`${folder}/package.json`, 'utf8'),
      ) as Partial<LoadedPackage>;
      const { name, version } = manifest;
      return name && version ? { name, version } : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    coverage: hooks ? 'modules' : 'commonjs',
    size() {
      if (!hooks) readRequireCache();
      return folders.size;
    },
    packages() {
      if (!hooks) readRequireCache();
      const found: LoadedPackage[] = [];
      for (const folder of folders) {
        if (!manifests.has(folder)) manifests.set(folder, readManifest(folder));
        const manifest = manifests.get(folder);
        if (manifest) found.push(manifest);
      }
      return found;
    },
    stop() {
      hooks?.deregister();
    },
  };
}

/**
 * A `file:` URL as a path. Not `fileURLToPath`, which throws on some valid
 * URLs, and a hook that throws would break the import it only watches.
 */
function decodedPath(fileUrl: string): string {
  const path = fileUrl.replace(/^file:\/\//, '').replace(/[?#].*$/, '');
  const local = /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
  try {
    return decodeURIComponent(local);
  } catch {
    return local;
  }
}
