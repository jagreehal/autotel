import { setTimeout } from 'node:timers/promises';
import type { McpServer } from '@modelcontextprotocol/server';
import { init, shutdown } from 'autotel';
import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';
import type { AppConfig } from './config';
import { VERSION } from './version';

/**
 * Trace this server's own tool calls to `endpoint`. Returns the wrapper
 * `createApp` puts around each server it builds. Arguments and results are
 * never recorded, only their sizes: they hold the telemetry being read.
 */
export function startSelfTrace(
  endpoint: string,
  transport: AppConfig['transport'],
): (server: McpServer) => McpServer {
  init({
    service: 'autotel-mcp',
    version: VERSION,
    endpoint,
    sampling: 'development',
    // Stdout carries the protocol on stdio, so nothing may print there.
    debug: false,
  });
  return (server) =>
    instrumentMcpServer(server, {
      networkTransport: transport === 'stdio' ? 'pipe' : 'tcp',
    });
}

/** Send what is still queued, waiting at most 2 s for the endpoint. */
export async function stopSelfTrace(): Promise<void> {
  await Promise.race([shutdown(), setTimeout(2000)]);
}
