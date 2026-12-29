import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  context,
  propagation,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from '@opentelemetry/core';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Skybridge } from 'skybridge/server';
import {
  skybridgeTracing,
  VIEW_ERROR_TOOL,
  viewErrorTool,
  type SkybridgeTracingConfig,
} from './index';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  propagation.setGlobalPropagator(
    new CompositePropagator({
      propagators: [
        new W3CTraceContextPropagator(),
        new W3CBaggagePropagator(),
      ],
    }),
  );
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }),
  );
});

afterEach(() => exporter.reset());

async function connect(
  config: SkybridgeTracingConfig,
  show: (
    args: object,
    extra: { mcpReq: { signal: AbortSignal } },
  ) => Promise<any> = async () => ({
    content: [{ type: 'text', text: 'ok' }],
    _meta: { secret: 'view only' },
  }),
) {
  const app = new Skybridge({
    name: 'test',
    version: '1.0.0',
    handler: (server) =>
      server
        .registerTool({ name: 'show', description: 'Show' }, show)
        .registerTool(...viewErrorTool())
        .mcpMiddleware(skybridgeTracing(config)),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await app.connect(serverTransport);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

const spanNamed = (name: string) => {
  const span = exporter.getFinishedSpans().find((s) => s.name === name);
  expect(span, `span "${name}"`).toBeDefined();
  return span!;
};

const report = (client: Client, args: Record<string, unknown> = {}) =>
  client.callTool({
    name: VIEW_ERROR_TOOL,
    arguments: { name: 'TypeError', message: 'user@example.com', ...args },
  });

describe('linkViews', () => {
  it('puts the tool span context in _meta and keeps what the tool put there', async () => {
    const client = await connect({ linkViews: true });
    const result = await client.callTool({ name: 'show' });
    const { traceId, spanId } = spanNamed('tools/call show').spanContext();
    expect(result._meta).toMatchObject({
      secret: 'view only',
      traceparent: `00-${traceId}-${spanId}-01`,
    });
  });

  it('keeps baggage on the server', async () => {
    const client = await connect({ linkViews: true });
    const result = await client.callTool({
      name: 'show',
      _meta: { baggage: 'user.email=a%40b.c' },
    });
    expect(result._meta).toHaveProperty('traceparent');
    expect(result._meta).not.toHaveProperty('baggage');
  });

  it('is off by default', async () => {
    const client = await connect({});
    const result = await client.callTool({ name: 'show' });
    expect(result._meta).not.toHaveProperty('traceparent');
  });
});

describe('a cancelled call', () => {
  it.each([
    ['the abort reason', (reason: unknown) => reason, undefined],
    ['an error of its own', () => new TypeError('late'), 'TypeError'],
  ])('stays UNSET when the tool throws %s', async (_what, thrown, type) => {
    let onStart = () => {};
    const started = new Promise<void>((resolve) => (onStart = resolve));
    const client = await connect({}, async (_args, extra) => {
      const { signal } = extra.mcpReq;
      onStart();
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      throw thrown(signal.reason);
    });
    const abort = new AbortController();
    const call = client.callTool({ name: 'show' }, { signal: abort.signal });
    await started;
    abort.abort();
    await expect(call).rejects.toThrow();

    await expect.poll(() => exporter.getFinishedSpans()).toHaveLength(1);
    const span = spanNamed('tools/call show');
    expect(span.status.code).toBe(SpanStatusCode.UNSET);
    expect(span.attributes['mcp.request.cancelled']).toBe(true);
    expect(span.attributes['error.type']).toBe(type);
  });
});

describe('viewErrorTool', () => {
  it('records the error linked to the call that rendered the view', async () => {
    const client = await connect({ linkViews: true });
    const shown = await client.callTool({ name: 'show' });
    await report(client, { traceparent: shown._meta?.traceparent });

    const span = spanNamed(`tools/call ${VIEW_ERROR_TOOL}`);
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(span.attributes['mcp.view.error']).toBe(true);
    expect(span.links[0]?.context.spanId).toBe(
      spanNamed('tools/call show').spanContext().spanId,
    );
  });

  it('leaves the browser text out unless captureErrorMessages is on', async () => {
    await report(await connect({}));
    expect(JSON.stringify(allRecorded())).not.toContain('user@example.com');

    exporter.reset();
    await report(await connect({ captureErrorMessages: true }));
    expect(JSON.stringify(allRecorded())).toContain('user@example.com');
  });

  it('ignores a malformed traceparent and shortens a long report', async () => {
    const client = await connect({});
    await report(client, { traceparent: 'nonsense' });
    expect(spanNamed(`tools/call ${VIEW_ERROR_TOOL}`).links).toHaveLength(0);

    exporter.reset();
    await report(await connect({ captureErrorMessages: true }), {
      message: 'x'.repeat(2001),
      stack: 'y'.repeat(8001),
    });
    const recorded = JSON.stringify(allRecorded());
    expect(recorded).toContain('mcp.view.error');
    expect(recorded).toContain('x'.repeat(2000));
    expect(recorded).not.toContain('x'.repeat(2001));
    expect(recorded).not.toContain('y'.repeat(8001));
  });

  it('is visible to the view and hidden from the model', async () => {
    const client = await connect({});
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === VIEW_ERROR_TOOL);
    expect(tool?._meta?.ui).toMatchObject({ visibility: ['app'] });
  });
});

function allRecorded() {
  return exporter
    .getFinishedSpans()
    .map(({ status, attributes, events }) => ({ status, attributes, events }));
}
