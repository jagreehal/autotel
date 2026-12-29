import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { instrumentMcpServer } from './server';

it.each([false, true])(
  'validates each concurrent result once when traced=%s',
  async (traced) => {
    let checks = 0;
    let release!: () => void;
    const bothChecking = new Promise<void>((resolve) => {
      release = resolve;
    });
    const plain = new McpServer({ name: 's', version: '1' });
    const check = Reflect.get(plain, 'validateToolOutput');
    Reflect.set(plain, 'validateToolOutput', async (...args: unknown[]) => {
      checks++;
      if (checks === 2) release();
      await bothChecking;
      return Reflect.apply(check, plain, args);
    });
    const server = traced ? instrumentMcpServer(plain) : plain;
    const shared = { content: [], structuredContent: { n: 3 } };
    server.registerTool(
      'count',
      {
        inputSchema: z.object({}),
        outputSchema: z.object({ n: z.number() }),
      },
      async () => shared,
    );
    const [near, far] = InMemoryTransport.createLinkedPair();
    await server.connect(far);
    const client = new Client({ name: 'c', version: '1' });
    await client.connect(near);
    try {
      const results = await Promise.all([
        client.callTool({ name: 'count', arguments: {} }),
        client.callTool({ name: 'count', arguments: {} }),
      ]);
      expect(results.every((result) => result.isError !== true)).toBe(true);
      expect(checks).toBe(2);
    } finally {
      await client.close();
      await server.close();
    }
  },
);
