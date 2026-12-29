import { beforeAll, expect, it } from 'vitest';
import { trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { Client } from '@modelcontextprotocol/client';
import {
  InMemoryTransport,
  McpServer,
  ResourceTemplate,
} from '@modelcontextprotocol/server';
import { instrumentMcpServer } from './server';

const exporter = new InMemorySpanExporter();
beforeAll(() => {
  trace.disable();
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }),
  );
});

it.each([false, true])(
  'attributes a resource read to the template the SDK serves (whole request: %s)',
  async (traceWholeRequest) => {
    const server = instrumentMcpServer(
      new McpServer({ name: 's', version: '1' }),
      { traceWholeRequest },
    );
    server.registerResource(
      'first',
      new ResourceTemplate('items://{id}', { list: undefined }),
      { description: 'First provider' },
      async (uri) => ({ contents: [{ uri: uri.href, text: 'first' }] }),
    );
    server.registerResource(
      'second',
      new ResourceTemplate('items://{slug}', { list: undefined }),
      { description: 'Second provider' },
      async (uri) => ({ contents: [{ uri: uri.href, text: 'second' }] }),
    );
    const [near, far] = InMemoryTransport.createLinkedPair();
    await server.connect(far);
    const client = new Client({ name: 'c', version: '1' });
    await client.connect(near);
    try {
      exporter.reset();
      const result = await client.readResource({ uri: 'items://42' });
      expect(result.contents[0]).toMatchObject({ text: 'first' });
      const span = exporter
        .getFinishedSpans()
        .find((s) => s.attributes['mcp.method.name'] === 'resources/read');
      expect(span?.attributes['mcp.resource.uri']).toBe('first');
    } finally {
      await client.close();
      await server.close();
    }
  },
);
