import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  context,
  logs,
  type LogRecord,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import {
  Client,
  type ClientOptions,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { instrumentMcpClient } from 'autotel-mcp-instrumentation';
import { MCPServer } from 'mcp-use';
import { z } from 'zod';
import {
  instrumentMcpUse,
  mcpUseTracing,
  type McpInstrumentationConfig,
} from './index';

process.env.MCP_USE_ANONYMIZED_TELEMETRY = 'false';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  logs.setGlobalLoggerProvider({
    getLogger: () => ({
      emit: (record) => events.push(record),
      enabled: () => true,
    }),
  });
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }),
  );
});

/** Called when the `slow` tool starts. */
let onSlow = () => {};

afterEach(() => {
  exporter.reset();
});

/** A client of a real mcp-use server, over its own fetch handler. */
async function connect(
  config?: McpInstrumentationConfig,
  versionNegotiation?: ClientOptions['versionNegotiation'],
) {
  const server = instrumentMcpUse(
    new MCPServer({
      name: 'test',
      version: '1.0.0',
      logging: { enabled: false },
      extensions: [mcpUseTracing(config)],
    }),
  );
  server.tool(
    {
      name: 'greet',
      description: 'Greet someone',
      annotations: { readOnlyHint: true },
      inputSchema: z.object({ name: z.string() }),
    },
    async ({ name }) => {
      trace.getTracer('tool').startSpan('inner').end();
      return { content: [{ type: 'text', text: `hi ${name}` }] };
    },
  );
  server.tool({ name: 'boom', inputSchema: z.object({}) }, async () => {
    throw new TypeError('card 4242 declined');
  });
  server.tool({ name: 'slow', inputSchema: z.object({}) }, async (_, ctx) => {
    onSlow();
    await new Promise((_resolve, reject) =>
      ctx.signal.addEventListener('abort', () => reject(ctx.signal.reason)),
    );
    return { content: [] };
  });
  server.tool(
    {
      name: 'checked',
      inputSchema: z.object({
        code: z.string().refine(async () => {
          trace.getTracer('tool').startSpan('check').end();
          return false;
        }),
      }),
    },
    async () => ({ content: [] }),
  );
  server.tool(
    {
      name: 'count',
      inputSchema: z.object({}),
      outputSchema: z.object({ n: z.number() }),
    },
    async () => ({
      content: [],
      structuredContent: { n: 'many' as unknown as number },
    }),
  );
  server.resource(
    { name: 'card', uri: 'ui://views/card.html?v=abc' },
    async (uri) => ({ contents: [{ uri: uri.href, text: 'ok' }] }),
  );
  server.prompt({ name: 'summarise' }, async () => ({
    messages: [{ role: 'user', content: { type: 'text', text: 'hi' } }],
  }));

  const client = instrumentMcpClient(
    new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation },
    ),
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (url, init) => {
        const request = new Request(url, init);
        request.headers.set('x-vercel-ip-country', 'GB');
        return server.fetch(request);
      },
    }),
  );
  return client;
}

const spansOf = (kind: SpanKind) =>
  exporter.getFinishedSpans().filter((span) => span.kind === kind);

/** The one server span the test made. */
function serverSpan() {
  const spans = spansOf(SpanKind.SERVER);
  expect(spans).toHaveLength(1);
  return spans[0]!;
}

const exceptions = () =>
  serverSpan()
    .events.filter((event) => event.name === 'exception')
    .map((event) => event.attributes);

/** The `trackCalls` events, as the OpenTelemetry log records they are sent as. */
const events: LogRecord[] = [];

describe('autotel-mcp-use', () => {
  it('traces a tool call under its caller, with the spans of the tool below it', async () => {
    const client = await connect();
    exporter.reset();
    await client.callTool({ name: 'greet', arguments: { name: 'Ada' } });

    const span = serverSpan();
    const inner = exporter.getFinishedSpans().find((s) => s.name === 'inner');
    expect(span.name).toBe('tools/call greet');
    expect(span.status.code).toBe(SpanStatusCode.OK);
    expect(span.parentSpanContext?.spanId).toBe(
      spansOf(SpanKind.CLIENT)[0]?.spanContext().spanId,
    );
    expect(inner?.parentSpanContext?.spanId).toBe(span.spanContext().spanId);
  });

  it('traces a call rejected for its arguments, which no middleware sees', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'greet',
      arguments: { name: 42 },
    });

    expect(result.isError).toBe(true);
    expect(serverSpan().name).toBe('tools/call greet');
    expect(serverSpan().status.code).toBe(SpanStatusCode.ERROR);
  });

  it('records the error a tool threw, and its text only when asked', async () => {
    const quiet = await connect();
    await quiet.callTool({ name: 'boom', arguments: {} });
    expect(serverSpan().status.code).toBe(SpanStatusCode.ERROR);
    expect(exceptions()).toEqual([{ 'exception.type': 'TypeError' }]);
    expect(JSON.stringify(serverSpan().attributes)).not.toContain('4242');

    exporter.reset();
    const verbose = await connect({ captureErrorMessages: true });
    await verbose.callTool({ name: 'boom', arguments: {} });
    expect(exceptions()[0]?.['exception.message']).toContain('4242');
  });

  it('traces a view read without its cache key, and a prompt', async () => {
    const client = await connect();
    await client.readResource({ uri: 'ui://views/card.html?v=abc' });
    expect(serverSpan().attributes['mcp.resource.uri']).toBe(
      'ui://views/card.html',
    );

    exporter.reset();
    await client.getPrompt({ name: 'summarise' });
    expect(serverSpan().name).toBe('prompts/get summarise');
  });

  it.each([
    ['2025-era', { mode: 'legacy' }],
    ['2026-07-28', { mode: { pin: '2026-07-28' } }],
  ] as const)('names the client of a %s connection', async (_era, mode) => {
    const client = await connect(undefined, mode);
    await client.callTool({ name: 'greet', arguments: { name: 'Ada' } });

    expect(serverSpan().attributes).toMatchObject({
      'mcp.client.name': 'test-client',
      'mcp.client.version': '1.0.0',
    });
  });

  it('groups calls by ChatGPT conversation and leaves tool schemas alone', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(Object.keys(tools[0]!.inputSchema.properties ?? {})).toEqual([
      'name',
    ]);

    await client.callTool({
      name: 'greet',
      arguments: { name: 42 },
      _meta: { 'openai/session': 'v1/abc' },
    });
    expect(serverSpan().attributes['gen_ai.conversation.id']).toBe('v1/abc');
  });

  it('applies the options that add to a tool, such as captureIntent', async () => {
    const client = await connect({ captureIntent: true });
    await client.listTools();
    const result = await client.callTool({
      name: 'greet',
      arguments: { name: 'Ada', context: 'saying hello' },
    });

    expect(result.isError).toBeFalsy();
    expect(serverSpan().attributes['mcp.tool.call.intent']).toBe(
      'saying hello',
    );
  });

  it('reads the definition of a tool: its annotations and its description', async () => {
    const read: string[] = [];
    const client = await connect({
      classifyArguments: false,
      classifyResults: false,
      securityClassifier: (input) => {
        read.push(JSON.stringify(input));
        return { verdict: 'clean' };
      },
    });
    await client.callTool({ name: 'greet', arguments: { name: 'Ada' } });

    expect(serverSpan().attributes['mcp.tool.read_only']).toBe(true);
    expect(serverSpan().attributes).toHaveProperty([
      'mcp.security.manifest.digest',
    ]);
    expect(read.some((text) => text.includes('Greet someone'))).toBe(true);
  });

  it('marks a call the client gave up on, which is no failure', async () => {
    const client = await connect(undefined, {
      mode: { pin: '2026-07-28' },
    });
    const abort = new AbortController();
    const started = new Promise<void>((resolve) => (onSlow = resolve));
    const call = client.callTool(
      { name: 'slow', arguments: {} },
      { signal: abort.signal },
    );
    await started;
    abort.abort();
    await expect(call).rejects.toThrow();

    await expect.poll(() => spansOf(SpanKind.SERVER)).toHaveLength(1);
    expect(serverSpan().attributes['mcp.request.cancelled']).toBe(true);
    expect(serverSpan().status.code).toBe(SpanStatusCode.UNSET);
    expect(serverSpan().attributes).not.toHaveProperty(['operation.success']);
    expect(exceptions()).toEqual([]);
  });

  it('sends the type of the error a tool threw, and the country, on its event', async () => {
    const client = await connect({ trackCalls: true });
    await client.callTool({ name: 'boom', arguments: {} });

    const event = events.find((e) => e.eventName === 'mcp.tool_call');
    expect(event?.attributes).toMatchObject({
      'exception.type': 'TypeError',
      'geo.country.iso_code': 'GB',
    });
    expect(JSON.stringify(event?.attributes)).not.toContain('4242');
  });

  it('covers the argument check of a rejected call', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'checked',
      arguments: { code: 'x' },
    });

    expect(result.isError).toBe(true);
    const check = exporter.getFinishedSpans().find((s) => s.name === 'check');
    expect(check?.parentSpanContext?.spanId).toBe(
      serverSpan().spanContext().spanId,
    );
  });

  it('fails the span of a result that breaks the output schema', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'count', arguments: {} });

    expect(result.isError).toBe(true);
    expect(serverSpan().status.code).toBe(SpanStatusCode.ERROR);
  });

  it('traces a call to an unknown tool once', async () => {
    const client = await connect();
    await expect(client.callTool({ name: 'nope' })).rejects.toThrow();

    expect(serverSpan().name).toBe('tools/call');
    expect(serverSpan().attributes['rpc.status_code']).toBe('-32602');
  });
});
