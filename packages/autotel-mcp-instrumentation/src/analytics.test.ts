/**
 * `trackCalls` end to end: a real client calls a real server, and the events
 * are read off a subscriber given to autotel's own `init()`.
 */
import { diag, type LogRecord } from '@opentelemetry/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { init, shutdown, type Sampler } from 'autotel';
import type {
  EventAttributes,
  EventSubscriber,
} from 'autotel/event-subscriber';
import { z } from 'zod';
import {
  InMemoryTransport,
  McpServer,
  Server,
} from '@modelcontextprotocol/server';
import { Client } from '@modelcontextprotocol/client';
import { instrumentMcpServer, traceMcpHandler } from './server';
import type { McpInstrumentationConfig } from './types';

type Tracked = { name: string; attributes: EventAttributes };

const NEVER: Sampler = { shouldSample: () => false };

interface StartOptions {
  sampler?: Sampler;
  gate?: Promise<void>;
  logs?: Pick<LogRecord, 'eventName' | 'attributes'>[];
}

function start(options: StartOptions = {}) {
  const events: Tracked[] = [];
  const subscriber: EventSubscriber = {
    name: 'test',
    trackEvent: async (name, attributes) => {
      await options.gate;
      events.push({ name, attributes: { ...attributes } });
    },
    trackFunnelStep: async () => {},
    trackOutcome: async () => {},
    trackValue: async () => {},
  };
  init({
    service: 'test',
    subscribers: [subscriber],
    spanProcessors: [],
    logRecordProcessors: [
      {
        onEmit: ({ eventName, attributes }: LogRecord) => {
          options.logs?.push({ eventName, attributes });
        },
        forceFlush: async () => {},
        shutdown: async () => {},
      },
    ],
    ...(options.sampler && { sampler: options.sampler }),
    ...(options.gate && { flushOnRootSpanEnd: false }),
  });
  return events;
}

async function connect(config: McpInstrumentationConfig) {
  const server = instrumentMcpServer(
    new McpServer({ name: 'orders', version: '2.1.0' }),
    config,
  );
  server.registerTool(
    'find',
    { description: 'Find', inputSchema: z.object({ q: z.string() }) },
    async ({ q }: { q: string }) => {
      if (q === 'throw') throw new TypeError('secret row 42');
      return {
        content: [{ type: 'text' as const, text: `found ${q}` }],
        ...(q === 'error' && { isError: true }),
      };
    },
  );
  server.registerPrompt('greet', { description: 'Greet' }, async () => ({
    messages: [],
  }));
  server.registerResource('cfg', 'config://app', {}, async (uri: URL) => ({
    contents: [{ uri: uri.href, text: 'x' }],
  }));
  return await clientOf(server);
}

async function clientOf(server: {
  connect: (transport: InMemoryTransport) => Promise<void>;
}) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'claude-code', version: '9.0.0' });
  await client.connect(clientSide);
  return client;
}

const named = (events: Tracked[], name: string) =>
  events.filter((e) => e.name === name);

const call = (client: Client, q: string, extra = {}) =>
  client.callTool({ name: 'find', arguments: { q, ...extra } });

afterEach(async () => {
  await shutdown();
});

describe('trackCalls', () => {
  it('sends nothing unless asked', async () => {
    const events = start();
    await call(await connect({}), 'a');
    await shutdown();
    expect(events).toEqual([]);
  });

  it('sends one event per tool call, with who, what, why and how long', async () => {
    const events = start();
    const client = await connect({
      trackCalls: true,
      sessionHandles: true,
      captureIntent: true,
      identify: () => 'user-1',
      customAttributes: () => ({ 'tenant.id': 'acme' }),
    });
    await client.listTools();
    await call(client, 'a', { session_id: 'start', context: 'Find an order' });
    await shutdown();

    const calls = named(events, 'mcp.tool_call');
    expect(calls).toHaveLength(1);
    // One stdio process can serve many chats: the agent's handle tells them apart.
    expect(calls[0]!.attributes['session.id']).toBe(
      calls[0]!.attributes['gen_ai.conversation.id'],
    );
    expect(calls[0]!.attributes).toMatchObject({
      'session.id': expect.stringMatching(/^ses_[0-9a-f]{32}$/),
      'gen_ai.tool.description': 'Find',
      'mcp.tool.arguments.names': ['q'],
      'gen_ai.tool.name': 'find',
      'gen_ai.conversation.id': expect.stringMatching(/^ses_[0-9a-f]{32}$/),
      'mcp.tool.call.intent': 'Find an order',
      'mcp.client.name': 'claude-code',
      'mcp.server.name': 'orders',
      'mcp.server.version': '2.1.0',
      'mcp.call.is_error': false,
      'mcp.call.started_at': expect.stringMatching(/^\d{4}-.*Z$/),
      'mcp.call.duration_ms': expect.any(Number),
      'tenant.id': 'acme',
      userId: 'user-1',
    });
  });

  it('keeps captured arguments, results and error text off the event', async () => {
    const events = start();
    const client = await connect({
      trackCalls: true,
      captureToolArgs: true,
      captureToolResults: true,
      captureErrorMessages: true,
    });
    await call(client, 'needle');
    await call(client, 'throw');
    await shutdown();
    expect(named(events, 'mcp.tool_call')).toHaveLength(2);
    expect(JSON.stringify(events)).not.toMatch(/needle|secret row/);
  });

  it('marks a thrown error and an isError result as failures', async () => {
    const events = start();
    const client = await connect({ trackCalls: true });
    await call(client, 'throw');
    await call(client, 'error');
    await shutdown();
    expect(
      named(events, 'mcp.tool_call').map(
        (e) => e.attributes['mcp.call.is_error'],
      ),
    ).toEqual([true, true]);
  });

  it('names prompts and resources apart from tools', async () => {
    const events = start();
    const client = await connect({ trackCalls: true });
    await client.getPrompt({ name: 'greet' });
    await client.readResource({ uri: 'config://app' });
    await shutdown();
    expect(events.map((e) => e.name)).toEqual([
      'mcp.initialize',
      'mcp.prompt_get',
      'mcp.resource_read',
    ]);
  });

  it('counts calls the trace sampler dropped, and returns their real errors', async () => {
    const events = start({ sampler: NEVER });
    const client = await connect({ trackCalls: true });
    await call(client, 'a');
    const failed = await call(client, 'throw');
    await shutdown();
    expect(
      named(events, 'mcp.tool_call').map(
        (e) => e.attributes['mcp.call.is_error'],
      ),
    ).toEqual([false, true]);
    expect(JSON.stringify(failed)).toContain('secret row 42');
  });

  it('delivers the event before it answers, so a frozen function loses nothing', async () => {
    const events = start();
    await call(await connect({ trackCalls: true }), 'a');
    expect(named(events, 'mcp.tool_call')).toHaveLength(1);
  });

  it('sends the same event over OpenTelemetry, sampled or not', async () => {
    const logs: NonNullable<StartOptions['logs']> = [];
    const events = start({ logs, sampler: NEVER });
    const client = await connect({
      trackCalls: true,
      identify: () => 'user-1',
    });
    await client.listTools();
    await call(client, 'throw');
    await shutdown();
    expect(logs.map((record) => record.eventName)).toEqual(
      events.map((e) => e.name),
    );
    expect(logs.at(-1)!.attributes).toMatchObject({
      'event.name': 'mcp.tool_call',
      'gen_ai.tool.name': 'find',
      'exception.type': 'TypeError',
      'user.id': 'user-1',
    });
    expect(JSON.stringify(logs)).not.toContain('secret row');
  });

  it('keeps events to the subscribers with otel: false', async () => {
    const logs: NonNullable<StartOptions['logs']> = [];
    const events = start({ logs });
    await call(await connect({ trackCalls: { otel: false } }), 'a');
    await shutdown();
    expect(named(events, 'mcp.tool_call')).toHaveLength(1);
    expect(logs).toEqual([]);
  });

  it('with flushOnRootSpanEnd: false, answers without waiting for the subscriber', async () => {
    let deliver = () => {};
    const gate = new Promise<void>((resolve) => (deliver = resolve));
    const events = start({ gate });
    const result = await call(await connect({ trackCalls: true }), 'a');
    expect(JSON.stringify(result)).toContain('found a');
    expect(events).toEqual([]);
    deliver();
    await shutdown();
    expect(named(events, 'mcp.tool_call')).toHaveLength(1);
  });

  it('answers the client when the event is refused', async () => {
    const warn = vi.spyOn(diag, 'warn').mockImplementation(() => {});
    start();
    const client = await connect({
      trackCalls: { content: true },
      redactPayload: () => ({ big: 1n }),
    });
    expect(JSON.stringify(await call(client, 'a'))).toContain('found a');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not tracked'));
  });

  it('keeps its own facts when custom attributes pass the limit', async () => {
    const events = start();
    const client = await connect({
      trackCalls: true,
      customAttributes: () =>
        Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`a${i}`, i])),
    });
    await call(client, 'throw');
    await shutdown();
    expect(named(events, 'mcp.tool_call')[0]!.attributes).toMatchObject({
      'gen_ai.tool.name': 'find',
      'exception.type': 'TypeError',
    });
  });

  it('counts what never reaches a handler: bad arguments, unknown tools, listings', async () => {
    const events = start();
    const client = await connect({
      trackCalls: true,
      captureModel: true,
      reportMissingTools: true,
    });
    await client.listTools();
    const about = { agent_model: 'claude-opus-5-5' };
    await client.callTool({ name: 'find', arguments: { q: 7, ...about } });
    await client
      .callTool({ name: 'nope', arguments: { 'jag@example.com': 1 } })
      .catch(() => {});
    await client.callTool({
      name: 'get_more_tools',
      arguments: { context: 'refund', ...about },
    });
    await client.readResource({ uri: 'x://u:p@gone/a?key=1' }).catch(() => {});
    await shutdown();

    expect(events.map((e) => e.name)).toEqual([
      'mcp.initialize',
      'mcp.tools_list',
      'mcp.tool_call',
      'mcp.unknown_tool',
      'mcp.tool_call',
      'mcp.resource_read',
    ]);
    const [hello, list, bad, unknown, missing, gone] = events.map(
      (e) => e.attributes,
    );
    expect(list!['mcp.tools.listed']).toEqual(['find', 'get_more_tools']);
    expect(bad).toMatchObject({
      'mcp.call.is_error': true,
      'mcp.failure.category': 'validation',
      'mcp.agent.model': 'claude-opus-5-5',
      'mcp.tool.arguments.names': ['q'],
    });
    expect(unknown!['mcp.tool.arguments.names']).toEqual(['[redacted]']);
    expect(missing).toMatchObject({
      'mcp.missing_tool.description': 'refund',
      'mcp.agent.model': 'claude-opus-5-5',
    });
    expect(gone).toMatchObject({
      'mcp.call.is_error': true,
      'mcp.resource.uri': 'x://gone/a',
    });
    expect(hello!['session.id']).toMatch(/^ses_/);
    expect(new Set(events.map((e) => e.attributes['session.id'])).size).toBe(1);
  });

  it('sends content when asked, redacted, and never our own parameters', async () => {
    const events = start();
    const client = await connect({
      trackCalls: { content: true },
      captureIntent: true,
      redactPayload: (value) =>
        JSON.parse(JSON.stringify(value).replaceAll('needle', '***')),
      redact: (text) => text.replace('42', '#'),
    });
    await client.listTools();
    await call(client, 'needle', { context: 'why' });
    await call(client, 'throw', { context: 'why' });
    await shutdown();
    const [ok, failed] = named(events, 'mcp.tool_call').map(
      (e) => e.attributes,
    );
    expect(ok!['gen_ai.tool.call.arguments']).toBe('{"q":"***"}');
    expect(ok!['gen_ai.tool.call.result']).toContain('found ***');
    expect(failed!['exception.message']).toBe('secret row #');
  });

  it('leaves the session handle we announce out of the failure and the result', async () => {
    const events = start();
    const client = await connect({
      trackCalls: { content: true },
      sessionHandles: true,
    });
    await client.listTools();
    const refused = await client.callTool({
      name: 'find',
      arguments: { q: 7 },
    });
    await shutdown();
    expect(JSON.stringify(refused)).toContain('session_id issued');
    const { attributes } = named(events, 'mcp.tool_call')[0]!;
    expect(attributes['exception.message']).toMatch(/^Input validation error/);
    expect(attributes['gen_ai.tool.call.result']).not.toContain('session_id');
  });

  it('sends where a failure was thrown, not what it said', async () => {
    const events = start();
    await call(await connect({ trackCalls: true }), 'throw');
    await shutdown();
    const { attributes } = named(events, 'mcp.tool_call')[0]!;
    expect(attributes['exception.type']).toBe('TypeError');
    expect(attributes['exception.stacktrace']).toMatch(
      /^at .*analytics\.test\.ts/,
    );
    expect(attributes).not.toHaveProperty('exception.message');
  });

  it('names an unknown tool on a low-level server', async () => {
    const events = start();
    const server = new Server(
      { name: 'low', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler('tools/call', async (request) => {
      if (request.params.name !== 'real')
        throw Object.assign(new Error('unknown tool'), { code: -32_602 });
      return { content: [] };
    });
    const client = await clientOf(
      instrumentMcpServer(server, { trackCalls: true }),
    );
    await client.callTool({ name: 'real', arguments: {} });
    await expect(
      client.callTool({ name: 'made-up', arguments: {} }),
    ).rejects.toThrow();
    await shutdown();
    expect(events.map((e) => e.name)).toEqual([
      'mcp.initialize',
      'mcp.tool_call',
      'mcp.unknown_tool',
    ]);
  });

  it.each([
    [
      '2025-era',
      {
        requestId: 1,
        sessionId: 'abc',
        requestInfo: {
          headers: {
            'user-agent': 'cli/1',
            'mcp-protocol-version': '2025-11-25',
          },
        },
      },
    ],
    [
      '2026-07-28',
      {
        mcpReq: { id: 1 },
        http: {
          req: new Request('http://x', {
            headers: {
              'user-agent': 'cli/1',
              'mcp-protocol-version': '2025-11-25',
            },
          }),
        },
      },
    ],
  ])(
    'reads the client headers of a %s request, for one traced handler',
    async (_era, extra) => {
      const events = start();
      const handler = traceMcpHandler(
        async (_args: { q: string }, _extra: typeof extra) => ({ content: [] }),
        { type: 'tool', name: 'solo', config: { trackCalls: true } },
      );
      await handler({ q: 'a' }, extra);
      await shutdown();
      expect(events).toHaveLength(1);
      expect(events[0]!.attributes).toMatchObject({
        'gen_ai.tool.name': 'solo',
        'user_agent.original': 'cli/1',
        'mcp.protocol.version': '2025-11-25',
      });
    },
  );
});
