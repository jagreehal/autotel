/**
 * The real BigQuery SDK with only its HTTP call replaced. The SDK calls its own
 * public methods with callbacks (query -> createQueryJob -> createJob), so a
 * wrapper that drops one leaves the caller waiting for ever: a mock cannot show
 * that.
 */
import { BigQuery } from '@google-cloud/bigquery';
import { init, otelTrace, SpanStatusCode, trace, type Span } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SEMATTRS_GCP_BIGQUERY_JOB_ID,
  SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED,
} from '../common/constants';
import { instrumentBigQuery } from './index';

interface Body {
  failed?: boolean;
  jobReference?: typeof jobReference;
  status?: { state: string };
}
type Reply = (error: Error | null, body?: Body) => void;
interface Request {
  uri: string;
}
type Callback = (...args: unknown[]) => void;

const row = { f: [{ v: '1' }] };
const schema = { fields: [{ name: 'value', type: 'INTEGER' }] };
const jobReference = { projectId: 'p', jobId: 'job-1', location: 'US' };
const results = {
  jobComplete: true,
  jobReference,
  schema,
  rows: [row],
  // What the SDK reads when it creates a table or a dataset.
  tableReference: { tableId: 't' },
  datasetReference: { datasetId: 'd' },
};
const SQL = 'SELECT 1 AS value';

function client(failing = false): BigQuery {
  const bigquery = new BigQuery({ projectId: 'p' });
  Object.assign(bigquery, {
    request: (request: Request, reply: Reply) => {
      setTimeout(() => {
        if (failing) reply(new Error('denied'), { failed: true });
        else if (request.uri === '/jobs')
          reply(null, { jobReference, status: { state: 'DONE' } });
        else reply(null, structuredClone(results));
      }, 1);
    },
  });
  return instrumentBigQuery(bigquery, { instrumentAdminOps: true });
}

/** What a callback was given, as a promise. */
const called = (start: (callback: Callback) => void) =>
  new Promise<unknown[]>((resolve) => {
    start((...args) => resolve(args));
  });

describe('the real BigQuery SDK', { timeout: 2000 }, () => {
  const exporter = new InMemorySpanExporter();
  const spanProcessor = new SimpleSpanProcessor({ exporter });
  const finished = async () => {
    await spanProcessor.forceFlush();
    return exporter.getFinishedSpans();
  };
  beforeAll(() => {
    init({
      service: 'bigquery-real-sdk-test',
      sampling: 'development',
      spanProcessor,
    });
  });
  beforeEach(async () => {
    await spanProcessor.forceFlush();
    exporter.reset();
  });

  it('puts no literal or comment of a query in what it always records', async () => {
    const literals = [
      "SELECT 'memo FROM customer_123'",
      'SELECT "memo FROM customer_123"',
      "SELECT '''it's memo FROM customer_123'''",
      String.raw`SELECT 'it\'s FROM customer_123'`,
      'SELECT 1 -- FROM customer_123',
      'SELECT 1 # FROM customer_123',
      'SELECT 1 /* FROM customer_123 */',
      "SELECT 'unfinished FROM customer_123",
    ];
    for (const query of literals) {
      await client()
        .query(query)
        .catch(() => {});
      await client().createQueryStream(query).toArray();
    }
    await client().query("SELECT 'a FROM b' FROM orders");
    const spans = await finished();
    const names = spans.map((span) => [
      span.name,
      span.attributes['db.query.summary'],
      span.attributes['db.query.text'],
    ]);
    expect(JSON.stringify(names)).not.toContain('customer_123');
    expect(JSON.stringify(names)).toContain('SELECT orders');
  });

  it('does not take the end of a name for FROM', async () => {
    await client().query('SELECT imported_from/* alias */ AS a FROM orders');
    await client().query('SELECT @from/* alias */ AS a FROM orders');
    const spans = await finished();
    expect(
      spans.filter((span) => span.name.includes('SELECT orders')),
    ).toHaveLength(2);
  });

  it('does not take what EXTRACT reads for a table', async () => {
    await client().query('SELECT EXTRACT(DAY FROM/* unit */ made) FROM orders');
    await client().query(
      'SELECT EXTRACT(WEEK(MONDAY) FROM DATE(made)) FROM orders',
    );
    await client().query('SELECT a IS NOT DISTINCT FROM b FROM orders');
    await client().query('SELECT `taken FROM here` FROM orders');
    await client().query('SELECT `id` FROM orders WHERE `status` = 1');
    await client().query('SELECT a.distinct FROM orders AS a');
    await client().query('-- report\rSELECT * FROM orders');
    const spans = await finished();
    expect(
      spans.filter((span) => span.name.includes('SELECT orders')),
    ).toHaveLength(7);
  });

  it('takes no keyword for a quoted table with a space', async () => {
    await client().query('SELECT * FROM `sales.orders archive` WHERE active');
    const spans = await finished();
    expect(spans.map((span) => span.name).join('\n')).not.toContain('WHERE');
  });

  it('knows the operation behind a leading comment', async () => {
    await client().query('/* billing */ -- run\nSELECT * FROM sales.orders');
    const spans = await finished();
    expect(spans.map((span) => span.name).join('\n')).toContain(
      'SELECT sales.orders',
    );
    expect(
      spans.map((span) => span.attributes['db.operation.name'] ?? ''),
    ).toContain('SELECT');
  });

  it.each([
    "SELECT * FROM `orders WHERE email = 'secret'",
    'SELECT * FROM `a b`,123,`c`',
    'SELECT * FROM `secret\\',
    "SELECT * FROM `orders WHERE email = 'secret' AND `x` = 1",
    'SELECT * FROM `orders -- secret',
    'SELECT * FROM `orders\nWHERE a = "secret" AND b = `c`',
  ])('masks what an open quoted name would hide: %s', async (query) => {
    const bigquery = new BigQuery({ projectId: 'p' });
    Object.assign(bigquery, {
      request: (_request: Request, reply: Reply) => reply(new Error('denied')),
    });
    await instrumentBigQuery(bigquery, { captureQueryText: 'sanitized' })
      .query(query)
      .catch(() => {});
    const spans = await finished();
    const texts = spans.map((span) => span.attributes['db.query.text']);
    expect(texts.join('\n')).toContain('SELECT * FROM');
    expect(texts.join('\n')).not.toMatch(/secret|123/);
  });

  it('keeps a quoted name in a sanitized query', async () => {
    const bigquery = new BigQuery({ projectId: 'p' });
    Object.assign(bigquery, {
      request: (_request: Request, reply: Reply) => reply(new Error('denied')),
    });
    await instrumentBigQuery(bigquery, { captureQueryText: 'sanitized' })
      .query('SELECT `Größe in m`, `net+tax (%)`, `0xABC123` FROM `my-p.d.t_*`')
      .catch(() => {});
    const spans = await finished();
    expect(spans.map((span) => span.attributes['db.query.text'])).toContain(
      'SELECT `Größe in m`, `net+tax (%)`, `0xABC123` FROM `my-p.d.t_*`',
    );
  });

  it('counts only the rows that BigQuery took', async () => {
    const bigquery = client();
    Object.assign(bigquery, {
      request: (_request: Request, reply: (...args: unknown[]) => void) =>
        reply(null, {
          insertErrors: [{ index: 1, errors: [{ reason: 'invalid' }] }],
        }),
    });
    await bigquery
      .dataset('d')
      .table('t')
      .insert([{ a: 1 }, { a: 'x' }], {
        skipInvalidRows: true,
        partialRetries: 0,
      })
      .catch(() => {});
    const spans = await finished();
    const span = spans.find(({ name }) => name.includes('INSERT'));
    expect(span?.attributes['gcp.bigquery.rows.affected']).toBe(1);
  });

  it('does not guess how many rows went in when BigQuery may refuse all', async () => {
    const bigquery = client();
    Object.assign(bigquery, {
      request: (_request: Request, reply: (...args: unknown[]) => void) =>
        reply(null, {
          insertErrors: [{ index: 1, errors: [{ reason: 'invalid' }] }],
        }),
    });
    await bigquery
      .dataset('d')
      .table('t')
      .insert([{ a: 1 }, { a: 'x' }], { partialRetries: 0 })
      .catch(() => {});
    const spans = await finished();
    const span = spans.find(({ name }) => name.includes('INSERT'));
    expect(span?.attributes).toMatchObject({ 'gcp.bigquery.insert.errors': 1 });
    expect(span?.attributes).not.toHaveProperty('gcp.bigquery.rows.affected');
  });

  it('leaves nothing of a literal in a sanitized query', async () => {
    const bigquery = new BigQuery({ projectId: 'p' });
    Object.assign(bigquery, {
      request: (_request: Request, reply: Reply) => reply(new Error('denied')),
    });
    await instrumentBigQuery(bigquery, { captureQueryText: 'sanitized' })
      .query(
        "SELECT '''it's secret''', a, 0xABC123, 1.5e-7 -- secret\nFROM t /* secret */",
      )
      .catch(() => {});
    const spans = await finished();
    const texts = spans.map((span) => span.attributes['db.query.text']);
    expect(texts.join('\n')).toContain('a, ?, ?');
    expect(texts.join('\n')).toContain('FROM t');
    expect(texts.join('\n')).not.toContain('secret');
  });

  it.each(['a promise', 'a callback'])(
    'counts the rows that an insert rejects, with %s',
    async (style) => {
      const bigquery = client();
      Object.assign(bigquery, {
        request: (_request: Request, reply: (...args: unknown[]) => void) =>
          reply(null, {
            insertErrors: [{ index: 1, errors: [{ reason: 'invalid' }] }],
          }),
      });
      const table = bigquery.dataset('d').table('t');
      const rows = [{ a: 1 }, { a: 'x' }];
      await (style === 'a promise'
        ? table.insert(rows).catch(() => {})
        : called((callback) => table.insert(rows, callback)));
      const spans = await finished();
      const span = spans.find(({ name }) => name.includes('INSERT'));
      expect(span?.attributes['gcp.bigquery.insert.errors']).toBe(1);
    },
  );

  it('answers createJob and createQueryJob', async () => {
    const [job] = await client().createQueryJob({ query: SQL });
    expect(job.id).toBeTypeOf('string');
    const [created] = await client().createJob({
      configuration: { query: { query: SQL } },
    });
    expect(created.id).toBeTypeOf('string');
  });

  it.each([
    ['jobs.query', { query: SQL }],
    // The SDK takes the createQueryJob path for these.
    ['a job', { query: SQL, dryRun: false, priority: 'BATCH' }],
  ])('answers query() run through %s', async (_path, query) => {
    const [rows] = await client().query(query);
    expect(rows).toEqual([{ value: 1 }]);
  });

  it('answers a callback in second and third place', async () => {
    const bigquery = client();
    const second = await called((done) => bigquery.query(SQL, done));
    const third = await called((done) => bigquery.query(SQL, {}, done));
    expect(second.slice(0, 2)).toEqual([null, [{ value: 1 }]]);
    expect(third.slice(0, 2)).toEqual([null, [{ value: 1 }]]);
  });

  it('hands a failure over in both styles, and marks the spans', async () => {
    const bigquery = client(true);
    await expect(bigquery.query(SQL)).rejects.toThrow('denied');
    const [error, job, response] = await called((done) =>
      bigquery.createQueryJob(SQL, done),
    );
    expect(error).toMatchObject({ message: 'denied' });
    expect(job).toBeNull();
    expect(response).toEqual({ failed: true });
    const spans = await finished();
    expect(spans.length).toBeGreaterThan(0);
    expect(new Set(spans.map((span) => span.status.code))).toEqual(
      new Set([2]),
    );
  });

  it('answers the table, dataset and job methods with callbacks', async () => {
    const bigquery = client();
    const dataset = bigquery.dataset('d');
    const table = dataset.table('t');
    table.metadata = { schema };
    const calls: Array<(done: Callback) => void> = [
      (done) => void table.insert([{ value: 1 }], done),
      (done) => void table.getRows(done),
      (done) => void table.createCopyJob(dataset.table('u'), done),
      (done) => void table.create(done),
      (done) => void table.delete(done),
      (done) => void bigquery.createDataset('e', done),
      (done) => void dataset.create(done),
      (done) => void dataset.delete(done),
      (done) => void bigquery.job('job-1').getQueryResults(done),
    ];
    for (const call of calls) {
      const [error] = await called(call);
      expect(error ?? null).toBeNull();
    }
    const spans = await finished();
    const names = spans.map((span) => span.name);
    for (const name of ['INSERT', 'SELECT', 'COPY', 'CREATE_TABLE'])
      expect(names).toContain(`${name} d.t`);
  });

  it('names the job behind a paged query', async () => {
    const bigquery = client();
    await called((done) =>
      bigquery.query(SQL, { autoPaginate: false, maxResults: 1 }, done),
    );
    await bigquery.query(SQL);
    const spans = await finished();
    const queries = spans.filter((span) => span.name === 'SELECT SELECT');
    expect(
      queries.map((span) => span.attributes[SEMATTRS_GCP_BIGQUERY_JOB_ID]),
    ).toEqual(['job-1', 'job-1']);
  });

  it('streams a query', async () => {
    let whileReading: Span | undefined;
    const rows: unknown[] = [];
    await new Promise((resolve, reject) => {
      client()
        .createQueryStream(SQL)
        .on('data', (value) => {
          whileReading = otelTrace.getActiveSpan();
          rows.push(value);
        })
        .on('error', reject)
        .on('end', resolve);
    });
    expect(rows).toEqual([{ value: 1 }]);
    const spans = await finished();
    const stream = spans.filter((span) => span.name.startsWith('QUERY_STREAM'));
    expect(stream).toHaveLength(1);
    expect(stream[0]?.attributes).toMatchObject({
      [SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED]: 1,
    });
    // What the SDK fetched for it belongs to it.
    const query = spans.find((span) => span.name === 'SELECT SELECT');
    expect(query?.parentSpanContext?.spanId).toBe(
      stream[0]?.spanContext().spanId,
    );
    expect(whileReading).toBeUndefined();
  });

  it('leaves what a stream’s listeners do to its reader', async () => {
    const stream = client().createQueryStream(SQL);
    let reader: string | undefined;
    const during: Array<string | undefined> = [];
    const active = () => otelTrace.getActiveSpan()?.spanContext().spanId;
    await trace.run('export', async () => {
      reader = active();
      await new Promise<void>((resolve) => {
        stream
          .on('data', () => during.push(active()))
          .on('end', () => {
            during.push(active());
            resolve();
          });
      });
    });
    expect(reader).toBeDefined();
    expect(during).toEqual([reader, reader]);
  });

  it('claims no success for a stream closed before its end', async () => {
    const stream = client().createQueryStream(SQL);
    await new Promise((resolve) => stream.on('close', resolve).destroy());
    await client().createQueryStream(SQL).toArray();
    const spans = await finished();
    const streams = spans.filter(({ name }) => name.startsWith('QUERY_STREAM'));
    expect(streams.map(({ status }) => status.code)).toEqual([
      SpanStatusCode.UNSET,
      SpanStatusCode.OK,
    ]);
  });

  it('keeps the rows of a stream read later', async () => {
    const stream = client().createQueryStream(SQL);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const rows: unknown[] = [];
    for await (const value of stream) rows.push(value);
    expect(rows).toEqual([{ value: 1 }]);
  });

  it('nests the SDK’s own calls, and nothing the callback does', async () => {
    const bigquery = client();
    await Promise.all([bigquery.query(SQL), bigquery.query('SELECT 2')]);
    const spans = await finished();
    const roots = spans.filter((span) => !span.parentSpanContext);
    expect(spans.length).toBeGreaterThan(2);
    expect(roots).toHaveLength(2);
    expect(new Set(roots.map((span) => span.spanContext().traceId)).size).toBe(
      2,
    );

    let inCallback: string | undefined;
    let outside: string | undefined;
    await trace.run('caller', async () => {
      outside = otelTrace.getActiveSpan()?.spanContext().spanId;
      await called((done) =>
        bigquery.query(SQL, (...args) => {
          inCallback = otelTrace.getActiveSpan()?.spanContext().spanId;
          done(...args);
        }),
      );
    });
    expect(outside).toBeDefined();
    expect(inCallback).toBe(outside);
  });
});
