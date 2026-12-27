/* eslint-disable @typescript-eslint/no-explicit-any */
// `any` stands for the client's own objects, whose methods are wrapped at runtime.

import type { BigQuery } from '@google-cloud/bigquery';
import { otelTrace as trace, type Span } from 'autotel';
import {
  SEMATTRS_DB_COLLECTION_NAME,
  SEMATTRS_DB_NAMESPACE,
  SEMATTRS_DB_QUERY_SUMMARY,
  SEMATTRS_GCP_BIGQUERY_CACHE_HIT,
  SEMATTRS_GCP_BIGQUERY_DESTINATION_TABLE,
  SEMATTRS_GCP_BIGQUERY_JOB_ID,
  SEMATTRS_GCP_BIGQUERY_ROWS_AFFECTED,
  SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED,
  SEMATTRS_GCP_BIGQUERY_TOTAL_BYTES_BILLED,
  SEMATTRS_GCP_BIGQUERY_TOTAL_BYTES_PROCESSED,
  SEMATTRS_GCP_BIGQUERY_TOTAL_SLOT_MS,
} from '../common/constants';
import { asString, readProperty } from '../values.js';
import {
  setInstrumentation,
  type BigQueryInstrumentationConfig,
} from './config';
import { instrumentCreateQueryStream } from './query-stream';
import {
  createQuerySummary,
  extractOperationType,
  queryAttributes,
} from './query-text';
import {
  extractLocation,
  extractProjectId,
  extractTableReference,
  tableName,
  traceMethod,
} from './trace-method';

export type {
  BigQueryInstrumentationConfig,
  BigQueryInstrumentationPluginOptions,
} from './config';

const DEFAULT_TRACER_NAME = 'autotel-plugins/bigquery';
const INSTRUMENTED_FLAG = '__autotelBigQueryInstrumented' as const;
const PROTOTYPE_INSTRUMENTED_FLAG =
  '__autotelBigQueryPrototypeInstrumented' as const;

/**
 * The job configuration keys BigQuery recognises, in the order we probe them.
 */
const JOB_CONFIGURATION_KINDS = ['load', 'query', 'copy', 'extract'] as const;

/**
 * Identifies which kind of job a createJob() configuration describes.
 */
function extractJobKind(options: any): string {
  const configuration = options?.configuration;
  if (configuration) {
    for (const kind of JOB_CONFIGURATION_KINDS) {
      if (configuration[kind]) return kind.toUpperCase();
    }
  }
  return 'JOB';
}

/**
 * BigQuery returns int64 statistics as strings over the REST API.
 */
function toNumber(
  value: string | number | null | undefined,
): number | undefined {
  if (value === undefined || value === null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Records job cost statistics on a span from whatever job metadata is already
 * present.
 *
 * Statistics only exist once a job has completed, and only for job kinds that
 * report them. Nothing is fetched — a job whose metadata has not been populated
 * simply contributes no cost attributes.
 */
function recordJobStatistics(span: Span, job: any): void {
  const statistics = job?.metadata?.statistics;
  if (!statistics) return;

  const query = statistics.query ?? {};

  const bytesProcessed = toNumber(
    query.totalBytesProcessed ?? statistics.totalBytesProcessed,
  );
  if (bytesProcessed !== undefined) {
    span.setAttribute(
      SEMATTRS_GCP_BIGQUERY_TOTAL_BYTES_PROCESSED,
      bytesProcessed,
    );
  }

  const bytesBilled = toNumber(query.totalBytesBilled);
  if (bytesBilled !== undefined) {
    span.setAttribute(SEMATTRS_GCP_BIGQUERY_TOTAL_BYTES_BILLED, bytesBilled);
  }

  const slotMs = toNumber(query.totalSlotMs ?? statistics.totalSlotMs);
  if (slotMs !== undefined) {
    span.setAttribute(SEMATTRS_GCP_BIGQUERY_TOTAL_SLOT_MS, slotMs);
  }

  if (query.cacheHit === true || query.cacheHit === false) {
    span.setAttribute(SEMATTRS_GCP_BIGQUERY_CACHE_HIT, query.cacheHit);
  }
}

/** Records which job answered: the job object's id, or the response's. */
function recordJobId(span: Span, response: any, job?: any): void {
  const jobId = job?.id ?? response?.jobReference?.jobId;
  if (jobId) span.setAttribute(SEMATTRS_GCP_BIGQUERY_JOB_ID, jobId);
}

/** For the methods that answer with `(job, response)`. */
const recordCreatedJob = (span: Span, [job, response]: any[]) =>
  recordJobId(span, response, job);

function recordRowsReturned(span: Span, [rows]: any[]): void {
  if (Array.isArray(rows))
    span.setAttribute(SEMATTRS_GCP_BIGQUERY_ROWS_RETURNED, rows.length);
}

/** What `query()` and `createQueryJob()` say of the query they are given. */
function describeQuery(
  self: any,
  [query, options]: any[],
  config: BigQueryInstrumentationConfig,
) {
  const queryText = asString(query) ?? asString(readProperty(query, 'query'));
  const summary = queryText ? createQuerySummary(queryText) : 'QUERY';
  return {
    operation: (queryText && extractOperationType(queryText)) || 'QUERY',
    target: summary,
    projectId: extractProjectId(self),
    location: extractLocation(self, options),
    attributes: {
      [SEMATTRS_DB_QUERY_SUMMARY]: summary,
      ...(queryText && queryAttributes(queryText, config)),
      [SEMATTRS_GCP_BIGQUERY_DESTINATION_TABLE]: tableName(
        extractTableReference(options?.destination),
      ),
    },
  };
}

/** What every method of a table says of it. */
function describeTable(table: any, options?: any) {
  const reference = extractTableReference(table);
  const client = table.dataset?.parent || table.parent;
  return {
    target: tableName(reference),
    projectId: extractProjectId(client),
    location: extractLocation(client, options),
    attributes: {
      [SEMATTRS_DB_NAMESPACE]: reference.datasetId,
      [SEMATTRS_DB_COLLECTION_NAME]: reference.tableId,
    },
  };
}

function instrumentClient(BigQuery: any): void {
  traceMethod(BigQuery, 'query', (self, args, config) => ({
    ...describeQuery(self, args, config),
    record: (span, results) => {
      recordRowsReturned(span, results);
      // The response comes last: `(rows, response)` or `(rows, nextQuery, response)`.
      recordJobId(span, results.at(-1));
    },
  }));

  traceMethod(BigQuery, 'createQueryJob', (self, [options], config) => {
    const query = describeQuery(self, [options, options], config);
    return {
      ...query,
      operation: `${query.operation}_JOB`,
      record: recordCreatedJob,
    };
  });

  // The way to load from Cloud Storage with an explicit configuration.
  traceMethod(BigQuery, 'createJob', (self, [options]) => {
    const { load, query, copy } = options?.configuration ?? {};
    return {
      operation: `${extractJobKind(options)}_JOB`,
      projectId: extractProjectId(self),
      location: extractLocation(self, options),
      attributes: {
        [SEMATTRS_GCP_BIGQUERY_DESTINATION_TABLE]: tableName(
          extractTableReference(
            load?.destinationTable ||
              query?.destinationTable ||
              copy?.destinationTable,
          ),
        ),
      },
      record: recordCreatedJob,
    };
  });

  traceMethod(BigQuery, 'createDataset', (self, [id, options], config) =>
    config.instrumentAdminOps
      ? {
          operation: 'CREATE_DATASET',
          target: id,
          projectId: extractProjectId(self),
          location: extractLocation(self, options),
          attributes: { [SEMATTRS_DB_NAMESPACE]: id },
        }
      : undefined,
  );
}

function instrumentDataset(Dataset: any): void {
  traceMethod(Dataset, 'create', (self, [options], config) =>
    config.instrumentAdminOps
      ? {
          operation: 'CREATE_DATASET',
          target: self.id,
          projectId: extractProjectId(self.parent),
          location: extractLocation(self.parent, options),
          attributes: { [SEMATTRS_DB_NAMESPACE]: self.id },
        }
      : undefined,
  );
  traceMethod(Dataset, 'delete', (self, _args, config) =>
    config.instrumentAdminOps
      ? {
          operation: 'DELETE_DATASET',
          target: self.id,
          projectId: extractProjectId(self.parent),
          attributes: { [SEMATTRS_DB_NAMESPACE]: self.id },
        }
      : undefined,
  );
}

function instrumentTable(Table: any): void {
  traceMethod(Table, 'insert', (self, [rows, options]) => {
    const rowCount = Array.isArray(rows) ? rows.length : 1;
    return {
      operation: 'INSERT',
      ...describeTable(self, options),
      record: (span) =>
        span.setAttribute(SEMATTRS_GCP_BIGQUERY_ROWS_AFFECTED, rowCount),
      // Rows that BigQuery rejects fail the call, with one error for each row.
      recordFailure: (span, cause) => {
        const rejected = readProperty(cause, 'errors');
        if (
          readProperty(cause, 'name') !== 'PartialFailureError' ||
          !Array.isArray(rejected)
        )
          return;
        span.setAttribute('gcp.bigquery.insert.errors', rejected.length);
        // Without it, one rejected row can make BigQuery refuse them all.
        if (readProperty(options, 'skipInvalidRows') === true)
          span.setAttribute(
            SEMATTRS_GCP_BIGQUERY_ROWS_AFFECTED,
            rowCount - rejected.length,
          );
      },
    };
  });

  traceMethod(Table, 'getRows', (self, [options]) => ({
    operation: 'SELECT',
    ...describeTable(self, options),
    record: recordRowsReturned,
  }));

  traceMethod(Table, 'createLoadJob', (self, [, metadata]) => {
    const table = describeTable(self, metadata);
    return {
      operation: 'LOAD',
      ...table,
      attributes: {
        ...table.attributes,
        'gcp.bigquery.source.format': metadata?.sourceFormat,
      },
      record: recordCreatedJob,
    };
  });

  traceMethod(Table, 'createCopyJob', (self, [destination, metadata]) => {
    const { target = 'unknown', ...source } = describeTable(self, metadata);
    return {
      operation: 'COPY',
      ...source,
      target,
      attributes: {
        [SEMATTRS_GCP_BIGQUERY_DESTINATION_TABLE]: tableName(
          extractTableReference(destination),
        ),
      },
      record: recordCreatedJob,
    };
  });

  traceMethod(Table, 'createExtractJob', (self, [destination, metadata]) => {
    const { target = 'unknown', ...source } = describeTable(self, metadata);
    return {
      operation: 'EXTRACT',
      ...source,
      target,
      attributes: {
        ...source.attributes,
        'gcp.bigquery.destination.uri':
          asString(destination) ??
          (Array.isArray(destination) ? destination[0] : undefined),
        'gcp.bigquery.destination.format':
          metadata?.destinationFormat || metadata?.format,
      },
      record: recordCreatedJob,
    };
  });

  for (const [method, operation] of [
    ['create', 'CREATE_TABLE'],
    ['delete', 'DELETE_TABLE'],
  ] as const)
    traceMethod(Table, method, (self, _args, config) => {
      if (!config.instrumentAdminOps) return;
      const { location: _location, ...table } = describeTable(self);
      return { operation, ...table };
    });
}

function instrumentJob(Job: any): void {
  traceMethod(Job, 'getQueryResults', (self, [options]) => ({
    operation: 'GET_QUERY_RESULTS',
    projectId: self.parent?.projectId || self.projectId,
    location: self.location || options?.location,
    attributes: {
      [SEMATTRS_GCP_BIGQUERY_JOB_ID]:
        self.id || self.metadata?.jobReference?.jobId,
    },
    record: (span, results) => {
      recordRowsReturned(span, results);
      recordJobStatistics(span, self);
    },
  }));

  // `createJob()` returns once BigQuery accepts the job; this is the wait for
  // it to finish, which is where a load spends its time.
  traceMethod(Job, 'promise', (self) => ({
    operation: 'JOB_WAIT',
    projectId: extractProjectId(self.parent || self),
    location: self.location,
    attributes: { [SEMATTRS_GCP_BIGQUERY_JOB_ID]: self.id },
    record: (span) => recordJobStatistics(span, self),
  }));
}

/** Instruments the class of an object the client makes, if it can make one. */
function instrumentClassOf(
  make: () => any,
  instrument: (constructor: any) => void,
): void {
  let sample: any;
  try {
    sample = make();
  } catch {
    // This client has no such object.
  }
  if (sample) instrument(sample.constructor);
}

/**
 * Instruments BigQuery with OpenTelemetry tracing.
 *
 * This function patches BigQuery, Dataset, Table, and Job methods to create spans
 * for all database operations. The instrumentation is idempotent - calling it multiple
 * times will only instrument once.
 *
 * @example
 * ```typescript
 * import { BigQuery } from '@google-cloud/bigquery';
 * import { init } from 'autotel';
 * import { instrumentBigQuery } from 'autotel-plugins/bigquery';
 *
 * init({ service: 'my-app' });
 *
 * const bigquery = new BigQuery({ projectId: 'my-project' });
 * instrumentBigQuery(bigquery);
 *
 * // All operations are automatically traced
 * const [rows] = await bigquery.query('SELECT * FROM my_dataset.users');
 * ```
 *
 * @example
 * ```typescript
 * // With configuration
 * instrumentBigQuery(bigquery, {
 *   captureQueryText: 'sanitized',
 *   includeQueryHash: true,
 *   instrumentAdminOps: true,
 * });
 * ```
 */
export function instrumentBigQuery(
  bigquery: BigQuery,
  config?: BigQueryInstrumentationConfig,
): BigQuery {
  if (!bigquery) {
    return bigquery;
  }

  // SAFETY: `any` for internal storage and prototype patching only; every
  // method is checked to exist before it is wrapped, and the public API stays typed.
  const bq = bigquery as any;

  // Check if already instrumented
  if (bq[INSTRUMENTED_FLAG]) {
    return bigquery;
  }

  const finalConfig: Required<BigQueryInstrumentationConfig> = {
    projectId: config?.projectId || '',
    location: config?.location || '',
    tracerName: config?.tracerName || DEFAULT_TRACER_NAME,
    captureQueryText: config?.captureQueryText || 'summary',
    maxQueryTextLength: config?.maxQueryTextLength || 1000,
    includeQueryHash: config?.includeQueryHash ?? true,
    instrumentAdminOps: config?.instrumentAdminOps ?? false,
    instrumentBqmlOps: config?.instrumentBqmlOps ?? false,
    instrumentRoutineOps: config?.instrumentRoutineOps ?? false,
  };

  const tracer = trace.getTracer(finalConfig.tracerName);

  setInstrumentation(bq, { config: finalConfig, tracer });

  // Get the BigQuery class constructor
  const BigQuery = bq.constructor;

  // Only patch prototypes once globally (prevent double-wrapping)
  if (!BigQuery[PROTOTYPE_INSTRUMENTED_FLAG]) {
    instrumentClient(BigQuery);
    instrumentClassOf(() => bq.dataset?.('__temp__'), instrumentDataset);
    instrumentClassOf(
      () => bq.dataset?.('__temp__').table('__temp__'),
      instrumentTable,
    );
    instrumentClassOf(() => bq.job?.('__temp__'), instrumentJob);

    BigQuery[PROTOTYPE_INSTRUMENTED_FLAG] = true;
  }

  // On the instance: the client's constructor assigns this method to itself.
  instrumentCreateQueryStream(bq);

  // Mark this instance as instrumented
  bq[INSTRUMENTED_FLAG] = true;

  return bigquery;
}

/**
 * Legacy export for backwards compatibility.
 * @deprecated Use `instrumentBigQuery` instead.
 */
export class BigQueryInstrumentation {
  constructor(private config?: BigQueryInstrumentationConfig) {}

  enable(bigquery: BigQuery): void {
    instrumentBigQuery(bigquery, this.config);
  }
}
