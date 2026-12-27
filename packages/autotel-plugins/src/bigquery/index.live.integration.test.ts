/**
 * Live BigQuery suite: runs against a real project, skipped unless
 * GOOGLE_CLOUD_PROJECT is set. Uses Application Default Credentials and only
 * public datasets, so the free sandbox (no billing account) is enough.
 *
 *   gcloud auth application-default login
 *   GOOGLE_CLOUD_PROJECT=my-sandbox pnpm --filter autotel-plugins test:integration bigquery
 *
 * Not through the root script: Turbo does not pass GOOGLE_CLOUD_PROJECT on.
 *
 * Each test prints the span tree it produced, so the real SDK's call graph
 * (query() -> createQueryJob/jobs.query -> getQueryResults) is visible.
 */
import { BigQuery } from '@google-cloud/bigquery';
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { instrumentBigQuery } from './index';
import {
  SEMATTRS_DB_SYSTEM_NAME,
  SEMATTRS_GCP_BIGQUERY_JOB_ID,
  SEMATTRS_GCP_BIGQUERY_CACHE_HIT,
  SEMATTRS_GCP_BIGQUERY_TOTAL_BYTES_PROCESSED,
} from '../common/constants';

const projectId = process.env.GOOGLE_CLOUD_PROJECT;
const SHAKESPEARE =
  'SELECT word, SUM(word_count) AS total FROM `bigquery-public-data.samples.shakespeare` GROUP BY word ORDER BY total DESC LIMIT 10';
// 100 MB cap: the shakespeare table is ~6 MB, so a runaway query fails instead of billing.
const MAX_BYTES = '100000000';

describe.skipIf(!projectId)('BigQuery live (sandbox)', () => {
  const exporter = new InMemorySpanExporter();
  let bigquery: BigQuery;

  beforeAll(() => {
    init({
      service: 'bigquery-live-test',
      sampling: 'development',
      spanProcessor: new SimpleSpanProcessor({ exporter }),
    });
    bigquery = instrumentBigQuery(new BigQuery({ projectId }), {
      location: 'US',
    });
  });

  beforeEach(() => {
    exporter.reset();
  });

  const finished = () => exporter.getFinishedSpans();
  const printTree = (label: string) => {
    const spans = finished();
    const ids = new Set(spans.map((s) => s.spanContext().spanId));
    const lines = spans.map((s) => {
      const parent = s.parentSpanContext?.spanId;
      const depth = parent && ids.has(parent) ? '  ' : '';
      return `${depth}${s.name} ${JSON.stringify(s.attributes)} status=${s.status.code}`;
    });
    console.log(`--- ${label}\n${lines.join('\n')}`);
  };
  const bigquerySpans = () =>
    finished().filter(
      (s) => s.attributes[SEMATTRS_DB_SYSTEM_NAME] === 'gcp.bigquery',
    );

  it('query() traces a successful SELECT', async () => {
    const [rows] = await bigquery.query({ query: 'SELECT 1 AS value' });
    printTree('query SELECT 1');
    expect(rows).toEqual([{ value: 1 }]);
    expect(bigquerySpans().length).toBeGreaterThan(0);
    expect(bigquerySpans().every((s) => s.status.code !== 2)).toBe(true);
  });

  it('createQueryJob + getQueryResults records job id and statistics', async () => {
    const [job] = await bigquery.createQueryJob({
      query: SHAKESPEARE,
      useQueryCache: false,
      maximumBytesBilled: MAX_BYTES,
    });
    const [rows] = await job.getQueryResults();
    await job.getMetadata();
    printTree('createQueryJob uncached');
    console.dir(job.metadata.statistics, { depth: null });

    expect(rows).toHaveLength(10);
    const jobSpan = bigquerySpans().find((s) =>
      s.name.startsWith('SELECT_JOB'),
    );
    expect(jobSpan?.attributes[SEMATTRS_GCP_BIGQUERY_JOB_ID]).toBe(job.id);
  });

  it('job.promise() reports bytes processed and cache hit', async () => {
    const [job] = await bigquery.createQueryJob({
      query: SHAKESPEARE,
      maximumBytesBilled: MAX_BYTES,
    });
    await job.promise();
    printTree('job.promise');
    const wait = bigquerySpans().find((s) => s.name === 'JOB_WAIT');
    expect(wait).toBeDefined();
    expect(wait?.attributes[SEMATTRS_GCP_BIGQUERY_CACHE_HIT]).toBeTypeOf(
      'boolean',
    );
    expect(
      wait?.attributes[SEMATTRS_GCP_BIGQUERY_TOTAL_BYTES_PROCESSED],
    ).toBeTypeOf('number');
  });

  it('dry run returns without a job to wait for', async () => {
    const [job] = await bigquery.createQueryJob({
      query: SHAKESPEARE,
      dryRun: true,
    });
    printTree('dry run');
    console.dir(job.metadata?.statistics, { depth: null });
    expect(bigquerySpans().length).toBeGreaterThan(0);
  });

  it.each([
    ['invalid SQL', 'SELEC 1'],
    [
      'missing table',
      'SELECT * FROM `bigquery-public-data.samples.no_such_table`',
    ],
  ])('%s marks the span as an error', async (label, query) => {
    await expect(bigquery.query({ query })).rejects.toThrow();
    printTree(label);
    expect(bigquerySpans().some((s) => s.status.code === 2)).toBe(true);
  });

  it('callback API traces like the promise API', async () => {
    await new Promise<void>((resolve, reject) => {
      bigquery.query({ query: 'SELECT 1 AS value' }, (err) =>
        err ? reject(err) : resolve(),
      );
    });
    printTree('callback');
    expect(bigquerySpans().length).toBeGreaterThan(0);
  });

  it('concurrent queries stay in separate traces', async () => {
    await Promise.all([
      bigquery.query({ query: 'SELECT 1 AS a' }),
      bigquery.query({ query: 'SELECT 2 AS b' }),
    ]);
    printTree('concurrent');
    const roots = bigquerySpans().filter((s) => !s.parentSpanContext);
    expect(roots).toHaveLength(2);
    expect(new Set(roots.map((s) => s.spanContext().traceId)).size).toBe(2);
  });
});
