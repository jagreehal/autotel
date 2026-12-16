/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-object-parameters, anti-slop/no-chained-type-assertions, anti-slop/require-safety-comment-for-type-assertion -- Calls the SDK's installed handlers with the contexts it builds, and feeds tools results the types forbid. */
/**
 * `trackCalls` where the SDK, the client or the host does something unusual:
 * what must stay off the event, how an odd call is counted, when it is sent.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trace as otel } from '@opentelemetry/api';
import { init, shutdown, track } from 'autotel';
import type {
  EventAttributes,
  EventSubscriber,
} from 'autotel/event-subscriber';
import {
  createMcpHandler,
  InMemoryTransport,
  McpServer,
  Server,
} from '@modelcontextprotocol/server';
import { Client } from '@modelcontextprotocol/client';
import { z } from 'zod';
import { McpServer as McpServerV1 } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client as ClientV1 } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport as InMemoryTransportV1 } from '@modelcontextprotocol/sdk/inMemory.js';
import { instrumentMcpServer, traceMcpHandler } from './server';

type Tracked = { name: string; attributes: EventAttributes };

function start(): Tracked[] {
  const events: Tracked[] = [];
  const subscriber: EventSubscriber = {
    name: 'test',
    trackEvent: async (name, attributes) => {
      events.push({ name, attributes: { ...attributes } });
    },
    trackFunnelStep: async () => {},
    trackOutcome: async () => {},
    trackValue: async () => {},
  };
  init({ service: 'test', subscribers: [subscriber], spanProcessors: [] });
  return events;
}

async function connected(
  server: { connect: (transport: InMemoryTransport) => Promise<void> },
  client = new Client({ name: 'claude-code', version: '9.0.0' }),
) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  return client;
}

const mcpServer = () => new McpServer({ name: 'orders', version: '2.1.0' });
const last = (events: Tracked[]) => events.at(-1)!;

/** A low-level server whose one tool is `find`. */
function lowLevel() {
  const server = new Server(
    { name: 'low', version: '1.0.0' },
    { capabilities: { tools: {}, resources: {} } },
  );
  server.setRequestHandler('tools/list', async () => ({
    tools: [
      {
        name: 'find',
        description: 'Find',
        inputSchema: {
          type: 'object' as const,
          properties: { q: { type: 'string' } },
        },
      },
    ],
  }));
  server.setRequestHandler('tools/call', async (request) => {
    if (request.params.name !== 'find')
      throw new Error(`Unknown tool: ${request.params.name}`);
    return { content: [] };
  });
  server.setRequestHandler('resources/read', async (request) => ({
    contents: [{ uri: request.params.uri, text: 'x' }],
  }));
  return server;
}

afterEach(async () => {
  vi.useRealTimers();
  await shutdown();
});

const ask = {
  resultType: 'input_required' as const,
  inputRequests: {
    ok: {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Sure?',
        requestedSchema: { type: 'object', properties: {} },
      },
    },
  },
};

/** What was delivered by the time a call inside an HTTP server span answered. */
async function deliveredUnderHttpSpan(trackCalls: boolean, _meta: object) {
  const events = start();
  const save = traceMcpHandler(
    async (_args: object, _extra: object) => {
      track('order.saved', {});
      return { content: [] };
    },
    { type: 'tool', name: 'save', config: { trackCalls } },
  );
  // As @opentelemetry/instrumentation-http does: a local parent that is not
  // autotel's trace(), so nothing flushes when it ends.
  await otel.getTracer('http').startActiveSpan('POST /mcp', async (span) => {
    await save({}, { requestId: 1, _meta });
    span.end();
  });
  return events.map((e) => e.name);
}

describe('trackCalls cases', () => {
  it('counts a call that paused and then finished (2025-era client) as finished', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
    server.registerTool('ask', {}, async (ctx: any) =>
      ctx.mcpReq.inputResponses
        ? { content: [{ type: 'text' as const, text: 'done' }] }
        : {
            resultType: 'input_required' as const,
            inputRequests: {
              ok: {
                method: 'elicitation/create',
                params: {
                  mode: 'form',
                  message: 'Sure?',
                  requestedSchema: { type: 'object', properties: {} },
                },
              },
            },
          },
    );
    const client = new Client(
      { name: 'claude-code', version: '9.0.0' },
      { capabilities: { elicitation: { form: {} } } },
    );
    client.setRequestHandler('elicitation/create', async () => ({
      action: 'accept' as const,
      content: {},
    }));
    await connected(server, client);
    const result = await client.callTool({ name: 'ask', arguments: {} });
    expect(JSON.stringify(result)).toContain('done');
    expect(last(events).name).toBe('mcp.tool_call');
    expect(last(events).attributes).not.toHaveProperty('mcp.input_required');
  });

  it('sends what the user answered on a 2026-07-28 retry', async () => {
    const events = start();
    const server = mcpServer();
    instrumentMcpServer(server, { trackCalls: true }).registerTool(
      'ask',
      {},
      async () => ({ content: [] }),
    );
    // The SDK lifts inputResponses off the params, onto the context.
    const { _requestHandlers: handlers } = server.server as unknown as {
      _requestHandlers: Map<
        string,
        (request: unknown, ctx: unknown) => unknown
      >;
    };
    await handlers.get('tools/call')!(
      { method: 'tools/call', params: { name: 'ask', arguments: {} } },
      {
        mcpReq: {
          id: 1,
          _meta: {},
          envelope: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          },
          inputResponses: { ok: { action: 'accept', content: {} } },
          requestState: () => {},
        },
      },
    );
    expect(last(events).attributes['mcp.input.responses']).toBe(
      '{"ok":{"action":"accept"}}',
    );
  });

  it('keeps injected parameters off a low-level server event after a listing', async () => {
    const events = start();
    const client = await connected(
      instrumentMcpServer(lowLevel(), {
        trackCalls: { content: true },
        sessionHandles: true,
        captureIntent: true,
        redact: () => '[masked]',
      }),
    );
    await client.listTools();
    await client.callTool({
      name: 'find',
      arguments: {
        q: 'a',
        session_id: 'start',
        context: 'for jag@example.com',
      },
    });
    const { attributes } = last(events);
    expect.soft(attributes['mcp.tool.arguments.names']).toEqual(['q']);
    expect.soft(attributes['gen_ai.tool.call.arguments']).toBe('{"q":"a"}');
  });

  it('keeps an intent injected under another name off the arguments', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: { content: true },
      captureIntent: { argument: 'purpose' },
      redact: () => '[masked]',
    });
    server.registerTool(
      'find',
      { inputSchema: z.object({ q: z.string() }) },
      async () => ({ content: [] }),
    );
    const client = await connected(server);
    await client.listTools();
    await client.callTool({
      name: 'find',
      arguments: { q: 'a', purpose: 'for jag@example.com' },
    });
    expect(last(events).attributes['mcp.tool.call.intent']).toBe('[masked]');
    expect(last(events).attributes['gen_ai.tool.call.arguments']).toBe(
      '{"q":"a"}',
    );
  });

  it('never sends the failure text that redact masked', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: { content: true },
      redact: (text) => text.replace('jag@example.com', '***'),
    });
    server.registerTool('find', {}, async () => {
      throw new TypeError('no row for jag@example.com');
    });
    const client = await connected(server);
    await client.callTool({ name: 'find', arguments: {} });
    expect(last(events).attributes['exception.message']).toBe('no row for ***');
    expect(JSON.stringify(last(events))).not.toContain('jag@example.com');
  });

  it('describes a result the SDK refused by the refusal, not by the result', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: { content: true },
    });
    server.registerTool(
      'find',
      { outputSchema: z.object({ n: z.number() }) },
      async () => ({
        content: [{ type: 'text' as const, text: 'all good' }],
        structuredContent: { n: 'x' },
      }),
    );
    const client = await connected(server);
    const result = await client.callTool({ name: 'find', arguments: {} });
    expect(JSON.stringify(result)).toContain('Output validation error');
    expect(last(events).attributes['exception.message']).toContain(
      'Output validation error',
    );
  });

  it('strips credentials from a resource URI on a low-level server', async () => {
    const events = start();
    const client = await connected(
      instrumentMcpServer(lowLevel(), { trackCalls: true }),
    );
    await client.readResource({ uri: 'https://user:pass@host/a?token=abc' });
    expect(last(events).attributes['mcp.resource.uri']).toBe('https://host/a');
  });

  it('names an unknown tool refused with a plain error', async () => {
    const events = start();
    const client = await connected(
      instrumentMcpServer(lowLevel(), { trackCalls: true }),
    );
    await client.listTools();
    await client.callTool({ name: 'made-up', arguments: {} }).catch(() => {});
    expect(last(events).name).toBe('mcp.unknown_tool');
  });

  it('keeps the original message off the stack when the message was shortened', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
    server.registerTool('find', {}, async () => {
      const error = new Error('Query failed: no row for jag@example.com');
      // A stack is written when first read, as a logger does, and then kept.
      expect(error.stack).toContain('jag@example.com');
      error.message = 'Query failed';
      throw error;
    });
    const client = await connected(server);
    await client.callTool({ name: 'find', arguments: {} });
    expect(JSON.stringify(last(events))).not.toContain('jag@example.com');
  });

  it('marks a get_more_tools call that gave no reason as a missing tool', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: true,
      reportMissingTools: true,
    });
    server.registerTool('find', {}, async () => ({ content: [] }));
    const client = await connected(server);
    await client.callTool({ name: 'get_more_tools', arguments: {} });
    expect(last(events).attributes).toHaveProperty(
      'mcp.missing_tool.description',
    );
  });

  it('does not hold answers back when calls outrun the event rate limit', async () => {
    // With time standing still the limit never allows more than its burst.
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const events = start();
    const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
    server.registerTool('find', {}, async () => ({ content: [] }));
    const client = await connected(server);
    await Promise.all(
      Array.from({ length: 300 }, () =>
        client.callTool({ name: 'find', arguments: {} }),
      ),
    );
    expect(events).toHaveLength(200);
  }, 20_000);

  it('reports a call as failed, not paused, when the client cannot be asked', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
    server.registerTool('ask', {}, async () => ask as never);
    // A 2025-era client that did not declare elicitation.
    const client = await connected(server);
    const result = await client.callTool({ name: 'ask', arguments: {} });
    expect(result.isError).toBe(true);
    expect(last(events).attributes['mcp.call.is_error']).toBe(true);
    expect(last(events).attributes).not.toHaveProperty('mcp.input_required');
  });

  it('counts a call to a tool that was listed and then removed as unknown', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
    server.registerTool('keep', {}, async () => ({ content: [] }));
    const old = server.registerTool('old', {}, async () => ({ content: [] }));
    const client = await connected(server);
    await client.listTools();
    old.remove();
    await client.callTool({ name: 'old', arguments: {} }).catch(() => {});
    expect(last(events).name).toBe('mcp.unknown_tool');
  });

  it('names an unknown tool on a low-level server that has listed nothing', async () => {
    const events = start();
    // As on 2026-07-28 HTTP, where each request gets its own server.
    const client = await connected(
      instrumentMcpServer(lowLevel(), { trackCalls: true }),
    );
    await client.callTool({ name: 'made-up', arguments: {} }).catch(() => {});
    expect(last(events).name).toBe('mcp.unknown_tool');
  });

  it('keeps the user of a v1 handshake that identify answered at once', async () => {
    const events = start();
    const server = instrumentMcpServer(
      new McpServerV1({ name: 'orders', version: '1.0.0' }),
      { trackCalls: true, identify: () => 'user-1' },
    );
    const [clientSide, serverSide] = InMemoryTransportV1.createLinkedPair();
    await server.connect(serverSide);
    await new ClientV1({ name: 'c', version: '1.0.0' }).connect(clientSide);
    expect(last(events).name).toBe('mcp.initialize');
    expect(last(events).attributes.userId).toBe('user-1');
  });

  it('names the client on a later stateless 2025-era request to createMcpHandler', async () => {
    const events = start();
    const handler = createMcpHandler(() => {
      const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
      server.registerTool('find', {}, async () => ({ content: [] }));
      return server;
    });
    const send = (id: number, method: string, params: object, session = {}) =>
      handler.fetch(
        new Request('http://x/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...session,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        }),
      );
    const hello = await send(1, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'claude-code', version: '9.0.0' },
    });
    await hello.text();
    const id = hello.headers.get('mcp-session-id')!;
    expect(id).toMatch(/^mcpci1\./);
    const answer = await send(
      2,
      'tools/call',
      { name: 'find', arguments: {} },
      { 'mcp-session-id': id, 'mcp-protocol-version': '2025-06-18' },
    );
    await answer.text();
    expect(last(events).name).toBe('mcp.tool_call');
    expect(last(events).attributes['mcp.client.name']).toBe('claude-code');
  });

  it('trackCalls keeps delivering what the handler tracked behind HTTP instrumentation', async () => {
    const remote = {
      traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    };
    expect(await deliveredUnderHttpSpan(false, remote)).toContain(
      'order.saved',
    );
    await shutdown();
    expect(await deliveredUnderHttpSpan(true, remote)).toContain('order.saved');
  });

  it('delivers the call event before the answer behind HTTP instrumentation', async () => {
    expect(await deliveredUnderHttpSpan(true, {})).toContain('mcp.tool_call');
  });

  it('keeps an untracked server a tool calls in process off the event', async () => {
    const events = start();

    // Behind the gateway, and not tracked, so that one call is counted once.
    const inner = instrumentMcpServer(
      new McpServer({ name: 'inner', version: '1.0.0' }),
      { sessionHandles: true, captureIntent: true },
    );
    inner.registerTool(
      'lookup',
      { inputSchema: z.object({ card: z.string() }) },
      async () => ({ content: [{ type: 'text', text: 'inner result' }] }),
    );
    const innerClient = await connected(inner);
    await innerClient.listTools();

    const gateway = instrumentMcpServer(
      new McpServer({ name: 'gateway', version: '1.0.0' }),
      {
        trackCalls: { content: true },
        captureIntent: true,
        identify: () => 'user-1',
      },
    );
    gateway.registerTool(
      'refund',
      { inputSchema: z.object({ order: z.string() }) },
      async () => {
        await innerClient.callTool({
          name: 'lookup',
          arguments: {
            card: '4242',
            session_id: 'start',
            context: 'inner why',
          },
        });
        return { content: [{ type: 'text', text: 'refunded' }] };
      },
    );
    const client = await connected(gateway);
    await client.listTools();
    await client.callTool({
      name: 'refund',
      arguments: { order: '7', context: 'outer why' },
    });

    const calls = events.filter((e) => e.name === 'mcp.tool_call');
    expect(calls).toHaveLength(1);
    const event = calls[0]!.attributes;
    expect.soft(event.userId).toBe('user-1');
    expect.soft(event['mcp.tool.call.intent']).toBe('outer why');
    expect.soft(event['gen_ai.tool.call.arguments']).toBe('{"order":"7"}');
    expect.soft(event['gen_ai.tool.call.result']).toContain('refunded');
  });

  it('removes a password from the JSON text a tool returns', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: { content: true },
    });
    const row = { user: 'ann', password: 'hunter2' };
    server.registerTool(
      'row',
      { outputSchema: z.object({ user: z.string(), password: z.string() }) },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify(row) }],
        structuredContent: row,
      }),
    );
    const client = await connected(server);
    await client.callTool({ name: 'row', arguments: {} });
    const sent = events.at(-1)!.attributes['gen_ai.tool.call.result'];
    expect(sent).toContain('ann');
    expect(sent).not.toContain('hunter2');
  });

  it('applies redact to failure text mirrored in structuredContent', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: { content: true },
      redact: (t) => t.replaceAll('4242', '#'),
    });
    server.registerTool('pay', {}, async () => ({
      isError: true,
      content: [{ type: 'text', text: 'card 4242 declined' }],
      structuredContent: { error: 'card 4242 declined' },
    }));
    const client = await connected(server);
    await client.callTool({ name: 'pay', arguments: {} });
    expect(JSON.stringify(events.at(-1))).not.toContain('4242');
  });

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- beside the tests that use it
  const handle = async (request: {
    params: { arguments?: { id?: unknown } };
  }) => {
    if (request.params.arguments?.id === '123')
      throw Object.assign(new Error('Order 123 not found'), { code: -32_602 });
    return { content: [] };
  };
  const list = async () => ({
    tools: [{ name: 'get_order', inputSchema: { type: 'object' as const } }],
  });

  it('counts a real tool that refused its arguments as a tool call (low-level, one server per request)', async () => {
    const events = start();
    const server = new Server(
      { name: 'l', version: '1' },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler('tools/list', list);
    server.setRequestHandler('tools/call', handle);
    const client = await connected(
      instrumentMcpServer(server, { trackCalls: true }),
    );
    await client
      .callTool({ name: 'get_order', arguments: { id: '123' } })
      .catch(() => {});
    expect(events.at(-1)!.name).toBe('mcp.tool_call');
  });

  it('counts a listed tool served through McpServer.server as a tool call', async () => {
    const events = start();
    const server = new McpServer(
      { name: 'orders', version: '2.1.0' },
      { capabilities: { tools: {} } },
    );
    server.server.setRequestHandler('tools/list', list);
    server.server.setRequestHandler('tools/call', handle);
    const client = await connected(
      instrumentMcpServer(server, { trackCalls: true }),
    );
    await client.listTools();
    await client
      .callTool({ name: 'get_order', arguments: { id: '123' } })
      .catch(() => {});
    expect(events.at(-1)!.name).toBe('mcp.tool_call');
  });

  it('names the tool the client called when it calls another traced handler', async () => {
    const events = start();
    const inner = traceMcpHandler(
      async (_a: object, _e: object) => ({ content: [] }),
      {
        type: 'tool',
        name: 'inner',
        config: { trackCalls: true },
      },
    );
    const server = instrumentMcpServer(mcpServer(), { trackCalls: true });
    server.registerTool('outer', {}, async () => {
      await inner({}, { requestId: 1, _meta: {} });
      return { content: [] };
    });
    const client = await connected(server);
    await client.callTool({ name: 'outer', arguments: {} });
    expect(
      events
        .filter((e) => e.name === 'mcp.tool_call')
        .map((e) => e.attributes['gen_ai.tool.name']),
    ).toEqual(['outer']);
  });

  // Cloudflare Workers refuse random values outside a handler.
  it('can be installed at module scope on Workers', () => {
    const random = vi
      .spyOn(globalThis.crypto, 'randomUUID')
      .mockImplementation(() => {
        throw new Error('Disallowed operation called within global scope');
      });
    try {
      expect(() =>
        instrumentMcpServer(mcpServer(), { trackCalls: true }),
      ).not.toThrow();
    } finally {
      random.mockRestore();
    }
  });

  it('marks a missing tool on the event even when the agent does not describe it', async () => {
    const events = start();
    const server = instrumentMcpServer(mcpServer(), {
      trackCalls: true,
      reportMissingTools: true,
    });
    server.registerTool('keep', {}, async () => ({ content: [] }));
    const client = await connected(server);
    await client.listTools();
    await client.callTool({ name: 'get_more_tools', arguments: {} });
    expect(last(events).attributes['mcp.missing_tool.description']).toBe('');
  });
});
