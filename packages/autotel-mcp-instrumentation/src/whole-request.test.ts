import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SpanStatusCode, trace } from '@opentelemetry/api';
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
import { Client as ClientV1 } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport as TransportV1 } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  McpServer as McpServerV1,
  ResourceTemplate as TemplateV1,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { instrumentMcpServer } from './server';
import type { McpInstrumentationConfig } from './types';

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

const child = (name: string) => trace.getTracer('t').startSpan(name).end();

const eras = {
  v2: [McpServer, Client, InMemoryTransport, ResourceTemplate],
  v1: [McpServerV1, ClientV1, TransportV1, TemplateV1],
} as const;

async function connect(
  era: keyof typeof eras,
  traceWholeRequest = true,
  config: McpInstrumentationConfig = {},
) {
  const [Server, ClientOfEra, Transport, Template] = eras[era] as any;
  const server = instrumentMcpServer(new Server({ name: 's', version: '1' }), {
    ...config,
    traceWholeRequest,
  });
  const checked = z.string().refine(async (value) => {
    child('check');
    await new Promise((resolve) => setTimeout(resolve, 30));
    return value !== 'bad';
  });
  server.registerTool(
    'greet',
    { inputSchema: { name: checked }, annotations: { readOnlyHint: true } },
    async ({ name }: { name: string }) => {
      child('handler');
      if (name === 'throw') throw new TypeError('declined');
      return { content: [] };
    },
  );
  server.registerTool(
    'count',
    { inputSchema: {}, outputSchema: { n: z.number() } },
    async () => ({ content: [], structuredContent: { n: 'many' } }),
  );
  server.registerResource(
    'user',
    new Template('users://{id}', { list: undefined }),
    {},
    async (uri: URL) => ({ contents: [{ uri: uri.href, text: 'x' }] }),
  );
  const [near, far] = Transport.createLinkedPair();
  await server.connect(far);
  const client = new ClientOfEra({ name: 'c', version: '1' });
  await client.connect(near);
  return client;
}

const greet = (client: any, name: unknown) =>
  client.callTool({ name: 'greet', arguments: { name } });

/** The one span of the request, and the names of those below it. */
function request() {
  const spans = exporter.getFinishedSpans();
  const [span, ...others] = spans.filter(
    (s) => s.attributes['mcp.method.name'],
  );
  expect(others).toEqual([]);
  const below = spans.filter(
    (s) => s.parentSpanContext?.spanId === span!.spanContext().spanId,
  );
  // The v2 SDK may run an async check twice.
  return { span: span!, below: [...new Set(below.map((s) => s.name))] };
}

describe.each(['v2', 'v1'] as const)('traceWholeRequest (SDK %s)', (era) => {
  it('has a refused call, with the time and spans of the check', async () => {
    const client = await connect(era);
    const result = await greet(client, 'bad');

    const { span, below } = request();
    expect(result.isError).toBe(true);
    expect(span.name).toBe('tools/call greet');
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(below).toEqual(['check']);
    expect(span.duration[0] * 1000 + span.duration[1] / 1e6).toBeGreaterThan(
      25,
    );
  });

  it('has one span for a served call, with the definition of the tool', async () => {
    const client = await connect(era);
    await greet(client, 'Ada');

    const { span, below } = request();
    expect(below).toEqual(['check', 'handler']);
    expect(span.status.code).toBe(SpanStatusCode.OK);
    expect(span.attributes['mcp.tool.read_only']).toBe(true);
    expect(span.attributes).toHaveProperty(['mcp.security.manifest.digest']);
  });

  it('records what the tool threw, and leaves the answer to the SDK', async () => {
    const client = await connect(era);
    const result = await greet(client, 'throw');

    expect(result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'declined' }],
    });
    expect(request().span.attributes['error.type']).toBe('TypeError');
    expect(request().span.events).toHaveLength(1);
  });

  it('fails for an output the SDK refuses', async () => {
    const client = await connect(era);
    await client.callTool({ name: 'count', arguments: {} });

    expect(request().span.status.code).toBe(SpanStatusCode.ERROR);
  });

  it('leaves a name nobody registered off the span name', async () => {
    const client = await connect(era);
    await client.callTool({ name: 'made-up' }).catch(() => {});

    const { span } = request();
    expect(span.name).toBe('tools/call');
    expect(span.status.code).toBe(SpanStatusCode.UNSET);
  });

  it('answers as the SDK does when customAttributes throws', async () => {
    const client = await connect(era, true, {
      customAttributes: ({ args }: any) => ({ size: args.name.first.length }),
    });
    const result = await greet(client, 'bad');

    expect(result.isError).toBe(true);
    expect(request().span.name).toBe('tools/call greet');
  });

  it('finds the template a resource matches', async () => {
    const client = await connect(era);
    await client.readResource({ uri: 'users://42' });

    expect(request().span.attributes).toHaveProperty([
      'mcp.security.manifest.digest',
    ]);
  });

  it('describes the template the SDK serves, of those that match', async () => {
    const [Server, ClientOfEra, Transport, Template] = eras[era] as any;
    const server = instrumentMcpServer(
      new Server({ name: 's', version: '1' }),
      { traceWholeRequest: true },
    );
    const add = (name: string) =>
      server.registerResource(
        name,
        new Template('users://{id}', { list: undefined }),
        {},
        async (uri: URL) => ({ contents: [{ uri: uri.href, text: name }] }),
      );
    const first = add('first');
    const second = add('second');
    add('third');
    const [near, far] = Transport.createLinkedPair();
    await server.connect(far);
    const client = new ClientOfEra({ name: 'c', version: '1' });
    await client.connect(near);

    /** The template that answered, and the one the span says did. */
    const read = async () => {
      exporter.reset();
      const { contents } = await client.readResource({ uri: 'users://42' });
      return [contents[0].text, request().span.attributes['mcp.resource.uri']];
    };
    expect(await read()).toEqual(['first', 'first']);
    first.remove();
    expect(await read()).toEqual(['second', 'second']);
    // A renamed one goes to the end of the SDK's registry.
    second.update({ name: 'renamed' });
    expect(await read()).toEqual(['third', 'third']);
  });

  it('is off by default: the span starts with the handler', async () => {
    const client = await connect(era, false);
    await greet(client, 'bad');
    expect(
      exporter
        .getFinishedSpans()
        .filter((s) => s.attributes['mcp.method.name']),
    ).toEqual([]);
  });
});
