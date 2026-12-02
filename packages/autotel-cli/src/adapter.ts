/**
 * The contract for `autotel map` adapters: `import type { MapAdapter } from 'autotel-cli/adapter'`.
 *
 * An adapter finds a project's entry points when no built-in adapter can read
 * how its routes are registered. It is a module (a local file or an npm
 * package) whose default export satisfies {@link MapAdapter}, loaded with
 * `autotel map --adapter <module>` or from package.json:
 *
 * ```json
 * { "autotel": { "map": { "adapter": "autotel-map-express-zod-api", "options": {} } } }
 * ```
 *
 * Types only: an adapter needs nothing from autotel-cli at runtime.
 */
import type * as TsMorph from 'ts-morph';

/** What `extractRoutes` and `scopesFor` are handed. */
// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- default for adapters that declare no Options type; options are the project's package.json JSON.
export interface MapAdapterContext<Options = Record<string, unknown>> {
  /** Absolute. Route `file`s are relative to it. */
  projectRoot: string;
  /** Parse a file with the CLI's cached parser; `null` when it can't be read. */
  parse: (absolutePath: string) => TsMorph.SourceFile | null;
  /**
   * The CLI's own ts-morph. Use its `Node.is*` guards and `SyntaxKind`, not a
   * copy of your own: kind numbers differ between TypeScript versions.
   */
  tsMorph: typeof TsMorph;
  /** `autotel.map.options` from the project's package.json, or `{}`. */
  options: Options;
}

/** One entry point, as an adapter reports it. */
export interface MapRoute {
  kind: 'api' | 'middleware' | 'server-fn' | 'page';
  /** Upper case (`GET`), or `null` for every method. */
  method: string | null;
  /** `/v1/tracks/:id` */
  path: string;
  /** Relative to the project root, POSIX separators. */
  file: string;
  /** Where the handler is declared; `column` is 1-based. */
  handler: { line: number; column: number } | null;
  /**
   * A span is created for this route by something the scan can't see, such
   * as `HttpInstrumentation`, so its `trace` check passes.
   */
  ambient?: boolean;
}

// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- default for adapters that declare no Options type; options are the project's package.json JSON.
export interface MapAdapter<Options = Record<string, unknown>> {
  /** The contract version this adapter was written against. */
  version: 1;
  /** Written to `autotel.map.json` as the framework. */
  name: string;
  extractRoutes: (context: MapAdapterContext<Options>) => MapRoute[];
  /** Names the framework injects without an import, e.g. Nitro's `useLogger`. */
  autoImports?: readonly string[];
  /**
   * The nodes the checks read for one route. Leave it out and the whole file
   * is read, which suits one route per file; a file registering many routes
   * should scope each to its handler.
   */
  scopesFor?: (
    route: MapRoute,
    source: TsMorph.SourceFile,
  ) => readonly TsMorph.Node[] | undefined;
}
