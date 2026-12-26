/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-unsafe-dictionary-type -- Decodes the SDK's private request-handler map, whose request, context and result shapes vary by SDK version and method; every field is checked before tracing reads it. */
/**
 * Tracing for handlers set on the SDK's request-handler map, shared by the
 * low-level `Server` path and the MCP Events handlers.
 */
import { context, createContextKey } from '@opentelemetry/api';
import { asRecord, asString, isFunction, readProperty } from './values.js';

export type RequestHandler = (request: unknown, extra: unknown) => unknown;

/** What a low-level request is, for its span. */
interface LowLevelFacts {
  type: 'tool' | 'resource' | 'prompt';
  name: string;
  payload: unknown;
}

/** How a low-level request's params name its span. */
type LowLevelNamer = (
  params: Record<string, unknown> | undefined,
) => LowLevelFacts;

/** Low-level request methods traced, and how each names its span. */
export const LOW_LEVEL = new Map<string, LowLevelNamer>([
  [
    'tools/call',
    (p) => ({
      type: 'tool',
      name: asString(p?.name) ?? '',
      payload: p?.arguments,
    }),
  ],
  [
    'prompts/get',
    (p) => ({
      type: 'prompt',
      name: asString(p?.name) ?? '',
      payload: p?.arguments,
    }),
  ],
  [
    'resources/read',
    (p) => ({
      type: 'resource',
      name: asString(p?.uri) ?? '',
      payload: undefined,
    }),
  ],
]);

/** Whichever object owns the handler map: a low-level `Server`, or an McpServer's. */
export function handlerOwner(server: unknown): unknown {
  return readProperty(server, '_requestHandlers') instanceof Map
    ? server
    : readProperty(server, 'server');
}

/** Which wrapper tables are already installed on which handler map's owner. */
const installedTables = new WeakMap<object, Set<WeakKey>>();

/**
 * Wrap the handlers for `methods` on the SDK's request-handler map, now and
 * whenever `setRequestHandler` sets one later (McpServer registers lazily,
 * and an Events server sets its `events/*` handlers whenever it likes). Only
 * a handler the SDK has just set is wrapped: by the time another method is
 * set, a later wrapper (task handles) may sit over ours, and wrapping it again
 * would trace one call twice. `table` keys the install, so two different
 * tables compose on one server and the same one installs once.
 */
export function patchRequestHandlers(
  server: unknown,
  table: WeakKey,
  methods: readonly string[],
  wrapMethod: (method: string, raw: RequestHandler) => RequestHandler,
): void {
  const handlers = readProperty(server, '_requestHandlers');
  const set = readProperty(server, 'setRequestHandler');
  if (!(handlers instanceof Map) || !isFunction(set)) return;
  // SAFETY: shape checked just above.
  const target = server as {
    setRequestHandler: (...args: unknown[]) => unknown;
  };
  const installed = installedTables.get(target) ?? new Set<WeakKey>();
  if (installed.has(table)) return;
  installed.add(table);
  installedTables.set(target, installed);
  // SAFETY: checked to be a Map above; the SDK keys it by method name and
  // stores the handler functions it calls.
  const map = handlers as Map<string, RequestHandler>;

  const wrap = (method: string) => {
    const raw = map.get(method);
    if (raw) map.set(method, wrapMethod(method, raw));
  };

  for (const method of methods) wrap(method);
  const original = target.setRequestHandler.bind(target);
  target.setRequestHandler = (...args: unknown[]) => {
    const before = new Map(map);
    const result = original(...args);
    for (const method of methods)
      if (map.get(method) !== before.get(method)) wrap(method);
    return result;
  };
}

const REQUESTED = createContextKey('autotel-mcp-instrumentation.requested');

/** The same by the request's own context, for an app without a context manager. */
const requestedWith = new WeakMap<WeakKey, string | undefined>();

/**
 * The name, or a resource's URI, that the request now being served asked for.
 * `args` are those the SDK called the handler with.
 */
export function requestedName(args: unknown[]): string | undefined {
  const asked = asString(context.active().getValue(REQUESTED));
  const extra = asRecord(args.at(-1));
  return asked ?? (extra && requestedWith.get(extra));
}

/** As the SDKs write a URI before they look it up. */
function normalizedUri(uri: unknown): string | undefined {
  const text = asString(uri);
  return text !== undefined && URL.canParse(text) ? new URL(text).href : text;
}

const REQUESTED_TABLE = {};

/**
 * Note what each request asks for. A handler is not told, and an McpServer can
 * serve one registration under two names (v1, after two renames).
 */
export function noteRequestedNames(server: unknown): void {
  patchRequestHandlers(
    handlerOwner(server),
    REQUESTED_TABLE,
    [...LOW_LEVEL.keys()],
    (method, raw) => (request, extra) => {
      const params = readProperty(request, 'params');
      const name =
        method === 'resources/read'
          ? normalizedUri(readProperty(params, 'uri'))
          : readProperty(params, 'name');
      const holder = asRecord(extra);
      if (holder) requestedWith.set(holder, asString(name));
      const asked = context.active().setValue(REQUESTED, name);
      return context.with(asked, () => raw(request, extra));
    },
  );
}
