/** Reads what one request says about itself off a handler's arguments, for both MCP eras. */
import { decodeClientIdentity } from './client-identity.js';
import {
  MCP_CLIENT_INFO_META_KEY,
  MCP_PROTOCOL_VERSION_META_KEY,
} from './semantic-conventions';
import {
  asRecord,
  asString,
  readProperty,
  type UnknownRecord,
} from './values.js';

/** Per-request facts lifted off a handler's context argument. */
export interface RequestFacts {
  /** Which argument the context was found at, so it is never read as a payload. */
  contextIndex?: number;
  meta?: UnknownRecord;
  sessionId?: string;
  protocolVersion?: string;
  /** The 2026-07-28 envelope's clientInfo. */
  client?: unknown;
  /** The client an `mcpci1.` id names, on a request with no native session. */
  headerClient?: unknown;
  /** One HTTP header of the request; absent off HTTP. */
  header?: (name: string) => string | undefined;
  /** The SDK aborts it when the client cancels the request or disconnects. */
  signal?: UnknownRecord;
  /** A retried request's answers to its `inputRequests` (2026-07-28). */
  inputResponses?: UnknownRecord;
}

/**
 * Read the per-request facts a handler is given, across both MCP eras.
 *
 * The context is located by shape rather than by position, because handler
 * arity differs by kind: tools and prompts are `(args, ctx)`, resources are
 * `(uri, ctx)` or `(uri, variables, ctx)`, and a no-input handler is just
 * `(ctx)`.
 *
 * Scanning from the END is the part that matters: a tool's own arguments may
 * legitimately contain a `_meta` or `requestId` key, and a forward scan would
 * take those as the context — parenting the span onto caller-supplied trace
 * context. (In every shape above the context happens to be the last argument,
 * so the loop is equivalent to reading `args.at(-1)` for them; it keeps
 * looking only so an unexpected trailing value cannot blind it.)
 *
 * - **2026-07-28** (`@modelcontextprotocol/server` v2) passes a
 *   `ServerContext`: `_meta` hangs off `ctx.mcpReq`, and the protocol revision
 *   rides the per-request envelope because there is no handshake to pin it.
 * - **2025-era** (`@modelcontextprotocol/sdk` v1) passes a
 *   `RequestHandlerExtra`: `_meta` and `sessionId` sit at the top level, and
 *   there is no envelope — the revision was fixed once at `initialize`.
 *
 * Either way this is the only place `_meta` is visible: both SDKs validate
 * `arguments` and hand those over separately, so `traceparent` never appears
 * in the first argument.
 */
export function readRequestFacts(args: unknown[]): RequestFacts {
  for (let index = args.length - 1; index >= 0; index--) {
    const arg = asRecord(args[index]);
    if (!arg) continue;

    // 2026-07-28: ServerContext
    if (arg.mcpReq) {
      const meta = asRecord(readProperty(arg.mcpReq, '_meta'));
      const envelope = asRecord(readProperty(arg.mcpReq, 'envelope'));
      const header = headerReader(
        readProperty(readProperty(arg.http, 'req'), 'headers'),
      );
      return {
        contextIndex: index,
        meta,
        sessionId: asString(arg.sessionId),
        protocolVersion: asString(envelope?.[MCP_PROTOCOL_VERSION_META_KEY]),
        client:
          envelope?.[MCP_CLIENT_INFO_META_KEY] ??
          meta?.[MCP_CLIENT_INFO_META_KEY],
        header,
        signal: asRecord(readProperty(arg.mcpReq, 'signal')),
        // A 2025-era client on this SDK: see below.
        ...(!envelope && headerIdentity(asString(arg.sessionId), header)),
        inputResponses: asRecord(readProperty(arg.mcpReq, 'inputResponses')),
      };
    }

    // 2025-era: RequestHandlerExtra. On stateless HTTP the client named
    // itself only on initialize; the id we issued then carries it.
    if ('_meta' in arg || 'requestId' in arg) {
      const header = headerReader(readProperty(arg.requestInfo, 'headers'));
      return {
        contextIndex: index,
        meta: asRecord(arg._meta),
        sessionId: asString(arg.sessionId),
        header,
        signal: asRecord(arg.signal),
        ...headerIdentity(asString(arg.sessionId), header),
      };
    }
  }
  return {};
}

/** Whether the client has cancelled the request; ask once the handler settled. */
export function isCancelled({ signal }: RequestFacts): boolean {
  return signal?.aborted === true;
}

/** Whether an error reports the cancellation itself. */
export function isAbortOf(
  { signal }: RequestFacts,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- whatever the handler threw; only its identity and name are read.
  error: unknown,
): boolean {
  return (
    error === signal?.reason || readProperty(error, 'name') === 'AbortError'
  );
}

/** Set by Cloudflare, Vercel and CloudFront; trusted only behind one of them. */
const COUNTRY_HEADERS = [
  'cf-ipcountry',
  'x-vercel-ip-country',
  'cloudfront-viewer-country',
];

export function countryOf({ header }: RequestFacts): string | undefined {
  return (
    COUNTRY_HEADERS.map((name) => header?.(name)?.toUpperCase())
      // Cloudflare answers XX for unknown and T1 for Tor.
      .find((code) => code && /^[A-Z]{2}$/.test(code) && code !== 'XX')
  );
}

/** The client named by the session id we issued on stateless HTTP. */
function headerIdentity(
  sessionId: string | undefined,
  header: RequestFacts['header'],
): Pick<RequestFacts, 'headerClient'> {
  // A transport with sessions owns the header: it is no identity of ours.
  const client = sessionId
    ? undefined
    : decodeClientIdentity(header?.('mcp-session-id'));
  return client ? { headerClient: client } : {};
}

/** Reads headers from a Fetch `Headers` or Node's lower-cased object. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- the SDK's request headers, whose type varies by era and transport.
function headerReader(headers: unknown): RequestFacts['header'] {
  if (!headers) return undefined;
  if (headers instanceof Headers)
    return (name) => headers.get(name) ?? undefined;
  return (name) => asString(readProperty(headers, name));
}

interface ClientConfig {
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the SDK's getClientVersion result; its shape varies by SDK version.
  connectionClient?: () => unknown;
  statelessClientIdentity: boolean;
}

export interface ClientSoftware {
  name?: string;
  version?: string;
}

/**
 * Client software as it names itself: per request on 2026-07-28, from the
 * initialize handshake on a 2025-era connection. The negotiated identity wins
 * over the one our header carried.
 */
export function clientOf(
  facts: RequestFacts,
  config: ClientConfig,
): ClientSoftware {
  const client =
    facts.client ??
    safely(config.connectionClient) ??
    (config.statelessClientIdentity ? facts.headerClient : undefined);
  return {
    name: asString(readProperty(client, 'name')),
    version: asString(readProperty(client, 'version')),
  };
}

// oxlint-disable-next-line anti-slop/no-unknown-returns -- forwards getClientVersion's SDK-owned result, whose shape varies by SDK version.
function safely(read: (() => unknown) | undefined): unknown {
  try {
    return read?.();
  } catch {
    return undefined;
  }
}

/**
 * The payload a handler was actually called with, or `undefined` when it was
 * called with none.
 *
 * A handler registered without an input schema is invoked as `(ctx)` on both
 * SDKs, so `args[0]` is then the context — not arguments. Serializing it would
 * put `http.authInfo.token` into a span attribute, so the context position is
 * established first and `args[0]` is only trusted when it is not that.
 */
export function readCallPayload(
  args: unknown[],
  facts: RequestFacts,
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the handler's own payload, whatever the caller sent; it is only serialized or classified, never read here.
): unknown | undefined {
  return facts.contextIndex === 0 ? undefined : args[0];
}
