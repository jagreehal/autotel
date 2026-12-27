import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';
import { MCP_PROTOCOL_VERSION } from '../src/app';

const packageRoot = resolve(__dirname, '..');
const TRACE_ID = '0af7651916cd43dd8448eb211c80319c';

const sessionsAnswer = z.object({
  data: z.object({
    tools: z.array(
      z.object({
        tool: z.string(),
        count: z.number(),
        errorCount: z.number(),
        resultChars: z.object({ total: z.number() }).optional(),
      }),
    ),
  }),
});

function freePort(): Promise<number> {
  return new Promise((found) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      // SAFETY: a TCP listen always reports an AddressInfo.
      const { port } = probe.address() as AddressInfo;
      probe.close(() => found(port));
    });
  });
}

/** The built server exporting to its own collector, then reading itself back. */
describe('built server: self-tracing', () => {
  let client: Client | undefined;

  beforeAll(() => {
    if (!existsSync(resolve(packageRoot, 'dist/server.js'))) {
      execFileSync('pnpm', ['build'], { cwd: packageRoot, stdio: 'inherit' });
    }
  }, 180_000);

  afterEach(() => client?.close());

  async function start(selfTrace: boolean) {
    const port = await freePort();
    const endpoint = `http://127.0.0.1:${port}`;
    const connected = new Client(
      { name: 'self-trace-tests', version: '0.0.0' },
      { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSION } } },
    );
    const transportErrors: Error[] = [];
    connected.onerror = (error) => transportErrors.push(error);
    await connected.connect(
      new StdioClientTransport({
        command: 'node',
        args: [resolve(packageRoot, 'bin/autotel-mcp')],
        env: {
          PATH: process.env.PATH ?? '',
          AUTOTEL_COLLECTOR_PORT: String(port),
          // What a coding agent exporting its own telemetry passes down.
          OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
          ...(selfTrace && { AUTOTEL_SELF_TRACE_ENDPOINT: endpoint }),
        },
        stderr: 'ignore',
      }),
    );
    client = connected;
    const call = async (
      name: string,
      meta?: Record<string, string>,
      args: Record<string, string> = {},
    ) => {
      const result = await connected.callTool({
        name,
        arguments: args,
        ...(meta && { _meta: meta }),
      });
      const [first] = result.content;
      if (first?.type !== 'text') throw new Error('expected a text answer');
      return first.text;
    };
    const tools = async () =>
      sessionsAnswer.parse(JSON.parse(await call('mcp_sessions'))).data.tools;
    return { call, tools, transportErrors };
  }

  it('records its tool calls in the caller trace, without their content', async () => {
    const { call, tools, transportErrors } = await start(true);
    await call('backend_health', {
      traceparent: `00-${TRACE_ID}-00f067aa0ba902b7-01`,
    });
    // Fails inside the tool, which answers with an error envelope.
    await call('mcp_sessions', undefined, { from: 'not a time' });
    await expect
      .poll(
        async () => (await tools()).find((t) => t.tool === 'mcp_sessions'),
        { timeout: 20_000, interval: 500 },
      )
      .toMatchObject({ errorCount: 1 });
    await expect
      .poll(
        async () => (await tools()).find((t) => t.tool === 'backend_health'),
        { timeout: 20_000, interval: 500 },
      )
      .toMatchObject({ count: 1, resultChars: { total: expect.any(Number) } });

    const result = await client!.callTool({
      name: 'get_trace',
      arguments: { traceId: TRACE_ID },
    });
    const trace = JSON.stringify(result.content);
    expect(trace).toContain('tools/call backend_health');
    expect(trace).not.toContain('gen_ai.tool.call.arguments');
    expect(trace).not.toContain('gen_ai.tool.call.result');
    // Anything but protocol on stdout would surface here.
    expect(transportErrors).toEqual([]);
  }, 40_000);

  it('stays off when only OTEL_EXPORTER_OTLP_ENDPOINT is set', async () => {
    const { call, tools } = await start(false);
    await call('backend_health');
    // Longer than the exporter's 5 s batch delay.
    await new Promise((done) => setTimeout(done, 6000));
    expect(await tools()).toEqual([]);
  }, 40_000);
});
