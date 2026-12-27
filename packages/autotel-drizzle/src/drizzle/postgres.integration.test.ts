import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { drizzle as drizzleNodePostgres } from 'drizzle-orm/node-postgres';
import {
  integer,
  pgTable,
  serial,
  type PgDatabase,
  type PgQueryResultHKT,
} from 'drizzle-orm/pg-core';
import { drizzle as drizzlePostgresJs } from 'drizzle-orm/postgres-js';
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import postgres from 'postgres';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { instrumentDrizzleClient } from './index';

/**
 * Query plans against a real server, through both postgres drivers drizzle
 * supports, outside and inside a transaction:
 * `POSTGRES_TEST_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres pnpm test:integration`.
 */
const url = process.env.POSTGRES_TEST_URL;

const items = pgTable('autotel_drizzle_items', {
  id: serial('id').primaryKey(),
  groupId: integer('group_id').notNull(),
});

const exporter = new InMemorySpanExporter();
const tracerProvider = new TracerProvider({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});

/** The spans for statements on the test table, oldest first. */
function itemSpans() {
  return exporter
    .getFinishedSpans()
    .filter((span) =>
      String(span.attributes['db.statement']).includes('autotel_drizzle_items'),
    );
}

type Connection = {
  db: PgDatabase<PgQueryResultHKT>;
  close: () => Promise<void>;
};

const drivers = {
  'postgres.js': () => {
    const client = postgres(url!, { max: 4, onnotice: () => {} });
    return { db: drizzlePostgresJs({ client }), close: () => client.end() };
  },
  'node-postgres': () => {
    const pool = new pg.Pool({ connectionString: url, max: 4 });
    return {
      db: drizzleNodePostgres({ client: pool }),
      close: () => pool.end(),
    };
  },
} satisfies Record<string, () => Connection>;

describe.skipIf(!url).each(Object.entries(drivers))(
  'explain through %s',
  (_name, connect) => {
    let db: Connection['db'];
    let close: Connection['close'];

    beforeAll(async () => {
      ({ db, close } = connect());
      await db.execute(sql`drop table if exists autotel_drizzle_items`);
      await db.execute(
        sql`create table autotel_drizzle_items (id serial primary key, group_id int not null)`,
      );
      await db.execute(
        sql`insert into autotel_drizzle_items (group_id) select g % 10 from generate_series(1, 1000) g`,
      );
      instrumentDrizzleClient(db, {
        dbSystem: 'postgresql',
        explain: 'analyze',
        tracerProvider,
      });
    });

    afterAll(async () => {
      await db?.execute(sql`drop table if exists autotel_drizzle_items`);
      await close?.();
    });

    beforeEach(() => exporter.reset());

    it('puts the plan on a query outside a transaction', async () => {
      const rows = await db.select().from(items).where(eq(items.groupId, 3));
      expect(rows).toHaveLength(100);

      const [span] = itemSpans();
      expect(span?.attributes['db.plan.status']).toBe('captured');
      expect(span?.attributes['db.plan.node']).toBe('Seq Scan');
      expect(span?.attributes['db.plan.rows_returned']).toBe(100);
      expect(span?.attributes['db.plan.hash']).toEqual(expect.any(String));
    });

    it('plans a prepared query with the values it was executed with', async () => {
      const prepared = db
        .select()
        .from(items)
        .where(eq(items.groupId, sql.placeholder('group')))
        .prepare('autotel_items_by_group');

      expect(await prepared.execute({ group: 3 })).toHaveLength(100);
      expect(await prepared.execute({ group: -1 })).toHaveLength(0);

      expect(
        itemSpans().map((span) => [
          span.attributes['db.plan.status'],
          span.attributes['db.plan.rows_returned'],
        ]),
      ).toEqual([
        ['captured', 100],
        ['captured', 0],
      ]);
    });

    it('leaves a missing placeholder value for drizzle to report', async () => {
      const prepared = db
        .select()
        .from(items)
        .where(eq(items.groupId, sql.placeholder('group')))
        .prepare('autotel_items_missing_value');

      await expect(prepared.execute()).rejects.toThrow(
        'No value for placeholder "group" was provided',
      );

      const [span] = itemSpans();
      expect(span?.attributes['db.plan.status']).toBe('failed');
    });

    it('plans a query inside a transaction on a connection of its own', async () => {
      const rows = await db.transaction(async (tx) => {
        await tx.insert(items).values({ groupId: 42 });
        return tx.select().from(items).where(eq(items.groupId, 42));
      });
      expect(rows).toHaveLength(1);

      // Inside a transaction the plan is fetched alongside the statement, and the
      // span ends once both have settled, which can be after the commit.
      const select = await vi.waitFor(() => {
        const found = itemSpans().find(
          (span) => span.attributes['db.operation'] === 'SELECT',
        );
        if (!found) throw new Error('no SELECT span yet');
        return found;
      });
      expect(select.attributes['db.transaction']).toBe(true);
      expect(select.attributes['db.plan.status']).toBe('captured');
      expect(select.attributes['db.plan.node']).toBe('Seq Scan');

      // The EXPLAIN ran in a rolled-back transaction of its own, so the
      // application's insert landed exactly once.
      expect(
        await db.select().from(items).where(eq(items.groupId, 42)),
      ).toHaveLength(1);
    });

    it('plans a write without running it twice', async () => {
      await db.insert(items).values({ groupId: 77 });
      const insert = itemSpans().find(
        (span) => span.attributes['db.operation'] === 'INSERT',
      );
      expect(insert?.attributes['db.plan.mode']).toBe('plan');
      expect(insert?.attributes['db.plan.status']).toBe('captured');

      const counted = await db
        .select()
        .from(items)
        .where(eq(items.groupId, 77));
      expect(counted).toHaveLength(1);
    });
  },
);
