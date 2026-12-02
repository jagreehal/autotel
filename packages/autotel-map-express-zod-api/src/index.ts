/**
 * `autotel map` adapter for express-zod-api.
 *
 * express-zod-api registers routes as keys of a Routing object, which the
 * built-in Express adapter (it reads `app.get(...)`) never sees. This walks
 * that object: nested objects are path segments, a key may carry its method
 * (`'get /users'`), a spread or call (`...healthRoutes(deps)`) is followed
 * into the function it names, and a value is an endpoint built with
 * `factory.build({ method, handler })`, declared there or imported.
 */
import * as path from 'node:path';
import type {
  MapAdapter,
  MapAdapterContext,
  MapRoute,
} from 'autotel-cli/adapter';
import type { Node, ObjectLiteralExpression, SourceFile } from 'ts-morph';

export interface ExpressZodApiOptions {
  /** Where the Routing object comes from. */
  routing?: {
    /** Relative to the project root. Default `src/routing.ts`. */
    file?: string;
    /** A const holding the object, or a function returning it. Default `routing`. */
    export?: string;
  };
  /**
   * Request spans come from instrumentation the scan can't see, such as
   * `HttpInstrumentation`, so every route counts as traced. Default `false`.
   */
  ambient?: boolean;
  /** Paths left out of the map, such as Kubernetes probes. */
  ignore?: string[];
}

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head']);

type Context = MapAdapterContext<ExpressZodApiOptions>;
type Found = { file: SourceFile; node: Node };

const unquote = (text: string) => text.replace(/^['"`]|['"`]$/g, '');

const join = (prefix: string, segment: string) =>
  `${prefix}/${segment}`.replaceAll(/\/+/g, '/').replace(/(.)\/$/, '$1') || '/';

/** The declaration `name` refers to in `source`: local, or through a named import. */
function declarationOf(
  context: Context,
  source: SourceFile,
  name: string,
  usage?: Node,
): Found | undefined {
  const { Node: N } = context.tsMorph;
  const scopeOf = (node: Node) =>
    node.getFirstAncestor(
      (ancestor) =>
        N.isBlock(ancestor) ||
        N.isSourceFile(ancestor) ||
        N.isFunctionLikeDeclaration(ancestor),
    ) ?? source;
  const encloses = (scope: Node) =>
    usage === undefined
      ? N.isSourceFile(scope)
      : scope.getStart() <= usage.getStart() &&
        usage.getEnd() <= scope.getEnd();
  // The innermost declaration whose scope encloses the usage; without a usage, a top-level one.
  const local = source
    .getDescendants()
    .filter(
      (node) =>
        (N.isVariableDeclaration(node) || N.isFunctionDeclaration(node)) &&
        node.getName() === name &&
        encloses(scopeOf(node)),
    )
    .sort((a, b) => scopeOf(b).getStart() - scopeOf(a).getStart())[0];

  if (local) {
    return { file: source, node: local };
  }

  for (const declaration of source.getImportDeclarations()) {
    const named = declaration
      .getNamedImports()
      .find(
        (specifier) =>
          (specifier.getAliasNode() ?? specifier.getNameNode()).getText() ===
          name,
      );
    const specifier = declaration.getModuleSpecifierValue();

    if (!named || !specifier.startsWith('.')) {
      continue;
    }

    // Same candidates as autotel-cli's resolveImport: TS ESM imports name the emitted `.js`.
    const resolved = path.resolve(
      path.dirname(source.getFilePath()),
      specifier,
    );
    const base = resolved.replace(/\.[cm]?js$/, '');
    // An extensionless specifier may name a directory, which is not a file to parse.
    const file = [
      ...(path.extname(specifier) ? [resolved] : []),
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.mts`,
      `${base}.js`,
      `${base}.mjs`,
      path.join(base, 'index.ts'),
      path.join(base, 'index.js'),
    ]
      .map((candidate) => context.parse(candidate))
      .find(Boolean);

    return file ? declarationOf(context, file, named.getName()) : undefined;
  }

  return undefined;
}

/** The object literal a declaration holds or returns. */
function objectOf(
  context: Context,
  node: Node | undefined,
): ObjectLiteralExpression | undefined {
  const { Node: N } = context.tsMorph;
  let inner = N.isVariableDeclaration(node) ? node.getInitializer() : node;

  while (
    N.isAsExpression(inner) ||
    N.isSatisfiesExpression(inner) ||
    N.isParenthesizedExpression(inner)
  ) {
    inner = inner.getExpression();
  }

  if (N.isObjectLiteralExpression(inner)) {
    return inner;
  }

  if (
    N.isFunctionDeclaration(inner) ||
    N.isArrowFunction(inner) ||
    N.isFunctionExpression(inner)
  ) {
    const body = inner.getBody();

    if (!N.isBlock(body)) {
      return objectOf(context, body);
    }

    const returned = body
      .getStatements()
      .findLast((statement) => N.isReturnStatement(statement));

    return N.isReturnStatement(returned)
      ? objectOf(context, returned.getExpression())
      : undefined;
  }

  return undefined;
}

/** `factory.build({...})`'s options, when `node` is such a call. */
function buildOptions(
  context: Context,
  node: Node | undefined,
): ObjectLiteralExpression | undefined {
  const { Node: N } = context.tsMorph;
  const call = N.isVariableDeclaration(node) ? node.getInitializer() : node;

  if (!N.isCallExpression(call)) {
    return undefined;
  }

  const callee = call.getExpression();
  const options = call.getArguments()[0];

  return N.isPropertyAccessExpression(callee) &&
    callee.getName() === 'build' &&
    N.isObjectLiteralExpression(options)
    ? options
    : undefined;
}

/** Methods an endpoint answers: its `method` option, a string or an array; GET when absent. */
function methodsOf(
  context: Context,
  options: ObjectLiteralExpression,
): string[] {
  const { Node: N } = context.tsMorph;
  const property = options.getProperty('method');
  const value = N.isPropertyAssignment(property)
    ? property.getInitializer()
    : undefined;

  if (N.isArrayLiteralExpression(value)) {
    return value.getElements().map((element) => unquote(element.getText()));
  }

  return [value ? unquote(value.getText()) : 'get'];
}

function extractRoutes(context: Context): MapRoute[] {
  const { Node: N } = context.tsMorph;
  const { projectRoot, options } = context;
  const rootFile = options.routing?.file ?? 'src/routing.ts';
  const rootExport = options.routing?.export ?? 'routing';
  const ignore = new Set(options.ignore ?? []);
  const routes: MapRoute[] = [];

  const add = (
    source: SourceFile,
    endpoint: ObjectLiteralExpression,
    at: { path: string; methods: string[] },
  ) => {
    if (ignore.has(at.path)) {
      return;
    }

    const handler = endpoint.getProperty('handler') ?? endpoint;
    const { column } = source.getLineAndColumnAtPos(handler.getStart());

    for (const method of at.methods) {
      const route: MapRoute = {
        kind: 'api',
        method: method.toUpperCase(),
        path: at.path,
        file: path
          .relative(projectRoot, source.getFilePath())
          .split(path.sep)
          .join('/'),
        handler: { line: handler.getStartLineNumber(), column },
      };

      if (options.ambient) {
        route.ambient = true;
      }

      routes.push(route);
    }
  };

  /** A Routing value: an endpoint, a nested Routing, or a call returning one. */
  const visit = (
    source: SourceFile,
    value: Node | undefined,
    at: { path: string; method?: string },
  ) => {
    if (N.isObjectLiteralExpression(value)) {
      walk(source, value, at.path);
      return;
    }

    const endpoint = buildOptions(context, value);

    if (endpoint) {
      add(source, endpoint, {
        path: at.path,
        methods: at.method ? [at.method] : methodsOf(context, endpoint),
      });
      return;
    }

    const name = N.isCallExpression(value)
      ? value.getExpression().getText()
      : N.isIdentifier(value)
        ? value.getText()
        : undefined;
    const found =
      name === undefined
        ? undefined
        : declarationOf(context, source, name, value);

    if (!found) {
      return;
    }

    const declared = buildOptions(context, found.node);

    if (declared) {
      add(found.file, declared, {
        path: at.path,
        methods: at.method ? [at.method] : methodsOf(context, declared),
      });
      return;
    }

    const object = objectOf(context, found.node);

    if (object) {
      walk(found.file, object, at.path);
    }
  };

  const walk = (
    source: SourceFile,
    object: ObjectLiteralExpression,
    prefix: string,
  ) => {
    for (const property of object.getProperties()) {
      if (N.isSpreadAssignment(property)) {
        visit(source, property.getExpression(), { path: prefix });
        continue;
      }

      if (N.isShorthandPropertyAssignment(property)) {
        visit(source, property.getNameNode(), {
          path: join(prefix, property.getName()),
        });
        continue;
      }

      if (!N.isPropertyAssignment(property)) {
        continue;
      }

      const key = unquote(property.getNameNode().getText());
      const [first = '', ...rest] = key.split(' ');
      const value = property.getInitializer();

      if (METHODS.has(key)) {
        visit(source, value, { path: prefix, method: key });
      } else if (METHODS.has(first) && rest.length > 0) {
        visit(source, value, {
          path: join(prefix, rest.join(' ')),
          method: first,
        });
      } else {
        visit(source, value, { path: join(prefix, key) });
      }
    }
  };

  const root = context.parse(path.join(projectRoot, rootFile));
  const declared = root ? declarationOf(context, root, rootExport) : undefined;
  const object = declared ? objectOf(context, declared.node) : undefined;

  if (!root || !declared || !object) {
    throw new Error(
      `autotel-map-express-zod-api: no Routing object at ${rootExport} in ${rootFile}. Set autotel.map.options.routing { file, export } in package.json.`,
    );
  }

  walk(declared.file, object, '');

  return routes;
}

const adapter: MapAdapter<ExpressZodApiOptions> = {
  version: 1,
  name: 'express-zod-api',
  extractRoutes,
};

export default adapter;
