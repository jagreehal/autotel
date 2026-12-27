import {
  planUnavailableAttributes,
  planAttributes as toPlanAttributes,
  type PlanAttributes,
  type QueryPlan,
} from 'autotel-db';
import {
  parseExplainResponse,
  type DriverValue,
  type ExplainPayload,
  type QueryClient,
} from './boundary';
import { extractOperation } from './statement';

/**
 * How much the query planner is asked to reveal.
 *
 * - `'plan'` runs `EXPLAIN`, which plans the statement without running it. One
 *   extra round trip per query, nothing executed twice.
 * - `'analyze'` runs `EXPLAIN (ANALYZE, BUFFERS)`, which executes the
 *   statement a second time to measure it. It reports the rows actually read
 *   rather than the planner's estimate, and it is restricted to read-only
 *   statements so an insert or update never runs twice.
 *
 * Both modes double the round trips to the database. Turn them on in
 * development, in CI, or behind a sample of production traffic.
 */
export type ExplainMode = 'plan' | 'analyze';

/**
 * A statement that only reads. `EXPLAIN ANALYZE` executes what it measures, so
 * anything that could write is never run through it: the cost of being wrong
 * here is a duplicated insert, not a missing attribute.
 *
 * Leading CTEs are the trap. `WITH x AS (...) SELECT` reads, while
 * `WITH x AS (DELETE ... RETURNING *) SELECT` deletes, and both open with the
 * same keyword, so a WITH statement qualifies only when no writing keyword
 * appears anywhere in it.
 */
function isReadOnlyStatement(queryText: string): boolean {
  const operation = extractOperation(queryText);

  return (
    (operation === 'SELECT' || operation === 'WITH') &&
    !WRITE_KEYWORDS.test(queryText)
  );
}

const WRITE_KEYWORDS =
  /\b(?:INSERT|UPDATE|DELETE|MERGE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE)\b/iu;

function buildExplainStatement(mode: ExplainMode, queryText: string): string {
  const options =
    mode === 'analyze' ? 'ANALYZE, BUFFERS, FORMAT JSON' : 'FORMAT JSON';

  return `EXPLAIN (${options}) ${queryText}`;
}

/** Postgres nodes that read every input row before returning the first. */
const SORT_NODES = new Set(['Sort', 'Incremental Sort']);

/**
 * Reads a decoded Postgres plan as autotel-db's {@link QueryPlan}, which owns
 * the attribute names, so a Postgres plan and a MongoDB one land on a span the
 * same way. The set is deliberately small: enough to answer whether an index
 * was used, how much of the table was read, and whether the plan changed,
 * without shipping the whole tree.
 */
function planAttributes(
  payload: ExplainPayload,
  mode: ExplainMode,
): PlanAttributes {
  const [root] = payload.nodes;

  if (root === undefined) {
    return {};
  }

  const plan: QueryPlan = {
    nodes: [],
    fullScan: false,
    blockingSort: false,
    mode,
    indexes: [],
    cost: root.totalCost,
    rowsEstimated: root.planRows,
  };
  let rowsExamined = 0;

  for (const node of payload.nodes) {
    if (node.nodeType !== undefined) {
      plan.nodes.push(node.nodeType);
      plan.fullScan ||= node.nodeType === 'Seq Scan';
      plan.blockingSort ||= SORT_NODES.has(node.nodeType);
    }

    if (
      node.indexName !== undefined &&
      !plan.indexes.includes(node.indexName)
    ) {
      plan.indexes.push(node.indexName);
    }

    // Rows examined is counted at the leaves only. A parent node reports the
    // rows its children handed up, so adding every level together counts the
    // same row once per level of the tree.
    if (node.isLeaf) {
      rowsExamined += node.actualRows;
      // Rows the scan read and then threw away. This is the gap an index
      // closes, and it is invisible in the row count the query returns.
      rowsExamined += node.rowsRemovedByFilter;
      rowsExamined += node.rowsRemovedByIndexRecheck;
    }
  }

  if (mode === 'analyze') {
    plan.rowsExamined = rowsExamined;
    plan.rowsReturned = root.actualRows;
    // The root's buffers already include every node below it. Cached blocks
    // count as work: reporting only the blocks read from disk shows zero for a
    // table that happens to be in memory, which reads as "touched nothing"
    // when the scan walked the whole heap.
    plan.blocks = root.sharedHitBlocks + root.sharedReadBlocks;
    plan.executionMs = payload.executionMs;
  }

  return toPlanAttributes(plan);
}

/**
 * Statements Postgres can EXPLAIN. Anything else (DDL, `SET`, `COPY`) is
 * rejected by EXPLAIN with an error, so it is never sent.
 */
const EXPLAINABLE = new Set([
  'SELECT',
  'WITH',
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'VALUES',
  'TABLE',
]);

interface ExplainRequest {
  mode: ExplainMode;
  queryText: string;
  /** Called only when EXPLAIN is sent; a missing placeholder value throws. */
  readParams: () => DriverValue[];
  /** Inside a transaction, a connection apart from the transaction's own. */
  client: QueryClient | undefined;
  inTransaction: boolean;
}

/**
 * Runs EXPLAIN for a statement about to run and returns the attributes for
 * its span. Never throws: a plan is commentary on a query, and failing to
 * collect it must never fail the query.
 */
export async function collectPlan({
  mode: requested,
  queryText,
  readParams,
  client,
  inTransaction,
}: ExplainRequest): Promise<PlanAttributes> {
  if (!EXPLAINABLE.has(extractOperation(queryText) ?? '')) {
    return planUnavailableAttributes('unsupported', { mode: requested });
  }

  // ANALYZE executes the statement, so a write is planned without running
  // it: the plan still shows the scan, only the measured counts are absent.
  const mode: ExplainMode =
    requested === 'analyze' && !isReadOnlyStatement(queryText)
      ? 'plan'
      : requested;

  if (client === undefined) {
    return inTransaction
      ? planUnavailableAttributes('unsupported', { mode })
      : planUnavailableAttributes('failed', {
          mode,
          error: 'no client to run EXPLAIN on',
        });
  }

  try {
    const result = await client.query(
      buildExplainStatement(mode, queryText),
      readParams(),
    );
    const payload = parseExplainResponse(result);

    if (payload === undefined) {
      return planUnavailableAttributes('failed', {
        mode,
        error: 'EXPLAIN returned no plan autotel-drizzle reads',
      });
    }

    return planAttributes(payload, mode);
  } catch (error) {
    // An unplannable statement, a permissions error, a lock the transaction
    // holds: the query still runs and its span says why it has no plan.
    return planUnavailableAttributes('failed', {
      mode,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
