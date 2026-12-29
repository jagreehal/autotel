import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { Client as ClientV1 } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport as TransportV1 } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer as McpServerV1 } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { instrumentMcpServer } from './server';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  // Replaces the provider of test-setup.ts, which exports nothing.
  trace.disable();
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }),
  );
});

afterEach(() => exporter.reset());

const eras = {
  v2: [McpServer, Client, InMemoryTransport],
  v1: [McpServerV1, ClientV1, TransportV1],
} as const;

/** Calls a tool that promises `{ n: number }` and returns `n`. */
async function answer(era: keyof typeof eras, n: unknown, traced: boolean) {
  const [Server, ClientOfEra, Transport] = eras[era] as any;
  const plain = new Server({ name: 's', version: '1' });
  const server = traced ? instrumentMcpServer(plain) : plain;
  server.registerTool(
    'count',
    { inputSchema: {}, outputSchema: { n: z.number() } },
    async () => ({ content: [], structuredContent: { n } }),
  );
  const [near, far] = Transport.createLinkedPair();
  await server.connect(far);
  const client = new ClientOfEra({ name: 'c', version: '1' });
  await client.connect(near);
  return await client.callTool({ name: 'count', arguments: {} });
}

describe.each(['v2', 'v1'] as const)('a tool output check (SDK %s)', (era) => {
  it('fails the span when the SDK refuses the result, and answers the same', async () => {
    const result = await answer(era, 'many', true);

    const [span] = exporter.getFinishedSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes['error.type']).toBe('OutputValidationError');
    expect(result.isError).toBe(true);
    expect(result).toEqual(await answer(era, 'many', false));
  });

  it('leaves a valid result alone', async () => {
    const result = await answer(era, 3, true);

    expect(exporter.getFinishedSpans()[0]?.status.code).toBe(SpanStatusCode.OK);
    expect(result.structuredContent).toEqual({ n: 3 });
  });
});
