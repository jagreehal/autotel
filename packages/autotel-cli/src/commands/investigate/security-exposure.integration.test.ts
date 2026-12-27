import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SpanRecord } from 'autotel-mcp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetJsonOutput } from '../../lib/json-output';
import {
  runSecurityDestinations,
  runSecurityExposure,
  runSecurityInvestigate,
  runSecuritySummary,
  type SecurityDestinationsFlags,
  type SecurityExposureFlags,
  type SecurityInvestigateFlags,
} from './security';
import type { ExposureFinding } from './security-exposure';
import type { IncidentReport } from './security-incident';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-06-01T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

let dir: string;
let output: string;
let spans: SpanRecord[];

beforeEach(async () => {
  resetJsonOutput();
  dir = await mkdtemp(path.join(tmpdir(), 'security-cli-'));
  output = '';
  spans = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    output += String(chunk);
    return true;
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

function span(
  serviceName: string,
  atMs: number,
  tags: SpanRecord['tags'],
  extra: Partial<SpanRecord> = {},
): SpanRecord {
  const id = `s${spans.length}`;
  const record: SpanRecord = {
    traceId: `t-${id}`,
    spanId: id,
    parentSpanId: null,
    operationName: 'GET /orders',
    serviceName,
    startTimeUnixMs: atMs,
    durationMs: 10,
    statusCode: 'UNSET',
    hasError: false,
    tags,
    ...extra,
  };
  spans.push(record);
  return record;
}

function inventory(
  service: string,
  atMs: number,
  packages: string,
  {
    instance = 'i1',
    version = '1',
    count = packages.split(',').length,
    coverage = 'modules',
  } = {},
) {
  span(service, atMs, {
    'security.inventory.packages': packages,
    'security.inventory.package_count': count,
    'security.inventory.report_id': `${service}-${instance}-${atMs}`,
    'security.inventory.chunk': 0,
    'security.inventory.chunks': 1,
    'security.inventory.instance_id': instance,
    'security.inventory.interval_ms': HOUR,
    'security.inventory.coverage': coverage,
    'service.version': version,
  });
}

type Flags = SecurityExposureFlags &
  SecurityDestinationsFlags &
  SecurityInvestigateFlags;

async function run<T>(
  command: (flags: Flags) => Promise<void>,
  flags: Partial<Flags> = {},
) {
  const fixturePath = path.join(dir, 'fixture.json');
  const byTrace = new Map<string, SpanRecord[]>();
  for (const item of spans) {
    byTrace.set(item.traceId, [...(byTrace.get(item.traceId) ?? []), item]);
  }
  await writeFile(
    fixturePath,
    JSON.stringify({
      traces: [...byTrace].map(([traceId, own]) => ({ traceId, spans: own })),
    }),
  );
  await command({
    backend: 'fixture',
    fixturePath,
    from: iso(NOW - 24 * HOUR),
    to: iso(NOW),
    ...flags,
  });
  // SAFETY: the command's own envelope; each test names the data it reads.
  return (JSON.parse(output) as { data: T }).data;
}

interface Exposure {
  summary: Record<string, number | null>;
  findings: ExposureFinding[];
  coverage: { servicesWithoutInventory: string[]; partialReports: number };
}

const affected = { affected: 'lodash@<4.17.21' };

describe('security exposure', () => {
  it('puts what requests reach ahead of what is only loaded', async () => {
    inventory('batch', NOW - HOUR, 'lodash 4.17.20');
    inventory('api', NOW - HOUR, 'express 5.0.0,lodash 4.17.20');
    const gateway = span('gateway', NOW - HOUR / 2, {
      'http.route': '/orders/:id',
      'http.request.method': 'GET',
    });
    span(
      'api',
      NOW - HOUR / 2,
      {},
      {
        traceId: gateway.traceId,
        parentSpanId: gateway.spanId,
      },
    );

    const data = await run<Exposure>(runSecurityExposure, affected);
    expect(data.findings.map((f) => [f.service, f.status])).toEqual([
      ['api', 'exposed'],
      ['batch', 'running'],
    ]);
    expect(data.findings[0]?.entryPoints).toEqual([
      expect.objectContaining({
        service: 'gateway',
        operation: 'GET /orders/:id',
        requests: 1,
      }),
    ]);
    expect(data.coverage.servicesWithoutInventory).toEqual(['gateway']);
  });

  it('times a fix from publication to the last report that had it', async () => {
    const file = path.join(dir, 'osv.json');
    await writeFile(
      file,
      JSON.stringify({
        id: 'GHSA-test',
        aliases: ['CVE-2026-1'],
        published: iso(NOW - 10 * HOUR),
        database_specific: { severity: 'HIGH' },
        affected: [
          {
            package: { name: 'lodash', ecosystem: 'npm' },
            ranges: [
              {
                type: 'SEMVER',
                events: [{ introduced: '0' }, { fixed: '4.17.21' }],
              },
            ],
          },
        ],
      }),
    );
    inventory('api', NOW - 20 * HOUR, 'lodash 4.17.20', { instance: 'old' });
    inventory('api', NOW - 4 * HOUR, 'lodash 4.17.20', { instance: 'old' });
    inventory('api', NOW - HOUR, 'lodash 4.17.21', { instance: 'new' });

    const data = await run<Exposure>(runSecurityExposure, { file });
    expect(data.findings).toEqual([
      expect.objectContaining({
        id: 'GHSA-test',
        severity: 'high',
        status: 'cleared',
        fixedIn: ['4.17.21'],
        exposedForMs: 6 * HOUR,
      }),
    ]);
    expect(data.summary.meanTimeToClearMs).toBe(6 * HOUR);
  });

  it('does not call a service fixed because it went quiet', async () => {
    inventory('api', NOW - 10 * HOUR, 'lodash 4.17.20');
    const data = await run<Exposure>(runSecurityExposure, affected);
    expect(data.findings[0]?.status).toBe('unconfirmed');
    expect(data.summary.meanTimeToClearMs).toBeNull();
  });

  it('does not call a service fixed on a report with pieces missing', async () => {
    inventory('api', NOW - 5 * HOUR, 'lodash 4.17.20', { instance: 'old' });
    inventory('api', NOW - HOUR, 'express 5.0.0', {
      instance: 'new',
      count: 90,
    });
    const data = await run<Exposure>(runSecurityExposure, affected);
    expect(data.findings[0]?.status).toBe('unconfirmed');
    expect(data.coverage.partialReports).toBe(1);
  });

  it.each([
    ['is missing pieces', { count: 90 }],
    ['cannot see ES modules', { coverage: 'commonjs' }],
  ])(
    'does not call a service fixed while one live instance %s',
    async (_name, gap) => {
      inventory('api', NOW - 5 * HOUR, 'lodash 4.17.20', { instance: 'old' });
      inventory('api', NOW - HOUR, 'lodash 4.17.21', { instance: 'a' });
      inventory('api', NOW - HOUR, 'express 5.0.0', { instance: 'b', ...gap });
      const data = await run<Exposure>(runSecurityExposure, affected);
      expect(data.findings[0]?.status).toBe('unconfirmed');
    },
  );

  it('does not call a service fixed when reports were cut off', async () => {
    inventory('api', NOW - 5 * HOUR, 'lodash 4.17.20', { instance: 'old' });
    inventory('api', NOW - HOUR, 'lodash 4.17.21', { instance: 'new' });
    const data = await run<Exposure>(runSecurityExposure, {
      ...affected,
      limit: 2,
    });
    expect(data.findings[0]?.status).toBe('unconfirmed');
  });

  it('tells a rollout apart by service version', async () => {
    inventory('api', NOW - HOUR, 'lodash 4.17.20', {
      instance: 'a',
      version: '1',
    });
    inventory('api', NOW - HOUR, 'lodash 4.17.21', {
      instance: 'b',
      version: '2',
    });
    span('api', NOW - HOUR / 2, {
      'http.route': '/orders',
      'service.version': '2',
    });
    const data = await run<Exposure>(runSecurityExposure, affected);
    expect(data.findings[0]).toMatchObject({
      status: 'running',
      entryPoints: [],
    });
  });

  it('does not let a clean instance clear another live partial inventory', async () => {
    inventory('api', NOW - HOUR, 'lodash 4.17.20', { instance: 'a' });
    inventory('api', NOW - HOUR / 2, 'express 5.0.0', {
      instance: 'a',
      count: 90,
    });
    inventory('api', NOW - HOUR / 2, 'lodash 4.17.21', { instance: 'b' });

    const data = await run<Exposure>(runSecurityExposure, affected);
    expect(data.findings[0]?.status).toBe('unconfirmed');
    expect(data.summary.meanTimeToClearMs).toBeNull();
  });

  it('asks what to look for', async () => {
    await expect(run(runSecurityExposure)).rejects.toThrow(
      'needs vulnerabilities to look for',
    );
  });
});

describe('security destinations', () => {
  it('reports a host only when the baseline never saw it', async () => {
    const client = (host: string) => ({
      'server.address': host,
      'span.kind': 'client',
    });
    span('api', NOW - 30 * HOUR, client('api.stripe.com'));
    span('api', NOW - HOUR, client('api.stripe.com'));
    span('api', NOW - HOUR, client('paste.example'));
    span('api', NOW - HOUR, { 'server.address': 'me', 'span.kind': 'server' });
    const data = await run<{ newDestinations: object[]; checked: number }>(
      runSecurityDestinations,
    );
    expect(data.checked).toBe(2);
    expect(data.newDestinations).toEqual([
      expect.objectContaining({
        service: 'api',
        host: 'paste.example',
        calls: 1,
      }),
    ]);
  });
});

describe('security investigate', () => {
  const client = { 'client.address': '203.0.113.7', 'span.kind': 'server' };

  it('separates what is recorded from what is concluded', async () => {
    for (let i = 0; i < 6; i++) {
      span('api', NOW - HOUR + i * 1000, {
        ...client,
        'http.response.status_code': 401,
      });
    }
    const success = span('api', NOW - HOUR + 9000, {
      ...client,
      'http.response.status_code': 200,
    });
    span('api', NOW - HOUR, {
      ...client,
      'client.address': '198.51.100.1',
      'http.response.status_code': 403,
    });

    const data = await run<IncidentReport>(runSecurityInvestigate, {
      client: '203.0.113.7',
    });
    expect(data.severity).toBe('critical');
    expect(data.confirmed).toHaveLength(6);
    expect(data.inferred).toEqual([
      expect.objectContaining({
        because: '6 denied attempts there, then a 200',
      }),
    ]);
    expect(data.inferred[0]?.evidence.at(-1)?.spanId).toBe(success.spanId);
    expect(data.notVisible.join(' ')).toContain('no securityEvent()');
  });

  it('follows one trace from untrusted content to a new host', async () => {
    const traceId = 'attack';
    const at = (n: number) => NOW - HOUR + n * 1000;
    const tool = (name: string, tags: SpanRecord['tags']) => ({
      'gen_ai.tool.name': name,
      ...tags,
    });
    span(
      'agent',
      at(0),
      tool('read_inbox', {
        'mcp.tool.untrusted_content': true,
        'mcp.security.injection.verdict': 'malicious',
      }),
      { traceId, parentSpanId: 'elsewhere' },
    );
    span('agent', at(1), tool('send', { 'mcp.tool.destructive': true }), {
      traceId,
    });
    span(
      'agent',
      at(2),
      {
        'security.event': 'egress.destination.new',
        'security.target_id': 'paste.example',
        'security.severity': 'warning',
      },
      { traceId },
    );
    const data = await run<IncidentReport>(runSecurityInvestigate, { traceId });
    expect(data.inferred.map((item) => item.what)).toEqual([
      'send may have acted on instructions from outside content',
      'data may have been sent to paste.example',
    ]);
    expect(data.notVisible.join(' ')).toContain('1 spans have a parent');
  });

  it('finds nothing suspicious in ordinary traffic', async () => {
    span('api', NOW - HOUR, { ...client, 'http.response.status_code': 401 });
    span('api', NOW - HOUR + 5000, {
      ...client,
      'http.response.status_code': 200,
    });
    const data = await run<IncidentReport>(runSecurityInvestigate, {
      client: '203.0.113.7',
    });
    expect(data.inferred).toEqual([]);
  });
});

it('security summary says when a count stopped at the limit', async () => {
  for (let i = 0; i < 5; i++) {
    span('api', NOW - HOUR, { 'security.event': 'access.denied' });
  }
  const data = await run<{
    securityEvents: { total: number; truncated: boolean };
    suspiciousRequests: { truncated: boolean };
  }>(runSecuritySummary, { limit: 3 });
  expect(data.securityEvents).toMatchObject({ total: 3, truncated: true });
  expect(data.suspiciousRequests.truncated).toBe(false);
});
