# Autotel Drizzle

OpenTelemetry instrumentation for Drizzle ORM.

## Compatibility

- **Requires `drizzle-orm >= 0.45.2`** (declared as a peer dependency).
- Node runtime only. For Drizzle running on Cloudflare D1 in a Worker, instrument the binding directly via `autotel-cloudflare/bindings`'s `instrumentD1` instead.

If you are pinned to an older Drizzle (for example 0.38.x):

- npm/pnpm will warn on install but the package will still resolve; the public callable surface (`instrumentDrizzleClient`, `instrumentDrizzle`) targets shapes that exist on 0.45+ and may misbehave on older versions.
- Either upgrade Drizzle, or skip this package and emit spans manually around your queries with `span()` from `autotel` (see the [autotel README](../autotel#span)).
- A backport is not currently planned: track the version in `package.json`.

## Philosophy

**autotel-drizzle only includes instrumentation for Drizzle ORM.**

1. **Has NO official OpenTelemetry package** (e.g., Drizzle ORM).

## Why This Approach?

With the `--import` pattern (Node.js 24+), using official OpenTelemetry packages **when they work** is simple:

```javascript
// instrumentation.mjs
import { init } from 'autotel';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';

init({
  service: 'my-app',
  instrumentations: [new PgInstrumentation()],
});
```

```bash
# Run with --import flag
tsx --import ./instrumentation.mjs src/index.ts
```

**Benefits of official packages (when they work):**

- ✅ Always up-to-date (maintained by OpenTelemetry)
- ✅ Complete feature coverage
- ✅ Battle-tested in production
- ✅ Zero maintenance burden
- ✅ More discoverable and trustworthy

## When to Use Official Packages

For databases/ORMs with **working** official instrumentation, **use those directly**:

- **PostgreSQL** → [`@opentelemetry/instrumentation-pg`](https://www.npmjs.com/package/@opentelemetry/instrumentation-pg)
- **MySQL** → [`@opentelemetry/instrumentation-mysql2`](https://www.npmjs.com/package/@opentelemetry/instrumentation-mysql2)
- **SQLite** → [`@opentelemetry/instrumentation-sqlite`](https://www.npmjs.com/package/@opentelemetry/instrumentation-sqlite)

## Installation

Install the package and **autotel**:

```bash
npm install autotel autotel-drizzle
```

### Drizzle ORM

Instrument Drizzle database operations with OpenTelemetry tracing. Drizzle doesn't have official instrumentation, so we provide it here.

```typescript
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { instrumentDrizzleClient } from 'autotel-drizzle';

const queryClient = postgres(process.env.DATABASE_URL!);
const db = drizzle({ client: queryClient });

// Instrument the database instance
instrumentDrizzleClient(db, {
  dbSystem: 'postgresql',
  dbName: 'myapp',
  peerName: 'db.example.com',
  peerPort: 5432,
  captureQueryText: true,
});

// All queries are now traced
await db.select().from(users).where(eq(users.id, 123));
```

**Supported databases:**

- PostgreSQL (node-postgres, postgres.js)
- MySQL (mysql2)
- SQLite (better-sqlite3, LibSQL/Turso)

**Functions:**

- `instrumentDrizzle(client, config)` - Instrument a database client/pool
- `instrumentDrizzleClient(db, config)` - Instrument a Drizzle database instance

**Configuration:**

```typescript
{
  dbSystem?: string           // Database type (postgresql, mysql, sqlite)
  dbName?: string            // Database name
  captureQueryText?: boolean // Capture SQL in spans (default: true)
  maxQueryTextLength?: number // Max SQL length (default: 1000)
  peerName?: string          // Database host
  peerPort?: number          // Database port
  explain?: 'plan' | 'analyze' | false // Capture the postgres query plan (default: false)
  semconv?: 'legacy' | 'stable' | 'dup' // Which attribute names to emit
  spanNaming?: 'drizzle' | 'semconv'    // Span name style (default: 'drizzle')
}
```

**Attribute names: `semconv`**

OpenTelemetry renamed the database attributes. `semconv` picks which names a span
carries, and defaults to whatever `OTEL_SEMCONV_STABILITY_OPT_IN` asks for, or
`'legacy'` when that is unset.

| Mode       | Emits                                                                  |
| ---------- | ---------------------------------------------------------------------- |
| `'legacy'` | `db.system`, `db.operation`, `db.name`, `db.statement`                 |
| `'stable'` | `db.system.name`, `db.operation.name`, `db.namespace`, `db.query.text` |
| `'dup'`    | both, so tools on either side of the rename read the same trace        |

`'dup'` is what the migration period is for: set it and nothing downstream has to
move at the same time as you.

**Span names: `spanNaming`**

`'drizzle'` (the default) names spans `drizzle.select`. `'semconv'` follows the
OpenTelemetry database convention, `{db.operation.name} {target}`, so
`SELECT comments`. The default stays put so existing dashboards and saved queries
keep working.

**Span Attributes:**

- `db.system` / `db.system.name` - Database type (postgresql, mysql, sqlite)
- `db.operation` / `db.operation.name` - Operation name (SELECT, INSERT, UPDATE, DELETE)
- `db.name` / `db.namespace` - Database name
- `db.statement` / `db.query.text` - SQL query text (if `captureQueryText: true`)
- `db.statement.hash` - Stable hash of the statement, present even when the text is suppressed
- `db.collection.name` - The table the statement is aimed at
- `net.peer.name` - Database host
- `net.peer.port` - Database port

### Finding an N+1

`db.statement.hash` is the cheapest N+1 detector you have. A route that loops a
query emits one span per iteration, all carrying the same hash, and none of them
individually slow. Group a trace's spans by it:

| `db.statement.hash` | `db.collection.name` | Spans |
| ------------------- | -------------------- | ----: |
| `16f2c9a04be7d1`    | `comments`           |   200 |
| `0a5e83d1c96b47`    | `posts`              |     1 |

One statement, run 200 times. Asking which span was slowest gives you a 1.7%
answer and sends you off to index a table that was never the problem. The
`find_repeated_queries` tool in `autotel-mcp` does this grouping for you.

## Drivers

Tested against postgres 16, mysql 8, and sqlite, driving each through drizzle's
own query builder, its relational API, and raw `db.execute`. Every driver below
emits one span per query, names the operation, and tags `db.collection.name`.

| Driver           | Queries | Transaction span | Query plans   |
| ---------------- | ------- | ---------------- | ------------- |
| `node-postgres`  | yes     | yes              | yes           |
| `postgres.js`    | yes     | yes              | yes           |
| `pglite`         | yes     | yes              | yes           |
| `mysql2`         | yes     | yes              | postgres only |
| `better-sqlite3` | yes     | yes, synchronous | postgres only |
| `libsql`         | yes     | yes              | postgres only |

Nothing about the instrumentation is dialect-specific except `explain`, which
sends postgres syntax and so turns itself off unless `dbSystem` is
`'postgresql'`. Table names are read from double-quoted, backtick-quoted, and
unquoted identifiers alike, so mysql groups by table the same way postgres does.

better-sqlite3 runs transactions synchronously and rejects a callback that
returns a promise. That is the driver's own rule and applies with or without
instrumentation; the wrapper keeps synchronous calls synchronous so those
transactions still commit.

## Query Plans

A span records what you asked postgres for. It does not record what postgres
did. Add an index and `db.statement` is unchanged, byte for byte, with the same
`db.statement.hash`; the duration moves and nothing on the span says why.

`explain` puts the planner's answer on the span:

```typescript
instrumentDrizzleClient(db, {
  dbSystem: 'postgresql',
  explain: 'analyze', // or 'plan' to plan without executing
});
```

The same query, before and after `CREATE INDEX`:

| Attribute                | Before           | After                            |
| ------------------------ | ---------------- | -------------------------------- |
| `db.statement.hash`      | `0c4a9f1e2b7d33` | `0c4a9f1e2b7d33`                 |
| `db.plan.hash`           | `1d07e5a9c4b2f8` | `08f3b6e1a7c5d2`                 |
| `db.plan.node`           | `Seq Scan`       | `Bitmap Heap Scan`               |
| `db.plan.indexes`        |                  | `idx_comments_post_id`           |
| `db.plan.full_scan`      | `true`           | `false`                          |
| `db.plan.rows_examined`  | `200199`         | `1001`                           |
| `db.plan.rows_returned`  | `1001`           | `1001`                           |
| `db.plan.blocks`         | `1861`           | `1005`                           |
| `db.plan.cost`           |                  | planner's total cost estimate    |
| `db.plan.rows_estimated` |                  | rows the planner expected        |
| `db.plan.execution_ms`   |                  | measured time (`'analyze'` only) |

An unchanged statement hash beside a changed plan hash is a planner decision.
Grouping `db.plan.indexes` by `db.statement.hash` answers which queries an index
is serving.

The attribute names and the hash come from `autotel-db`, which `autotel-mongodb`
uses too, so a Postgres `Seq Scan` and a MongoDB `COLLSCAN` both read as
`db.plan.full_scan: true` and one query can group them.

`rows_examined` counts at the leaves of the plan, and counts the rows a scan
read and discarded. A parent node reports the rows its children handed up, so
summing every level counts one row per level; and the rows an index saves you
from reading never appear in the rows the query returns. `blocks` counts cached
and disk reads together, because a scan that walks a table already in memory
still walked the table.

### Cost and safety

Both modes add a round trip per query, and `'analyze'` executes the statement a
second time to measure it. Both are off by default. Use them in development, in
CI, or behind a sample of production traffic.

- `'analyze'` runs on read-only statements only, so a traced insert never runs
  twice. A write is planned with a plain `EXPLAIN` instead, which runs nothing,
  and its span records `db.plan.mode: plan`. A leading `WITH` counts as a read
  only when no writing keyword appears anywhere in the statement, because
  `WITH gone AS (DELETE ... RETURNING *) SELECT` opens exactly like a read.
- Outside a transaction, the plan is collected before the span opens, so the
  extra round trip stays out of the duration the span reports.
- Only statements Postgres can explain are sent (`SELECT`, `WITH`, `INSERT`,
  `UPDATE`, `DELETE`, `MERGE`, `VALUES`, `TABLE`). DDL and the rest record
  `db.plan.status: unsupported` and send nothing.
- **Inside `db.transaction()`, nothing is ever sent on the transaction's own
  connection, and nothing the application sends is held back.** An `EXPLAIN`
  there could abort the transaction, and waiting for a plan before a
  statement reorders the transaction's statements against each other and
  against its `COMMIT` or `ROLLBACK`. So each statement goes out exactly when
  it would without instrumentation, and its plan is fetched alongside it from
  a separate pooled connection, inside a transaction that is always rolled
  back, with a 100ms lock timeout (the application's transaction may hold
  locks the `EXPLAIN` needs). The span ends at the statement's own end time.
  - `drizzle(pool)` (node-postgres `Pool`) and `drizzle(sql)` (postgres.js):
    plans are captured this way. node-postgres checks out a pooled connection;
    postgres.js reserves one with `sql.reserve()`. A statement whose table the
    transaction has locked records `db.plan.status: failed` with the lock
    timeout, and is not slowed.
  - A single node-postgres `Client`, an embedded database, or any other
    driver: there is no separate connection, so statements inside a
    transaction record `db.plan.status: unsupported`. The same statements
    outside a transaction are planned as usual.
  - A transaction is recognised by its connection, not by which session issued
    the statement, so this holds for `drizzle(client)` (where the transaction
    reuses the session it was given) and for nested transactions. Open
    transactions through `db.transaction()` when explain is on.
- Explains outside a transaction through a node-postgres `Pool` check a
  connection out and hand it back clean, so a failing `EXPLAIN` (a missing
  privilege) never costs a pooled connection.
- A failed `EXPLAIN` never fails the query. The span records
  `db.plan.status: failed` and the reason in `db.plan.error`, with any quoted
  values, documents and key details stripped from it.
- Postgres only. With another `dbSystem`, spans record
  `db.plan.status: unsupported` rather than reading as if explain were off.
- Postgres plans each statement with the values you ran it with, including the
  ones you pass to `execute()` for `sql.placeholder()`.
- Postgres plans each `EXPLAIN` from scratch, and may reuse a generic plan for
  your named prepared statement. With `'analyze'`, compare the span's duration
  with `db.plan.execution_ms`. If the span takes much longer, check
  `generic_plans` in `pg_prepared_statements`.
- Plans also carry `db.plan.stages`, `db.plan.mode`, and
  `db.plan.blocking_sort` (a `Sort` node).
- Inside a transaction the plan comes from a separate pooled connection, so it
  cannot see the transaction's uncommitted changes: rows it has inserted or
  deleted, tables it has created. The plan describes the query against the
  committed data, and a statement on a table the transaction created records
  `db.plan.status: failed`.

## Testing

```bash
pnpm test
POSTGRES_TEST_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres pnpm test:integration
```

The integration suite runs drizzle over postgres.js and node-postgres against a
real server, and checks plans outside and inside `db.transaction()`.

## Security Considerations

### Query Text Capture

By default, Drizzle instrumentation captures SQL text which may contain sensitive data:

```typescript
// Disable SQL capture to prevent PII leakage
instrumentDrizzleClient(db, {
  captureQueryText: false,
});
```

## See also

- [autotel](../autotel): Node SDK that this package builds on
- [autotel-cloudflare](../autotel-cloudflare): instrument D1 directly when running Drizzle on Workers
- [autotel-edge](../autotel-edge): vendor-agnostic edge foundation

## License

Apache-2.0
