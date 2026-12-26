/* eslint-disable @typescript-eslint/no-explicit-any */
// `any` stands for the client's own objects, whose methods are wrapped at runtime.
import type { Attributes } from '@opentelemetry/api';
import { context, SpanKind, type Span } from 'autotel';
import { finalizeSpan, runWithSpan } from 'autotel/trace-helpers';
import {
  SEMATTRS_DB_OPERATION_NAME,
  SEMATTRS_DB_SYSTEM_NAME,
  SEMATTRS_GCP_BIGQUERY_JOB_LOCATION,
  SEMATTRS_GCP_BIGQUERY_PROJECT_ID,
} from '../common/constants';
import { asFunction, clientResult, type UnknownFunction } from '../values.js';
import {
  instrumentationOf,
  type BigQueryInstrumentationConfig,
  type Instrumentation,
} from './config';

const DB_SYSTEM_NAME = 'gcp.bigquery';

/**
 * Extracts project ID from BigQuery instance.
 */
export function extractProjectId(bigquery: any): string | undefined {
  try {
    return bigquery.projectId || bigquery.options?.projectId;
  } catch {
    return undefined;
  }
}

/**
 * Extracts location from BigQuery instance or query options.
 */
export function extractLocation(
  bigquery: any,
  options?: any,
): string | undefined {
  try {
    return options?.location || bigquery.location || bigquery.options?.location;
  } catch {
    return undefined;
  }
}

/** What extractTableReference() answers with. */
interface ExtractTableReferenceResult {
  datasetId?: string;
  tableId?: string;
  projectId?: string;
}

/**
 * Extracts dataset and table identifiers from various BigQuery objects.
 */
export function extractTableReference(obj: any): ExtractTableReferenceResult {
  try {
    // Plain API reference, e.g. a job configuration's destinationTable
    if (obj.tableId) {
      return {
        projectId: obj.projectId,
        datasetId: obj.datasetId,
        tableId: obj.tableId,
      };
    }

    // Direct properties
    if (obj.dataset?.id || obj.parent?.id) {
      return {
        projectId: obj.dataset?.parent?.projectId || obj.parent?.projectId,
        datasetId: obj.dataset?.id || obj.parent?.datasetId,
        tableId: obj.id,
      };
    }

    // From metadata
    if (obj.metadata?.tableReference) {
      return obj.metadata.tableReference;
    }

    return {};
  } catch {
    return {};
  }
}

/** `dataset.table`, or as much of it as is known. */
export function tableName({
  datasetId,
  tableId,
}: ExtractTableReferenceResult): string | undefined {
  return tableId && datasetId ? `${datasetId}.${tableId}` : tableId;
}

/** What the span of one call says. Attributes without a value are left out. */
export interface TracedCall {
  operation: string;
  target?: string;
  projectId?: string;
  location?: string;
  attributes?: Attributes;
  /** Gets what the method resolves with, or the callback's results. */
  record?: (span: Span, results: any[]) => void;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- whatever the client failed with; only read.
  recordFailure?: (span: Span, cause: unknown) => void;
}

/** Starts the span of a BigQuery operation. */
export function startSpan(
  { config, tracer }: Instrumentation,
  { operation, target, projectId, location, attributes }: TracedCall,
): Span {
  const span = tracer.startSpan(target ? `${operation} ${target}` : operation, {
    kind: SpanKind.CLIENT,
    attributes: withoutEmpty({
      [SEMATTRS_DB_SYSTEM_NAME]: DB_SYSTEM_NAME,
      [SEMATTRS_DB_OPERATION_NAME]: operation,
      [SEMATTRS_GCP_BIGQUERY_PROJECT_ID]: projectId || config.projectId,
      [SEMATTRS_GCP_BIGQUERY_JOB_LOCATION]: location || config.location,
    }),
  });
  for (const [key, value] of Object.entries(withoutEmpty(attributes)))
    span.setAttribute(key, value);
  return span;
}

function withoutEmpty(attributes: Attributes = {}) {
  return Object.fromEntries(
    Object.entries(attributes).flatMap(([key, value]) =>
      value ? [[key, value]] : [],
    ),
  );
}

/**
 * Calls a client method and ends `span` with its outcome, whichever way the
 * caller takes it: a promise, or a callback as the last argument. The SDK's own
 * methods call each other with callbacks, so one must never be dropped.
 *
 * `record` gets what the method resolves with, or the callback's arguments
 * after the error.
 */
function callTraced(
  span: Span,
  client: any,
  method: UnknownFunction,
  args: any[],
  record?: (results: any[]) => void,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- whatever the client failed with; only read.
  recordFailure?: (cause: unknown) => void,
): any {
  let settled = false;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- whatever the client failed with; only recorded.
  const settle = (cause?: unknown, results: any[] = []) => {
    if (settled) return;
    settled = true;
    if (cause) recordFailure?.(cause);
    else record?.(results);
    finalizeSpan(span, cause);
  };
  // Anything can be thrown, and `finalizeSpan` reads a falsy cause as success.
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- whatever the client failed with; only recorded.
  const fail = (cause: unknown) => settle(cause || new Error(String(cause)));

  // As the SDK finds it: the last argument that is not undefined.
  const last = args.findLastIndex((arg) => arg !== undefined);
  const callback = asFunction(args[last]);
  let passed = args;
  if (callback) {
    // What the callback goes on to do is the caller's work, not this span's.
    const resume = context.bind(context.active(), callback);
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- handed to the caller's callback as it came.
    passed = args.with(last, (error: unknown, ...results: any[]) => {
      settle(error, results);
      return resume(error, ...results);
    });
  }

  return runWithSpan(span, () => {
    try {
      const result = method.apply(client, passed);
      if (callback) return result;
      return clientResult<any>(result).then(
        (value) => {
          settle(undefined, Array.isArray(value) ? value : [value]);
          return value;
        },
        // oxlint-disable-next-line anti-slop/no-unknown-parameters -- rethrown as it came.
        (error: unknown) => {
          fail(error);
          throw error;
        },
      );
    } catch (error) {
      fail(error);
      throw error;
    }
  });
}

/**
 * Wraps a method of a client class so that each call has a span. `describe`
 * says what is on it; an instance without instrumentation, or a call that
 * `describe` answers with nothing, goes to the client as it is.
 */
export function traceMethod(
  owner: any,
  name: string,
  describe: (
    self: any,
    args: any[],
    config: BigQueryInstrumentationConfig,
  ) => TracedCall | undefined,
): void {
  const original = asFunction(owner.prototype[name]);
  if (!original) return;

  owner.prototype[name] = function (this: any, ...args: any[]): any {
    const instrumentation = instrumentationOf(this);
    const call =
      instrumentation && describe(this, args, instrumentation.config);
    if (!call) return original.apply(this, args);

    const span = startSpan(instrumentation, call);
    return callTraced(
      span,
      this,
      original,
      args,
      (results) => call.record?.(span, results),
      // oxlint-disable-next-line anti-slop/no-unknown-parameters -- whatever the client failed with; only read.
      (cause: unknown) => call.recordFailure?.(span, cause),
    );
  };
}
