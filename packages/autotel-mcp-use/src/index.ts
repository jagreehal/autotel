/**
 * autotel-mcp-use - OpenTelemetry for mcp-use servers and MCP Apps
 *
 * Runs `instrumentMcpServer` from `autotel-mcp-instrumentation` on the SDK
 * server mcp-use builds for each request, so its spans, call events and options
 * all apply.
 *
 * @packageDocumentation
 */

import { flush } from 'autotel';
import {
  instrumentMcpServer,
  type McpInstrumentationConfig,
} from 'autotel-mcp-instrumentation';
import type { MCPServer, ServerExtension } from 'mcp-use';

export type { McpInstrumentationConfig } from 'autotel-mcp-instrumentation';

const CONVERSATION_ID_LIMIT = 512;

/** ChatGPT's id for the conversation a request belongs to. */
const chatGptConversation: NonNullable<McpInstrumentationConfig['identify']> = (
  request,
) => {
  // SAFETY: every field is optional, and the id is checked below.
  const { params } = request as {
    params?: { _meta?: { 'openai/session'?: unknown } };
  };
  const id = params?._meta?.['openai/session'];
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- this is the parse: the client sends the id, so any shape can arrive.
  return typeof id === 'string'
    ? id.slice(0, CONVERSATION_ID_LIMIT)
    : undefined;
};

/**
 * Server extension that traces every tool call, resource read and prompt,
 * including a call the SDK rejects for its arguments.
 *
 * ```ts
 * const server = new MCPServer({
 *   name: 'my-app',
 *   version: '1.0.0',
 *   extensions: [mcpUseTracing()],
 * });
 * ```
 */
export function mcpUseTracing(
  config?: McpInstrumentationConfig,
): ServerExtension {
  const resolved: McpInstrumentationConfig = {
    // Groups the calls of one ChatGPT conversation; changes no tool schema.
    sessionHandles: { resolveSessionId: chatGptConversation },
    traceWholeRequest: true,
    ...config,
  };
  return {
    id: 'dev.autotel/tracing',
    setup({ mcp }) {
      // mcp-use registers on this server, not on the proxy that instrumenting
      // it returns, so the proxy's methods go on the server itself.
      const { connect, registerTool, registerResource, registerPrompt } =
        instrumentMcpServer(mcp, resolved);
      Object.assign(mcp, {
        connect,
        registerTool,
        registerResource,
        registerPrompt,
      });
    },
  };
}

/**
 * Send the last spans when the server closes, and return the server. The
 * mcp-use CLI exits the process as soon as `server.close()` resolves.
 */
export function instrumentMcpUse<T extends Pick<MCPServer, 'close'>>(
  server: T,
): T {
  const close = server.close.bind(server);
  server.close = async () => {
    try {
      await close();
    } finally {
      // Not shutdown(): a dev reload closes one server and starts another.
      await flush().catch(() => {});
    }
  };
  return server;
}
