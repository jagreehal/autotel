import {
  SpanKind,
  flush,
  getTracer,
  init,
  shutdown,
  type Attributes,
} from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSecuritySignalProcessor,
  type SecuritySignal,
  type SecuritySignalProcessorOptions,
} from './security-signals.js';

/**
 * These run through `init()`, because what a detector sees depends on when an
 * instrumentation sets an attribute and on what wraps the processor.
 */
function start(options: SecuritySignalProcessorOptions) {
  const signals: SecuritySignal[] = [];
  const exporter = new InMemorySpanExporter();
  let clock = Date.now();
  init({
    service: 'api',
    spanExporters: [exporter],
    attributeRedactor: 'default',
    spanEnrichers: [
      createSecuritySignalProcessor({
        now: () => clock,
        onSignal: (signal) => signals.push(signal),
        ...options,
      }),
    ],
  });

  return {
    signals,
    /** A span whose attributes arrive after it started, as most do. */
    async span(
      attributes: Attributes,
      { kind = SpanKind.SERVER, pauseMs = 0, tookMs = 1, isLate = false } = {},
    ) {
      clock += pauseMs;
      const span = getTracer('test').startSpan('work', {
        kind,
        startTime: clock,
        attributes:
          'url.path' in attributes && !isLate
            ? { 'url.path': attributes['url.path'] }
            : {},
      });
      span.setAttributes(attributes);
      clock += tookMs;
      span.end(clock);
    },
    async exported() {
      await flush();
      return exporter.getFinishedSpans().map((span) => span.attributes);
    },
  };
}

afterEach(async () => {
  await shutdown();
});

describe('decoy paths', () => {
  it.each(['/backup.zip', '/Backup.zip/', '/backup.zip?download=1'])(
    'marks a request for %s as critical',
    async (path) => {
      const app = start({ decoyPaths: ['/backup.zip'] });
      await app.span({ 'url.path': path, 'client.address': '203.0.113.7' });
      expect(app.signals).toEqual([
        { signal: 'decoy_route_touched', path: '/backup.zip' },
      ]);
    },
  );

  it('reads a path that is set after the span starts', async () => {
    const app = start({ decoyPaths: ['/backup.zip'] });
    await app.span({ 'url.path': '/backup.zip' }, { isLate: true });
    await app.span({ 'url.path': '/.env' }, { isLate: true });
    expect(app.signals.map(({ signal }) => signal)).toEqual([
      'decoy_route_touched',
      'suspicious_request',
    ]);
    expect(await app.exported()).toEqual([
      expect.objectContaining({ 'security.event': 'decoy.touched' }),
      expect.objectContaining({ 'security.suspicious_request': true }),
    ]);
  });

  it('leaves other paths, and calls this service makes, alone', async () => {
    const app = start({ decoyPaths: ['/backup.zip'] });
    await app.span({ 'url.path': '/backup.zip.html' });
    await app.span({ 'url.path': '/backup.zip' }, { kind: SpanKind.CLIENT });
    expect(app.signals).toEqual([]);
  });
});

describe('outbound', () => {
  const call = (host: string) => ({ 'server.address': host });
  const client = { kind: SpanKind.CLIENT };

  it('learns first, then reports each new host once', async () => {
    const app = start({ outbound: { learnMs: 1000 } });
    await app.span(call('api.stripe.com'), client);
    await app.span(call('api.stripe.com:443'), { ...client, pauseMs: 2000 });
    await app.span(call('paste.example'), client);
    await app.span(call('paste.example'), client);
    expect(app.signals).toEqual([
      { signal: 'new_destination', host: 'paste.example' },
    ]);
  });

  it('reports at once when told what is known', async () => {
    const app = start({
      outbound: { known: ['*.amazonaws.com', 'DB.internal'] },
    });
    await app.span(call('s3.amazonaws.com'), client);
    await app.span(call('db.internal'), client);
    await app.span(call('localhost'), client);
    await app.span({ 'url.full': 'https://amazonaws.com.evil.test/x' }, client);
    expect(app.signals).toEqual([
      { signal: 'new_destination', host: 'amazonaws.com.evil.test' },
    ]);
  });

  it('ignores the address a server span carries for itself', async () => {
    const app = start({ outbound: { known: [] } });
    await app.span(call('api.mine.test'));
    expect(app.signals).toEqual([]);
  });
});

describe('automation', () => {
  const failed = (path: string) => ({
    'url.path': path,
    'client.address': '203.0.113.7',
    'http.response.status_code': 404,
  });

  it('reports a client that moves on from each failure at once', async () => {
    const app = start({ automation: { threshold: 3 } });
    for (const path of ['/a', '/b', '/c', '/d', '/e']) {
      await app.span(failed(path), { pauseMs: 400 });
    }
    expect(app.signals).toEqual([
      {
        signal: 'automated_client',
        pattern: 'rapid_fallback',
        key: '203.0.113.7',
      },
    ]);
  });

  it('leaves a person, a retry and a page load alone', async () => {
    const app = start({ automation: { threshold: 2 } });
    for (const path of ['/a', '/b', '/c', '/d']) {
      await app.span(failed(path), { pauseMs: 5000 });
    }
    for (let i = 0; i < 4; i++) await app.span(failed('/same'));
    // Side by side: each starts before the one before it has failed.
    for (const path of ['/1.png', '/2.png', '/3.png', '/4.png']) {
      await app.span(failed(path), { pauseMs: -50, tookMs: 60 });
    }
    expect(app.signals).toEqual([]);
  });

  it('reports a tool called sooner after the list than a model can choose', async () => {
    const app = start({ automation: true });
    const tool = { 'gen_ai.tool.name': 'x', 'mcp.session.id': 's1' };
    await app.span({ ...tool, 'mcp.tool.since_list_ms': 350 });
    await app.span({ ...tool, 'mcp.tool.since_list_ms': 4000 });
    expect(app.signals).toEqual([
      { signal: 'automated_client', pattern: 'fast_tool_use', key: 's1' },
    ]);
  });
});

describe('what reaches the backend', () => {
  it('writes the event onto the span that ended', async () => {
    const app = start({ outbound: { known: [] } });
    await app.span(
      { 'server.address': 'paste.example' },
      { kind: SpanKind.CLIENT },
    );
    expect(await app.exported()).toEqual([
      expect.objectContaining({
        'security.event': 'egress.destination.new',
        'security.outcome': 'detected',
        'security.target_id': 'paste.example',
      }),
    ]);
  });

  it("keeps the application's own event", async () => {
    const app = start({ outbound: { known: [] } });
    await app.span(
      { 'server.address': 'paste.example', 'security.event': 'config.changed' },
      { kind: SpanKind.CLIENT },
    );
    expect(app.signals).toHaveLength(1);
    expect(await app.exported()).toEqual([
      expect.objectContaining({ 'security.event': 'config.changed' }),
    ]);
  });

  it('sees MCP tool facts, which are set after the span starts', async () => {
    const app = start({});
    await app.span({
      'mcp.tool.untrusted_content': true,
      'gen_ai.tool.name': 'read_inbox',
    });
    expect(app.signals).toEqual([]);
  });
});

it('ignores a destructive call that ran beside the untrusted one', () => {
  const signals: SecuritySignal[] = [];
  let clock = 10_000;
  const processor = createSecuritySignalProcessor({
    now: () => clock,
    onSignal: (signal) => signals.push(signal),
  });
  const span = (attributes: Attributes, startedAt: number) => ({
    attributes,
    startTime: [startedAt / 1000, 0] as const,
    spanContext: () => ({ traceId: 't1' }),
    setAttribute() {},
  });
  const untrusted = { 'mcp.tool.untrusted_content': true };
  const destructive = { 'mcp.tool.destructive': true };

  processor.onEnding(span(untrusted, 9000));
  clock += 1000;
  processor.onEnding(span(destructive, 9000));
  expect(signals).toEqual([]);
  processor.onEnding(span(destructive, 11_000));
  expect(signals).toHaveLength(1);
});
