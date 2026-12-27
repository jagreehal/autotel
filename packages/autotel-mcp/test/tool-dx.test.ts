/**
 * The first few calls an agent makes against a live backend, end to end over
 * the MCP HTTP transport.
 */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createApp, MCP_PROTOCOL_VERSION, type App } from '../src/app';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));

let app: App;
let http: Server;
let url: string;

beforeAll(async () => {
  // SAFETY: the literal below names every field createApp reads; the
  // assertion only supplies the defaults this test does not vary.
  app = await createApp({
    config: {
      backend: 'fixture',
      transport: 'http',
      port: 0,
      host: '127.0.0.1',
      collectorPort: 4318,
      fixturePath: path.resolve(here, '../fixtures/telemetry.json'),
    } as App['config'],
  });
  await app.start();

  const nodeHandler = toNodeHandler(createMcpHandler(app.createServer));
  const checkHost = localhostHostValidation();
  const checkOrigin = localhostOriginValidation();
  http = createServer(async (request, response) => {
    if (!checkHost(request, response) || !checkOrigin(request, response))
      return;
    await nodeHandler(request, response);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  // SAFETY: listen() was awaited on a host/port, so address() is AddressInfo.
  const { port } = http.address() as AddressInfo;
  url = `http://127.0.0.1:${port}/mcp`;
});

afterAll(async () => {
  http?.close();
  await app?.stop();
});

async function connect(): Promise<Client> {
  const client = new Client(
    { name: 'autotel-mcp-dx-tests', version: '0.0.0' },
    { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSION } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

function textOf(result: ToolResult): string {
  const [content] = result.content;
  if (content?.type !== 'text') throw new Error('expected a text answer');
  return content.text;
}

async function callJson<T>(
  client: Client,
  name: string,
  input: Parameters<Client['callTool']>[0]['arguments'],
  answer: z.ZodType<T>,
): Promise<T> {
  const result = await client.callTool({ name, arguments: input });
  const text = textOf(result);
  expect(result.isError, text).not.toBe(true);
  return answer.parse(JSON.parse(text));
}

const rowsAnswer = z.object({
  data: z.object({ rows: z.array(z.unknown()), hint: z.string().optional() }),
});

describe('a subject that does not exist', () => {
  it.each([
    ['find_root_cause', { traceId: 'missing' }, 'Trace not found'],
    ['find_repeated_queries', { traceId: 'missing' }, 'Trace not found'],
    ['get_issue', { fingerprint: 'missing' }, 'Issue not found'],
    ['get_llm_model_stats', { modelName: 'missing' }, 'No traces found'],
  ])('%s answers with isError', async (name, args, message) => {
    const client = await connect();
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(message);
    await client.close();
  });
});

describe('tool argument names', () => {
  it('every tool that filters by service calls the argument serviceName', async () => {
    // `list_services` answers with `serviceName`; the next call must take the same name.
    const client = await connect();
    const { tools } = await client.listTools();

    const usingService = tools
      .filter((tool) => {
        const { properties } = tool.inputSchema;
        return properties !== undefined && 'service' in properties;
      })
      .map((tool) => tool.name);

    expect(usingService).toEqual([]);
    await client.close();
  });

  it('find_errors and check_slos accept serviceName', async () => {
    const client = await connect();

    const errors = await callJson(
      client,
      'find_errors',
      {
        serviceName: 'checkout',
        lookbackMinutes: 24 * 60,
      },
      z.object({
        ok: z.boolean(),
        data: z.object({ groups: z.array(z.object({ service: z.string() })) }),
      }),
    );
    expect(errors.ok).toBe(true);
    for (const group of errors.data.groups) {
      expect(group.service).toBe('checkout');
    }

    const slos = await callJson(
      client,
      'check_slos',
      {
        serviceName: 'checkout',
        maxErrorRate: 0,
      },
      z.object({ ok: z.boolean() }),
    );
    expect(slos.ok).toBe(true);

    await client.close();
  });
});

describe('score_span_instrumentation', () => {
  it('scores a span by traceId and spanId, the ids every other tool hands back', async () => {
    const client = await connect();

    const scored = await callJson(
      client,
      'score_span_instrumentation',
      {
        traceId: 'fixture-trace-1',
        spanId: 'root',
      },
      z.object({ score: z.number(), grade: z.string() }),
    );

    expect(scored.grade).toMatch(/^[A-F]$/);
    expect(scored.score).toBeGreaterThan(0);
    await client.close();
  });

  it('does not ask for a trace id tag on a span that is already in a trace', async () => {
    const client = await connect();

    const scored = await callJson(
      client,
      'score_span_instrumentation',
      {
        span: {
          operationName: 'chargePayment',
          serviceName: 'order-api',
          hasError: false,
          tags: { 'payment.amountInCents': 1_836_000 },
        },
      },
      z.object({
        findings: z.array(z.string()),
        suggestions: z.array(z.string()),
      }),
    );

    expect(scored.findings).not.toContain('trace correlation tag is absent');
    expect(scored.suggestions).not.toContain(
      'ensure trace correlation is propagated',
    );
    await client.close();
  });
});

describe('agent guard rails', () => {
  it('rejects an argument the tool does not take', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'search_traces',
      arguments: { hasError: true },
    });
    expect(textOf(result)).toMatch(/hasError/);
    await client.close();
  });

  it("reads a metric's points, which list_metrics does not return", async () => {
    const client = await connect();
    const result = await callJson(
      client,
      'get_metric_series',
      {
        metricName: 'http.server.duration',
        serviceName: 'checkout',
      },
      z.object({
        data: z.object({
          series: z.array(
            z.object({ points: z.array(z.object({ value: z.number() })) }),
          ),
        }),
      }),
    );
    expect(result.data.series[0]?.points.map((p) => p.value)).toEqual([
      350, 280,
    ]);
    await client.close();
  });

  it('aggregates spans from a sample when the backend cannot', async () => {
    const client = await connect();
    const body = await callJson(
      client,
      'aggregate_spans',
      {
        from: '1970-01-01T00:00:00Z',
        to: '1970-01-01T00:01:00Z',
        groupBy: ['service'],
      },
      z.object({
        data: z.object({ source: z.string(), rows: z.array(z.unknown()) }),
      }),
    );
    expect(body.data.source).toBe('sample');
    expect(body.data.rows.length).toBeGreaterThan(0);
    await client.close();
  });

  it('filters spans on the field names its own inputs and groupBy use', async () => {
    const client = await connect();
    const window = { from: '1970-01-01T00:00:00Z', to: '1970-01-01T00:01:00Z' };
    for (const field of ['operation', 'operationName', 'operation.name']) {
      const body = await callJson(
        client,
        'aggregate_spans',
        {
          ...window,
          groupBy: ['operation'],
          filters: [
            {
              field,
              operator: 'starts_with',
              valueType: 'string',
              value: 'checkout.',
            },
          ],
        },
        z.object({
          data: z.object({
            rows: z.array(
              z.object({ group: z.object({ operation: z.string() }) }),
            ),
          }),
        }),
      );
      expect(
        body.data.rows.map((row) => row.group.operation).sort(),
        field,
      ).toEqual(['checkout.payment', 'checkout.request']);
    }
    await client.close();
  });

  it('says so when a filter names a field nothing carries', async () => {
    const client = await connect();
    const body = await callJson(
      client,
      'aggregate_spans',
      {
        from: '1970-01-01T00:00:00Z',
        to: '1970-01-01T00:01:00Z',
        filters: [
          { field: 'no.such.field', operator: 'exists', valueType: 'string' },
        ],
      },
      rowsAnswer,
    );
    expect(body.data.rows).toEqual([]);
    expect(body.data.hint).toContain('"no.such.field"');
    await client.close();
  });

  it('does not blame a not_exists filter, which a missing field satisfies', async () => {
    const client = await connect();
    const body = await callJson(
      client,
      'aggregate_spans',
      {
        from: '1970-01-01T00:00:00Z',
        to: '1970-01-01T00:01:00Z',
        filters: [
          { field: 'missing', operator: 'not_exists', valueType: 'string' },
          {
            field: 'operation',
            operator: 'equals',
            valueType: 'string',
            value: 'no-such-operation',
          },
        ],
      },
      rowsAnswer,
    );
    expect(body.data.rows).toEqual([]);
    expect(body.data.hint ?? '').not.toContain('"missing"');
    await client.close();
  });

  it('reports version changes and unversioned services', async () => {
    const client = await connect();
    const body = await callJson(
      client,
      'what_changed',
      {
        from: '1970-01-01T00:00:00Z',
        to: '1970-01-01T00:01:00Z',
      },
      z.object({
        data: z.object({
          changes: z.array(z.unknown()),
          unversioned: z.array(z.string()),
        }),
      }),
    );
    expect(Array.isArray(body.data.changes)).toBe(true);
    expect(body.data.unversioned.length).toBeGreaterThan(0);
    await client.close();
  });
});
