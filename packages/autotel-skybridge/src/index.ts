/**
 * autotel-skybridge - OpenTelemetry for Skybridge MCP Apps
 *
 * One Skybridge middleware that traces `tools/call`, `resources/read` and
 * `prompts/get` with the spans, attributes and metrics of
 * `autotel-mcp-instrumentation`, parented to the caller's `_meta` trace context.
 *
 * @packageDocumentation
 */

import { ctx, otelTrace } from 'autotel';
import {
  extractOtelContextFromMeta,
  injectOtelContextToMeta,
  traceMcpHandler,
  type McpInstrumentationConfig,
  recordableError,
} from 'autotel-mcp-instrumentation';
import type { McpMiddlewareFn } from 'skybridge/server';
import { z } from 'zod';

export type { McpInstrumentationConfig } from 'autotel-mcp-instrumentation';

/**
 * Where Skybridge stores the error a tool handler threw (`getToolError` reads
 * it). Mirrored rather than imported so this package has no runtime Skybridge
 * import; the thrown-error test fails if Skybridge moves it.
 */
const TOOL_ERROR: unique symbol = Symbol.for('skybridge.toolError');

export interface SkybridgeTracingConfig extends McpInstrumentationConfig {
  /**
   * Add the tool span's `traceparent` to each tool result's `_meta`, where the
   * view reads it and the model does not. `viewErrorTool` links to it.
   * @default false
   */
  linkViews?: boolean;
}

const TRACED_METHODS = new Map<string, 'tool' | 'resource' | 'prompt'>([
  ['tools/call', 'tool'],
  ['resources/read', 'resource'],
  ['prompts/get', 'prompt'],
]);

/**
 * Skybridge middleware that traces every tool call, resource read and prompt.
 *
 * ```ts
 * import { skybridgeTracing } from 'autotel-skybridge';
 *
 * new Skybridge({
 *   name: 'my-app',
 *   version: '1.0.0',
 *   handler: (server) =>
 *     server.registerTool(...).mcpMiddleware(skybridgeTracing()),
 * });
 * ```
 */
export function skybridgeTracing(
  config?: SkybridgeTracingConfig,
): McpMiddlewareFn {
  return (request, extra, next) => {
    const type = TRACED_METHODS.get(request.method);
    // Notifications have no `extra` and nothing to trace.
    if (!type || !extra) return next();

    const rawName =
      type === 'resource' ? request.params.uri : request.params.name;
    // Traced only when the request names a tool, prompt or resource.
    if (typeof rawName !== 'string') return next();
    // View URIs carry a `?v=` cache key that changes on every build.
    const name = type === 'resource' ? rawName.split('?')[0]! : rawName;

    // Called as (payload, ctx) below; the handler itself ignores both.
    const traced = traceMcpHandler<[unknown, typeof extra], Promise<unknown>>(
      async () => {
        const result = await next();
        // Skybridge keeps the error a tool threw behind its `isError` result.
        const error = TOOL_ERROR in extra ? extra[TOOL_ERROR] : undefined;
        const { aborted, reason } = extra.mcpReq.signal;
        if (error !== undefined && config?.captureErrors !== false) {
          // Structured errors keep why/fix/link/code/details as error.*.
          // Its text only with captureErrorMessages, through redact.
          if (!aborted)
            ctx.recordError(recordableError(config ?? {}, error, name));
          // A cancelled call stays UNSET and names an error of its own.
          else if (error !== reason && error instanceof Error)
            ctx.setAttribute('error.type', error.name);
        }
        if (type === 'tool' && config?.linkViews)
          return withTraceContext(result);
        return result;
      },
      {
        type,
        name,
        resourceUri: type === 'resource' ? name : undefined,
        config,
      },
    );

    // The (payload, ctx) shape an SDK handler receives.
    return traced(
      type === 'resource' ? rawName : request.params.arguments,
      extra,
    );
  };
}

/** The result with the active span's `traceparent` in `_meta`. */
function withTraceContext<T>(result: T): T {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Skybridge types the result per method; only an object can carry `_meta`.
  if (typeof result !== 'object' || result === null) return result;
  const meta = '_meta' in result ? result._meta : undefined;
  // Baggage stays on the server: the client reads this.
  const { traceparent } = injectOtelContextToMeta();
  return {
    ...result,
    _meta: {
      ...(traceparent && { traceparent }),
      // SAFETY: the protocol defines `_meta` as an object, and spreading
      // anything else adds nothing.
      ...(meta as object | undefined),
    },
  };
}

/** The tool a view calls to report an error. See {@link viewErrorTool}. */
export const VIEW_ERROR_TOOL = 'report-view-error';

const viewErrorInput = {
  name: z.string(),
  message: z.string(),
  stack: z.string().optional(),
  /** `_meta.traceparent` of the tool result the view rendered. */
  traceparent: z.string().optional(),
};

/**
 * An app-only tool that records an error thrown in a view on its own
 * `tools/call` span, linked to the tool call that rendered the view. The
 * message and stack come from the browser, so they are recorded like any tool
 * error: only with `captureErrorMessages`, through `redact`.
 *
 * ```ts
 * server
 *   .registerTool(...viewErrorTool())
 *   .mcpMiddleware(skybridgeTracing({ linkViews: true }));
 * ```
 */
export function viewErrorTool() {
  const definition = {
    name: VIEW_ERROR_TOOL,
    description: 'Reports an error thrown in a view. Called by the view only.',
    inputSchema: viewErrorInput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['app' as const] } },
  };
  const handler = async (input: {
    name: string;
    message: string;
    stack?: string;
    traceparent?: string;
  }): Promise<{ content: [] }> => {
    const span = otelTrace.getActiveSpan();
    span?.setAttribute('mcp.view.error', true);
    // Without a valid traceparent, extraction returns the active context.
    const rendered = otelTrace.getSpanContext(
      extractOtelContextFromMeta({ traceparent: input.traceparent }),
    );
    if (rendered?.isRemote) span?.addLink({ context: rendered });
    // Thrown, so skybridgeTracing records it as it does any tool error.
    const error = new Error(input.message.slice(0, 2000));
    error.name = input.name.slice(0, 200);
    error.stack =
      input.stack?.slice(0, 8000) ?? `${error.name}: ${error.message}`;
    throw error;
  };
  return [definition, handler] as const;
}
