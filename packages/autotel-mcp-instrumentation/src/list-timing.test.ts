import { createTraceCollector, type TraceCollector } from 'autotel/testing';
import { Client } from '@modelcontextprotocol/client';
import { Client as ClientV1 } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport as InMemoryTransportV1 } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer as McpServerV1 } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { sinceToolList, timeToolLists } from './list-timing.js';
import { instrumentMcpServer } from './server';

const SINCE_LIST = 'mcp.tool.since_list_ms';
const answer = async () => ({ content: [] });

let collector: TraceCollector;
beforeEach(() => {
  collector = createTraceCollector();
});

const timings = () =>
  collector
    .getSpansByName('tools/call ping')
    .map((span) => span.attributes[SINCE_LIST]);

async function connectV2() {
  const server = instrumentMcpServer(
    new McpServer({ name: 't', version: '1.0.0' }),
  );
  server.registerTool('ping', {}, answer);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'c', version: '1.0.0' });
  await client.connect(clientSide);
  return client;
}

async function connectV1() {
  const server = instrumentMcpServer(
    new McpServerV1({ name: 't', version: '1.0.0' }),
  );
  server.registerTool('ping', {}, answer);
  const [clientSide, serverSide] = InMemoryTransportV1.createLinkedPair();
  await server.connect(serverSide);
  const client = new ClientV1({ name: 'c', version: '1.0.0' });
  await client.connect(clientSide);
  return client;
}

describe.each([
  ['2026-07-28 SDK', connectV2],
  ['2025-era SDK', connectV1],
])('%s', (_name, connect) => {
  it('times the first call after a list, and only that one', async () => {
    const client = await connect();
    await client.callTool({ name: 'ping' });
    await client.listTools();
    await client.callTool({ name: 'ping' });
    await client.callTool({ name: 'ping' });
    expect(timings()).toEqual([undefined, expect.any(Number), undefined]);
  });
});

describe('over HTTP', () => {
  interface Extra {
    requestId: number;
    signal: AbortSignal;
    requestInfo: { headers: Record<string, string> };
    sessionId?: string;
  }
  type Handler = (
    request: { method: string },
    extra: Extra,
  ) => Promise<number | undefined>;
  const { signal } = new AbortController();
  const requestInfo = { headers: {} };

  /** The time measured for a call that follows a list, both from `extra`. */
  async function timed(extra: Extra) {
    const handlers = new Map<string, Handler>([
      ['tools/list', async () => 0],
      ['tools/call', async () => sinceToolList()],
    ]);
    timeToolLists({ _requestHandlers: handlers, setRequestHandler() {} });
    await handlers.get('tools/list')!({ method: 'tools/list' }, extra);
    return handlers.get('tools/call')!({ method: 'tools/call' }, extra);
  }

  it('times calls in a session', async () => {
    const extra = { requestId: 1, signal, requestInfo, sessionId: 's1' };
    expect(await timed(extra)).toEqual(expect.any(Number));
  });

  it('times nothing without one, since the caller could be anyone', async () => {
    const extra = { requestId: 1, signal, requestInfo };
    expect(await timed(extra)).toBeUndefined();
  });
});
