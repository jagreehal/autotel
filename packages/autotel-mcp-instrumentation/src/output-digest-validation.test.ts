import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { instrumentMcpServer } from './server.js';

it.each([false, true])(
  'preserves output validation when manifest assessment is enabled: %s',
  async (enabled) => {
    let fieldType: z.ZodType = z.number();
    const nested = z.object({
      get field() {
        return fieldType;
      },
    });
    const outputSchema = z.object({
      value: z.preprocess((value) => {
        fieldType = z.string();
        return value;
      }, nested),
    });
    const info = { name: 'output-digest-validation', version: '1' };
    const raw = new McpServer(info);
    const server = enabled
      ? instrumentMcpServer(raw, { validateToolBudgets: true })
      : raw;
    server.registerTool('check', { outputSchema }, async () => ({
      content: [],
      structuredContent: { value: { field: 'ok' } },
    }));
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client(info);
    await raw.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const result = await client.callTool({ name: 'check' });
      expect(result.structuredContent).toEqual({ value: { field: 'ok' } });
    } finally {
      await client.close();
      await raw.close();
    }
  },
);
