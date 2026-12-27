/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  asDriverObject,
  asFunction,
  asQueryClient,
  isolatedExplainClient,
  isDriverObject,
  readFlag,
  readMethod,
  readObject,
  readDirectParams,
  readPreparedParams,
  readConnection,
  readQueryClient,
  readQueryText,
  type DriverObject,
  type DriverValue,
  type QueryCallback,
  type QueryClient,
} from './boundary';
import { SpanKind, trace, type TracerProvider } from '@opentelemetry/api';
import {
  SEMATTRS_DB_COLLECTION_NAME,
  SEMATTRS_DB_NAME,
  SEMATTRS_DB_NAMESPACE,
  SEMATTRS_DB_OPERATION,
  SEMATTRS_DB_OPERATION_NAME,
  SEMATTRS_DB_QUERY_TEXT,
  SEMATTRS_DB_STATEMENT,
  SEMATTRS_DB_STATEMENT_HASH,
  SEMATTRS_DB_SYSTEM,
  SEMATTRS_DB_SYSTEM_NAME,
  SEMATTRS_NET_PEER_NAME,
  SEMATTRS_NET_PEER_PORT,
} from '../common/constants';
import { finalizeSpan, runWithSpan } from 'autotel/trace-helpers';
import { hashStatement, planUnavailableAttributes } from 'autotel-db';
import { collectPlan, type ExplainMode } from './explain';
import { executeWithSpan, runAlongsidePlan, thenAfter } from './span-lifecycle';
import {
  extractOperation,
  extractTableName,
  sanitizeQueryText,
} from './statement';

export type { ExplainMode } from './explain';

const TRANSACTION_ATTRIBUTE = 'db.transaction';
const REENTRY_FLAG = `${'__autotelDrizzleInstrumented'}:running` as const;

const DEFAULT_TRACER_NAME = 'autotel-plugins/drizzle';
const DEFAULT_DB_SYSTEM = 'postgresql';
const INSTRUMENTED_FLAG = '__autotelDrizzleInstrumented' as const;
const PREPARED_QUERY_METHODS = [
  'all',
  'execute',
  'get',
  'run',
  'values',
] as const;

type AttributeValue = string | number | boolean | string[];
type AttributeMap = Record<string, AttributeValue>;

/**
 * Drizzle's driver objects, as this instrumentation reaches into them. Their
 * members are read through the guarded accessors in ./boundary, because drizzle
 * exports no types for the dialect-specific classes being wrapped.
 */
type InstrumentableObject = DriverObject;

type DrizzleSessionLike = DriverObject;

/**
 * Which OpenTelemetry database attribute names to emit.
 *
 * The database conventions were renamed (`db.statement` became
 * `db.query.text`, `db.system` became `db.system.name`, and so on) and the
 * old names still ship by default so existing dashboards keep working.
 *
 * - `'legacy'` emits the old names only.
 * - `'stable'` emits the current names only.
 * - `'dup'` emits both, which is what the migration period is for.
 *
 * Left unset, this follows OpenTelemetry's own switch,
 * `OTEL_SEMCONV_STABILITY_OPT_IN`: `database` selects `'stable'` and
 * `database/dup` selects `'dup'`.
 */
export type SemconvMode = 'legacy' | 'stable' | 'dup';

/**
 * How a query span is named.
 *
 * - `'drizzle'` names it after the library, `drizzle.select`.
 * - `'semconv'` follows OpenTelemetry's database span convention,
 *   `{db.operation.name} {target}`, so `SELECT comments`.
 */
export type SpanNamingMode = 'drizzle' | 'semconv';

export interface InstrumentDrizzleConfig {
  tracerName?: string;
  dbSystem?: string;
  dbName?: string;
  captureQueryText?: boolean;
  maxQueryTextLength?: number;
  peerName?: string;
  peerPort?: number;
  /**
   * Capture the postgres query plan on each span, so a trace records what the
   * database did and not only what it was asked for. Off by default. Ignored
   * unless `dbSystem` is `'postgresql'`.
   */
  explain?: ExplainMode | false;
  /**
   * Which database attribute names to emit. Defaults to whatever
   * `OTEL_SEMCONV_STABILITY_OPT_IN` asks for, and to `'legacy'` when that is
   * unset.
   */
  semconv?: SemconvMode;
  /**
   * How query spans are named. Defaults to `'drizzle'`, which keeps the
   * `drizzle.select` names existing dashboards and saved queries are built on.
   * `'semconv'` switches to the OpenTelemetry convention, `SELECT comments`.
   */
  spanNaming?: SpanNamingMode;
  /**
   * Where spans are created. Defaults to the globally registered provider,
   * which is what an application wants. Pass one to send this client's spans
   * to a provider of your own, or to hand a test a provider it can read back.
   */
  tracerProvider?: TracerProvider;
  /**
   * Open a span around each transaction, covering the whole callback rather
   * than the statements inside it. That span is how long the transaction held
   * its connection and its locks, including the time your code spent between
   * statements. On by default.
   */
  traceTransactions?: boolean;
}

interface ResolvedConfig {
  tracerProvider?: TracerProvider;
  semconv: SemconvMode;
  spanNaming: SpanNamingMode;
  traceTransactions: boolean;
  tracerName: string;
  dbSystem: string;
  dbName?: string;
  captureQueryText: boolean;
  maxQueryTextLength: number;
  peerName?: string;
  peerPort?: number;
  explain: ExplainMode | false;
  /** What the caller asked for, before the postgres-only rule. */
  explainRequested: ExplainMode | false;
}

interface InstrumentationState {
  tracer: ReturnType<typeof trace.getTracer>;
  config: ResolvedConfig;
  /** Fallback client for EXPLAIN when the traced object carries none. */
  explainClient?: QueryClient;
  /** A pooled connection apart from any transaction, for EXPLAIN inside one. */
  isolatedExplainClient?: QueryClient;
}

interface MethodInstrumentationOptions {
  flagSuffix: string;
  queryText: (args: any[]) => string | undefined;
  callbackStyle?: 'last-arg';
  extraAttributes?: AttributeMap;
  /** Bound values for the statement, so EXPLAIN plans the query as it runs. */
  explainParams: (args: DriverValue[]) => DriverValue[];
  /**
   * Skip the span when this object is already running one of its own traced
   * methods. See the guard in instrumentMethod.
   */
  guardReentry?: boolean;
}

/** How a method that takes the statement itself hands over SQL and values. */
const DIRECT_QUERY = {
  queryText: (args: DriverValue[]) => readQueryText(args[0]),
  explainParams: readDirectParams,
  callbackStyle: 'last-arg',
} as const;

/**
 * Reads OpenTelemetry's own migration switch. The spec defines
 * `OTEL_SEMCONV_STABILITY_OPT_IN` as a comma-separated list, where `database`
 * means emit the current names and `database/dup` means emit both.
 */
function semconvFromEnvironment(): SemconvMode {
  const optIn = process.env.OTEL_SEMCONV_STABILITY_OPT_IN;

  if (!optIn) {
    return 'legacy';
  }

  const entries = new Set(optIn.split(',').map((entry) => entry.trim()));

  if (entries.has('database/dup')) {
    return 'dup';
  }

  if (entries.has('database')) {
    return 'stable';
  }

  return 'legacy';
}

function resolveConfig(config?: InstrumentDrizzleConfig): ResolvedConfig {
  return {
    tracerName: config?.tracerName ?? DEFAULT_TRACER_NAME,
    dbSystem: config?.dbSystem ?? DEFAULT_DB_SYSTEM,
    dbName: config?.dbName,
    captureQueryText: config?.captureQueryText ?? true,
    maxQueryTextLength: config?.maxQueryTextLength ?? 1000,
    peerName: config?.peerName,
    peerPort: config?.peerPort,
    tracerProvider: config?.tracerProvider,
    semconv: config?.semconv ?? semconvFromEnvironment(),
    spanNaming: config?.spanNaming ?? 'drizzle',
    traceTransactions: config?.traceTransactions ?? true,
    // EXPLAIN output is parsed as postgres JSON, so other dialects opt out
    // rather than sending syntax their server would reject.
    explain:
      (config?.dbSystem ?? DEFAULT_DB_SYSTEM) === 'postgresql'
        ? (config?.explain ?? false)
        : false,
    explainRequested: config?.explain ?? false,
  };
}

function getState(config?: InstrumentDrizzleConfig): InstrumentationState {
  const resolved = resolveConfig(config);
  return {
    config: resolved,
    tracer:
      resolved.tracerProvider?.getTracer(resolved.tracerName) ??
      trace.getTracer(resolved.tracerName),
  };
}

/**
 * The sessions hanging off a drizzle database or transaction. Drivers expose
 * one at `.session`, `._.session`, or both, and both names can point at the
 * same object, so the caller sees each session once.
 */
function readSessions(target: DriverValue): DriverObject[] {
  if (!isDriverObject(target)) {
    return [];
  }

  const found: DriverObject[] = [];
  const direct = readObject(target, 'session');
  const underscore = readObject(target, '_');
  const nested =
    underscore === undefined ? undefined : readObject(underscore, 'session');

  for (const session of [direct, nested]) {
    if (session !== undefined && !found.includes(session)) {
      found.push(session);
    }
  }

  return found;
}

/** Records that this object's methods are wrapped, so a repeat call is a no-op. */
function markInstrumented(target: DriverObject): void {
  target[INSTRUMENTED_FLAG] = true;
}

/** The receiver a wrapped driver method was called on. */
function readSelf(self: DriverValue): DriverObject | undefined {
  return isDriverObject(self) ? self : undefined;
}

function getFlagKey(suffix: string): string {
  return `${INSTRUMENTED_FLAG}:${suffix}`;
}

/**
 * True once prepareQuery on this object has been wrapped, including by an
 * earlier instrumentDrizzleClient() call. Read the flag rather than the return
 * value of instrumentPrepareQuery, which reports "wrapped just now" and goes
 * false on every repeat call.
 */
function hasInstrumentedPrepareQuery(target: InstrumentableObject): boolean {
  return Boolean(target[getFlagKey('prepareQuery')]);
}

const QUERY_ENTRY_FLAGS = [
  'prepareQuery',
  'session:query',
  'session:execute',
  'transaction:query',
  'transaction:execute',
] as const;

/**
 * True when some method on this object already opens a span for the queries it
 * runs. Callers use it to decide whether the layer above needs to trace, so it
 * has to answer "is instrumented", not "was instrumented on this call": every
 * instrument* function returns false the second time it runs, and a drizzle
 * transaction target gets visited twice (once from the wrapped db.transaction,
 * once from the wrapped session.transaction).
 */
function coversQueries(target: InstrumentableObject): boolean {
  return QUERY_ENTRY_FLAGS.some((suffix) =>
    Boolean(target[getFlagKey(suffix)]),
  );
}

/**
 * The connection EXPLAIN runs on outside a transaction: the client drizzle
 * hangs off the prepared query, else the one from `db.$client`. The driver
 * object is returned too, since readQueryClient wraps it afresh each call
 * and only the object itself identifies the connection.
 */
function resolveExplainClient(
  target: DriverValue,
  state: InstrumentationState,
): { client: QueryClient; connection?: object } | undefined {
  const own = readQueryClient(target);
  if (own && isDriverObject(target)) {
    return { client: own, connection: readConnection(target) };
  }
  return state.explainClient ? { client: state.explainClient } : undefined;
}

/**
 * How many transactions are open on each connection. Whether a statement runs
 * inside a transaction is a fact about its connection, not about which
 * wrapper it came through: drizzle(pgClient) runs a transaction on the same
 * session it was given, whose methods were wrapped as ordinary queries, and
 * on one connection every statement sent while a transaction is open runs
 * inside it.
 */
const openTransactions = new WeakMap<object, number>();

/** The connections a drizzle transaction object runs on. */
function transactionConnections(tx: DriverValue): DriverObject[] {
  if (!isDriverObject(tx)) return [];
  const found: DriverObject[] = [];
  for (const holder of [tx, ...readSessions(tx)]) {
    const connection = readConnection(holder);
    if (connection !== undefined && !found.includes(connection)) {
      found.push(connection);
    }
  }
  return found;
}

/** Marks a transaction open on `connections`; the returned function closes it. */
function openTransaction(connections: object[]): () => void {
  for (const connection of connections) {
    openTransactions.set(
      connection,
      (openTransactions.get(connection) ?? 0) + 1,
    );
  }
  return () => {
    for (const connection of connections) {
      const depth = (openTransactions.get(connection) ?? 1) - 1;
      if (depth > 0) openTransactions.set(connection, depth);
      else openTransactions.delete(connection);
    }
  };
}

/**
 * Semconv asks for `{db.operation.name} {target}`, which reads better in any
 * OTel-native UI and groups by table for free. The default stays on the
 * library-prefixed name so nobody's existing dashboard changes under them.
 */
function buildSpanName(
  mode: SpanNamingMode,
  operation: string | undefined,
  table: string | undefined,
): string {
  if (mode === 'semconv') {
    if (operation === undefined) return 'query';
    return table === undefined ? operation : `${operation} ${table}`;
  }
  return operation ? `drizzle.${operation.toLowerCase()}` : 'drizzle.query';
}

function buildSpan(
  state: InstrumentationState,
  queryText: string | undefined,
  extraAttributes?: AttributeMap,
) {
  const operation = queryText ? extractOperation(queryText) : undefined;
  // The table is read from the SQL rather than the query builder, so raw
  // db.execute() calls are grouped by table alongside builder calls.
  const table = queryText ? extractTableName(queryText) : undefined;
  const spanName = buildSpanName(state.config.spanNaming, operation, table);
  const span = state.tracer.startSpan(spanName, { kind: SpanKind.CLIENT });
  const { semconv } = state.config;
  const legacy = semconv !== 'stable';
  const stable = semconv !== 'legacy';

  /** Writes one value under whichever names the configured mode asks for. */
  const setRenamed = (
    legacyKey: string,
    stableKey: string,
    value: AttributeValue,
  ) => {
    if (legacy) {
      span.setAttribute(legacyKey, value);
    }

    if (stable) {
      span.setAttribute(stableKey, value);
    }
  };

  setRenamed(
    SEMATTRS_DB_SYSTEM,
    SEMATTRS_DB_SYSTEM_NAME,
    state.config.dbSystem,
  );

  if (operation) {
    setRenamed(SEMATTRS_DB_OPERATION, SEMATTRS_DB_OPERATION_NAME, operation);
  }

  if (state.config.dbName !== undefined) {
    setRenamed(SEMATTRS_DB_NAME, SEMATTRS_DB_NAMESPACE, state.config.dbName);
  }

  if (queryText !== undefined) {
    // The hash always lives on the span, even when captureQueryText is off for
    // privacy or size, so query grouping still works.
    span.setAttribute(SEMATTRS_DB_STATEMENT_HASH, hashStatement(queryText));

    if (table !== undefined) {
      span.setAttribute(SEMATTRS_DB_COLLECTION_NAME, table);
    }
  }

  if (state.config.captureQueryText && queryText !== undefined) {
    const statement = sanitizeQueryText(
      queryText,
      state.config.maxQueryTextLength,
    );

    setRenamed(SEMATTRS_DB_STATEMENT, SEMATTRS_DB_QUERY_TEXT, statement);
  }

  if (state.config.peerName !== undefined) {
    span.setAttribute(SEMATTRS_NET_PEER_NAME, state.config.peerName);
  }

  if (state.config.peerPort !== undefined) {
    span.setAttribute(SEMATTRS_NET_PEER_PORT, state.config.peerPort);
  }

  if (extraAttributes) {
    for (const [key, value] of Object.entries(extraAttributes)) {
      span.setAttribute(key, value);
    }
  }

  return span;
}

function instrumentMethod(
  target: InstrumentableObject,
  methodName: string,
  state: InstrumentationState,
  options: MethodInstrumentationOptions,
): boolean {
  const originalMethod = readMethod(target, methodName);

  if (originalMethod === undefined) {
    return false;
  }

  const flagKey = getFlagKey(options.flagSuffix);

  if (readFlag(target, flagKey)) {
    return false;
  }

  target[methodName] = function instrumentedMethod(
    this: any,
    ...incomingArgs: any[]
  ) {
    const args = [...incomingArgs];
    // Some drivers take a node-style callback as their final argument. It is
    // popped so the span can finish when the driver calls it.
    const trailing =
      options.callbackStyle === 'last-arg'
        ? asFunction(args.at(-1))
        : undefined;
    const callback =
      trailing === undefined ? undefined : (args.pop(), trailing);

    // A prepared query can run one of its own traced methods to do the work of
    // another. better-sqlite3 and bun-sqlite both answer all() by calling
    // this.values(), which traced one round trip as two spans. The flag is set
    // and cleared around the synchronous call, which is the only shape this
    // delegation takes: the async dialects hand off to a different object, and
    // clearing before any promise settles leaves concurrent executions of a
    // reused prepared statement with a span each.
    if (options.guardReentry && target[REENTRY_FLAG]) {
      return originalMethod.call(this, ...incomingArgs);
    }

    const queryText = options.queryText(args);

    const { explain } = state.config;

    if (explain && queryText !== undefined && !callback) {
      const explainClient = resolveExplainClient(readSelf(this), state);
      const inTransaction =
        options.extraAttributes?.[TRANSACTION_ATTRIBUTE] === true ||
        (explainClient?.connection !== undefined &&
          openTransactions.has(explainClient.connection));
      const planQuery = () =>
        collectPlan({
          mode: explain,
          queryText,
          readParams: () => options.explainParams(args),
          client: inTransaction
            ? state.isolatedExplainClient
            : explainClient?.client,
          inTransaction,
        });

      if (inTransaction) {
        // Inside a transaction the statement goes out exactly when it would
        // without instrumentation. Waiting for a plan first, even one from
        // another connection, reorders the transaction's statements against
        // each other and against its COMMIT or ROLLBACK. So the plan is
        // fetched alongside, and the span ends at the statement's own end
        // time once both have settled.
        const span = buildSpan(state, queryText, options.extraAttributes);
        return runAlongsidePlan(span, planQuery(), () =>
          originalMethod.call(this, ...args),
        );
      }

      // Outside a transaction the plan is collected before the span opens,
      // so the round trip that fetches it stays out of the duration.
      return planQuery().then((planAttributes) =>
        executeWithSpan(
          buildSpan(state, queryText, {
            ...options.extraAttributes,
            ...planAttributes,
          }),
          () => originalMethod.call(this, ...args),
        ),
      );
    }

    // Explain was asked for but cannot run here: a dialect other than
    // postgres, or a callback-style call. Say so, rather than leave a span
    // that reads as if explain were off.
    const unexplained =
      state.config.explainRequested && queryText !== undefined
        ? planUnavailableAttributes('unsupported', {
            mode: state.config.explainRequested,
          })
        : undefined;
    const span = buildSpan(state, queryText, {
      ...options.extraAttributes,
      ...unexplained,
    });

    if (callback) {
      return runWithSpan(span, () => {
        const wrappedCallback: QueryCallback = (error, result) => {
          finalizeSpan(span, error);
          callback(error, result);
        };

        try {
          return originalMethod.call(this, ...args, wrappedCallback);
        } catch (error) {
          finalizeSpan(span, error);
          throw error;
        }
      });
    }

    return executeWithSpan(span, () => {
      if (!options.guardReentry) {
        return originalMethod.call(this, ...args);
      }

      target[REENTRY_FLAG] = true;

      try {
        return originalMethod.call(this, ...args);
      } finally {
        target[REENTRY_FLAG] = false;
      }
    });
  };

  target[flagKey] = true;
  return true;
}

function instrumentPreparedQuery(
  prepared: DriverValue,
  state: InstrumentationState,
  querySource: DriverValue,
  extraAttributes?: AttributeMap,
): boolean {
  if (!isDriverObject(prepared)) {
    return false;
  }

  let instrumented = false;
  const queryText = readQueryText(querySource);

  for (const methodName of PREPARED_QUERY_METHODS) {
    instrumented =
      instrumentMethod(prepared, methodName, state, {
        flagSuffix: `prepared:${methodName}`,
        queryText: () => queryText,
        extraAttributes,
        guardReentry: true,
        explainParams: ([values]) => readPreparedParams(querySource, values),
      }) || instrumented;
  }

  return instrumented;
}

function instrumentPrepareQuery(
  target: DrizzleSessionLike,
  state: InstrumentationState,
  extraAttributes?: AttributeMap,
): boolean {
  const originalPrepareQuery = readMethod(target, 'prepareQuery');

  if (originalPrepareQuery === undefined) {
    return false;
  }

  const flagKey = getFlagKey('prepareQuery');

  if (readFlag(target, flagKey)) {
    return false;
  }

  target.prepareQuery = function instrumentedPrepareQuery(
    this: any,
    ...prepareArgs: any[]
  ) {
    const prepared = originalPrepareQuery.call(this, ...prepareArgs);
    instrumentPreparedQuery(prepared, state, prepareArgs[0], extraAttributes);
    return prepared;
  };

  target[flagKey] = true;
  return true;
}

function instrumentTransactionTarget(
  target: DriverValue,
  state: InstrumentationState,
): boolean {
  if (!isDriverObject(target)) {
    return false;
  }

  const transactionAttributes = { [TRANSACTION_ATTRIBUTE]: true };
  let instrumented = false;

  // The transaction's own session goes first. A drizzle transaction carries a
  // session bound to the transaction's connection, and tx.execute() dispatches
  // into it, so the parent's direct methods are wrapped only when no session
  // below them took the job.
  let sessionInstrumented = false;

  for (const session of readSessions(target)) {
    instrumentTransactionTarget(session, state);
    sessionInstrumented = coversQueries(session) || sessionInstrumented;
  }

  instrumented = sessionInstrumented || instrumented;

  // SAFETY: a transaction target exposes the same session surface as the
  // connection it was opened on; only prepareQuery is read from it.
  instrumented =
    instrumentPrepareQuery(
      target as DrizzleSessionLike,
      state,
      transactionAttributes,
    ) || instrumented;

  if (!sessionInstrumented && !hasInstrumentedPrepareQuery(target)) {
    instrumented =
      instrumentMethod(target, 'query', state, {
        flagSuffix: 'transaction:query',
        ...DIRECT_QUERY,
        extraAttributes: transactionAttributes,
      }) || instrumented;

    instrumented =
      instrumentMethod(target, 'execute', state, {
        flagSuffix: 'transaction:execute',
        ...DIRECT_QUERY,
        extraAttributes: transactionAttributes,
      }) || instrumented;
  }

  return instrumented;
}

function instrumentSession(
  session: DrizzleSessionLike,
  state: InstrumentationState,
  allowDirectMethods = true,
): boolean {
  let instrumented = false;

  // prepareQuery is claimed first. PgSession.prototype.execute() compiles the
  // statement and then dispatches to this.prepareQuery(), so a session that
  // exposes both routes one round trip through two wrappable methods.
  instrumented = instrumentPrepareQuery(session, state) || instrumented;

  // `allowDirectMethods` is false when this object sits above a session that
  // is already instrumented. drizzle funnels db.execute() and tx.execute()
  // into that session, so wrapping both layers traces one query twice: once
  // here (before the SQL template has been compiled, so the span carries no
  // db.statement and no db.operation) and once on the session below.
  if (allowDirectMethods && !hasInstrumentedPrepareQuery(session)) {
    instrumented =
      instrumentMethod(session, 'query', state, {
        flagSuffix: 'session:query',
        ...DIRECT_QUERY,
      }) || instrumented;

    instrumented =
      instrumentMethod(session, 'execute', state, {
        flagSuffix: 'session:execute',
        ...DIRECT_QUERY,
      }) || instrumented;
  }

  // Only the layer that owns the queries wraps transaction. db.transaction()
  // calls session.transaction(), so wrapping both would nest one transaction
  // span inside an identical one.
  const originalTransaction = readMethod(session, 'transaction');

  if (allowDirectMethods && originalTransaction !== undefined) {
    const flagKey = getFlagKey('session:transaction');

    if (!readFlag(session, flagKey)) {
      session.transaction = function instrumentedTransaction(
        this: DriverValue,
        ...transactionArgs: DriverValue[]
      ): DriverValue {
        const [rawCallback, ...restArgs] = transactionArgs;
        const callback = asFunction(rawCallback);

        if (callback === undefined) {
          return originalTransaction.call(this, ...transactionArgs);
        }

        // Opened as the callback starts (that is when the connection is
        // known) and closed only once drizzle's transaction() has settled,
        // after its COMMIT or ROLLBACK.
        const closers: Array<() => void> = [];
        const wrappedCallback = (
          tx: DriverValue,
          ...callbackArgs: DriverValue[]
        ) => {
          instrumentTransactionTarget(tx, state);
          closers.push(openTransaction(transactionConnections(tx)));
          return callback.call(this, tx, ...callbackArgs);
        };

        const runTransaction = () =>
          thenAfter(
            () => originalTransaction.call(this, wrappedCallback, ...restArgs),
            () => {
              for (const close of closers) close();
            },
          );

        if (!state.config.traceTransactions) {
          return runTransaction();
        }

        // This span covers the whole callback, so it measures how long the
        // transaction held its connection and its locks. That includes the
        // time your own code spent between statements, which is the part a
        // per-statement span cannot show you.
        const span = state.tracer.startSpan('drizzle.transaction', {
          kind: SpanKind.CLIENT,
        });

        span.setAttribute(TRANSACTION_ATTRIBUTE, true);

        if (state.config.dbName !== undefined) {
          span.setAttribute(
            state.config.semconv === 'stable'
              ? SEMATTRS_DB_NAMESPACE
              : SEMATTRS_DB_NAME,
            state.config.dbName,
          );
        }

        return executeWithSpan(span, runTransaction);
      };

      session[flagKey] = true;
      instrumented = true;
    }
  }

  if (instrumented) {
    session[INSTRUMENTED_FLAG] = true;
  }

  return instrumented;
}

export function instrumentDrizzle<TClient>(
  client: TClient,
  config?: InstrumentDrizzleConfig,
): TClient {
  const target = asDriverObject(client);

  if (target === undefined) {
    return client;
  }

  const state = getState(config);
  let instrumented = false;

  instrumented =
    instrumentMethod(target, 'query', state, {
      flagSuffix: 'client:query',
      ...DIRECT_QUERY,
    }) || instrumented;

  instrumented =
    instrumentMethod(target, 'execute', state, {
      flagSuffix: 'client:execute',
      ...DIRECT_QUERY,
    }) || instrumented;

  if (instrumented) {
    markInstrumented(target);
  }

  return client;
}

export function instrumentDrizzleClient<TDb>(
  db: TDb,
  config?: InstrumentDrizzleConfig,
): TDb {
  const target = asDriverObject(db);

  if (target === undefined) {
    return db;
  }

  if (readFlag(target, INSTRUMENTED_FLAG)) {
    return db;
  }

  const state = getState(config);
  state.explainClient = asQueryClient(target.$client);
  state.isolatedExplainClient = isolatedExplainClient(target.$client);
  let instrumented = false;

  // The real session objects go first. Whether one of them was instrumented
  // decides if the db-level execute()/query() would duplicate work: drizzle
  // routes every db.execute() through session.prepareQuery(), so tracing both
  // layers emits two spans for one round trip.
  let sessionInstrumented = false;

  for (const session of readSessions(target)) {
    instrumented = instrumentSession(session, state) || instrumented;
    sessionInstrumented = coversQueries(session) || sessionInstrumented;
  }

  // SAFETY: some drivers expose the session's methods on the db object itself
  // rather than under `.session`; instrumentSession probes for each method
  // before wrapping it, so a db without them is left untouched.
  instrumented =
    instrumentSession(target, state, !sessionInstrumented) || instrumented;

  // Intentionally do NOT instrument db.$client here. The raw client (e.g.
  // pg.Pool) is the same object that drizzle's session invokes internally from
  // its prepared query's execute(). Wrapping both layers produces nested
  // duplicate spans for every query. Users who need to trace a standalone
  // client without a drizzle wrapper should call `instrumentDrizzle` directly.

  if (instrumented) {
    markInstrumented(target);
  }

  return db;
}
