import { MCP_SEMCONV } from './semantic-conventions.js';
import { asNumber, readProperty } from './values.js';

/**
 * The name to record for a failed MCP operation.
 *
 * A tool handler can reject with anything, so asking the value what it is beats
 * asserting it into an Error it may never have been.
 */
export function errorName(cause: unknown): string {
  if (!(cause instanceof Error)) return 'Error';
  // A subclass that never sets `name` inherits 'Error'; its class names it.
  const named = cause.name !== 'Error' || Object.hasOwn(cause, 'name');
  return (named && cause.name) || cause.constructor.name || 'Error';
}

/** A JSON-RPC error code carried on a failure, read off both SDKs' protocol errors. */
function jsonRpcCode(cause: unknown): number | undefined {
  const code = asNumber(readProperty(cause, 'code'));
  // JSON-RPC error codes are negative; the 2025-era HTTP transport puts a
  // positive HTTP status in `code`, so a positive application code reads as
  // an HTTP status.
  return code !== undefined && Number.isInteger(code) && code < 0
    ? code
    : undefined;
}

/** `rpc.status_code`: the JSON-RPC error code of a failed request, as text. */
export function rpcStatusCode(cause: unknown): string | undefined {
  const code = jsonRpcCode(cause);
  return code === undefined ? undefined : String(code);
}

/**
 * Codes a server answers when the caller sent a request it could not serve.
 * Server telemetry records them on `rpc.status_code` and not as failures.
 */
const CALLER_ERROR_CODES = new Set([
  -32_700, -32_600, -32_601, -32_602, -32_002,
]);

/** Whether a server-side failure is the caller's request, not the server's fault. */
export function isCallerError(cause: unknown): boolean {
  const code = jsonRpcCode(cause);
  return code !== undefined && CALLER_ERROR_CODES.has(code);
}

/** The HTTP status of a failed MCP HTTP exchange: `code` on the 2025-era SDK, `status` on 2026-07-28's. */
function httpStatus(cause: unknown): string | undefined {
  const status =
    asNumber(readProperty(cause, 'code')) ??
    asNumber(readProperty(cause, 'status'));
  return status !== undefined && status >= 100 && status < 600
    ? String(status)
    : undefined;
}

/** `error.type` on the server: the JSON-RPC error code, else the error's name. */
export function errorType(cause: unknown): string {
  return rpcStatusCode(cause) ?? errorName(cause);
}

/**
 * `error.type` on the client: the JSON-RPC error code, else the HTTP status
 * of a response that ended the call without one, else the error's name.
 */
function clientErrorType(cause: unknown): string {
  return rpcStatusCode(cause) ?? httpStatus(cause) ?? errorName(cause);
}

/**
 * `rpc.status_code` when the failure carries one, and `error.type` unless the
 * code says the caller sent a request the server could not serve.
 */
export function serverFailureAttributes(cause: unknown) {
  const statusCode = rpcStatusCode(cause);
  return {
    ...(!isCallerError(cause) && {
      [MCP_SEMCONV.ERROR_TYPE]: errorType(cause),
    }),
    ...(statusCode && { [MCP_SEMCONV.RPC_STATUS_CODE]: statusCode }),
  };
}

/** `error.type` and, when the response carried one, `rpc.status_code` for a failed client call. */
export function clientFailureAttributes(cause: unknown) {
  const statusCode = rpcStatusCode(cause);
  return {
    [MCP_SEMCONV.ERROR_TYPE]: clientErrorType(cause),
    ...(statusCode && { [MCP_SEMCONV.RPC_STATUS_CODE]: statusCode }),
  };
}
