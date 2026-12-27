/* eslint-disable @typescript-eslint/no-explicit-any */
// `any` stands for the client's own objects, whose methods are wrapped at runtime.
import type { BigQueryOptions } from '@google-cloud/bigquery';
import type { Tracer } from 'autotel';

const INSTRUMENTATION_KEY = '__autotelBigQueryInstrumentation';

/** What `instrumentBigQuery()` keeps on the client it was given. */
export interface Instrumentation {
  config: BigQueryInstrumentationConfig;
  tracer: Tracer;
}

export function setInstrumentation(
  bigquery: any,
  instrumentation: Instrumentation,
): void {
  bigquery[INSTRUMENTATION_KEY] = instrumentation;
}

/** The instrumentation of the client a table, dataset or job belongs to. */
export function instrumentationOf(instance: any): Instrumentation | undefined {
  const owners = [instance, instance?.dataset?.parent, instance?.parent];
  return owners.find((owner) => owner?.[INSTRUMENTATION_KEY])?.[
    INSTRUMENTATION_KEY
  ];
}

/**
 * Plugin-only options for BigQuery instrumentation (not part of official BigQueryOptions).
 */
export interface BigQueryInstrumentationPluginOptions {
  /**
   * Custom tracer name (default: "autotel-plugins/bigquery").
   */
  tracerName?: string;

  /**
   * How to handle query text in spans:
   * - 'never': Don't capture any query text
   * - 'summary': Only capture low-cardinality summary (default)
   * - 'sanitized': Sanitize by replacing literals with ?
   * - 'raw': Capture raw query text (opt-in, not recommended for production)
   *
   * An error is recorded as BigQuery words it, which may quote the query or its
   * data, whatever is chosen here.
   * @default 'summary'
   */
  captureQueryText?: 'never' | 'summary' | 'sanitized' | 'raw';

  /**
   * Maximum length for captured query text. Queries longer than this will be truncated.
   * @default 1000
   */
  maxQueryTextLength?: number;

  /**
   * Whether to include a hash of the query for exact matching without exposing text.
   * @default true
   */
  includeQueryHash?: boolean;

  /**
   * Whether to instrument admin operations (dataset/table create, delete, metadata).
   * @default false
   */
  instrumentAdminOps?: boolean;

  /**
   * Whether to instrument BigQuery ML (model) operations.
   * @default false
   */
  instrumentBqmlOps?: boolean;

  /**
   * Whether to instrument routine (stored procedure/function) operations.
   * @default false
   */
  instrumentRoutineOps?: boolean;
}

/**
 * Configuration options for BigQuery instrumentation.
 * Uses official BigQueryOptions for projectId and location (same semantics as the BigQuery constructor).
 * All other fields are plugin-only options.
 */
export type BigQueryInstrumentationConfig = Pick<
  BigQueryOptions,
  'projectId' | 'location'
> &
  BigQueryInstrumentationPluginOptions;
