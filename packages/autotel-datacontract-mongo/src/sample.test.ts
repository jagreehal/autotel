import type { DataContract } from 'autotel-datacontract';
import { expect, it } from 'vitest';
import { auditMongo, type MongoDbLike } from './index.js';

const now = Date.UTC(2026, 11, 3);
const recent = new Date(now - 1000);
const old = new Date(now - 10 * 86_400_000);
const dbWith = (
  docs: Record<string, unknown>[],
  name = 'events',
): MongoDbLike => ({
  listCollections: () => ({ toArray: async () => [{ name }] }),
  collection: () => ({ aggregate: () => ({ toArray: async () => docs }) }),
});
const contractWith = (property: string): DataContract => ({
  apiVersion: 'v3.1.0',
  kind: 'DataContract',
  id: 'events',
  version: '1.0.0',
  status: 'active',
  schema: [
    { name: 'events', properties: [{ name: 'at', logicalType: 'timestamp' }] },
  ],
  slaProperties: [{ property, element: 'events.at', value: 1, unit: 'd' }],
});

it('does not declare freshness breached when the partial sample misses a recent document', async () => {
  const [report] = await auditMongo(contractWith('freshness'), {
    db: dbWith([{ at: old }, { at: recent }]),
    sampleSize: 1,
    now: () => now,
  });
  expect(report!.sla[0]!.status).toBe('unknown');
  expect(report!.status).toBe('incomplete');
});

it('does not declare retention kept when the partial sample misses an old document', async () => {
  const [report] = await auditMongo(contractWith('retention'), {
    db: dbWith([{ at: recent }, { at: old }]),
    sampleSize: 1,
    now: () => now,
  });
  expect(report!.sla[0]!.status).toBe('unknown');
  expect(report!.status).toBe('incomplete');
});

it('lets a sampled freshness keep or retention breach stand', async () => {
  const docs = [{ at: recent }, { at: old }];
  const [fresh] = await auditMongo(contractWith('freshness'), {
    db: dbWith(docs),
    sampleSize: 1,
    now: () => now,
  });
  expect(fresh!.sla[0]!.status).toBe('kept');
  const [kept] = await auditMongo(contractWith('retention'), {
    db: dbWith([{ at: old }, { at: recent }]),
    sampleSize: 1,
    now: () => now,
  });
  expect(kept!.sla[0]!.status).toBe('breached');
});
it('leaves an unproven unique-key promise incomplete on a partial sample', async () => {
  const contract: DataContract = {
    apiVersion: 'v3.1.0',
    kind: 'DataContract',
    id: 'customers',
    version: '1.0.0',
    status: 'active',
    schema: [
      {
        name: 'customers',
        properties: [{ name: 'email', logicalType: 'string', unique: true }],
      },
    ],
  };
  // A possible $sample result from a collection containing two copies of a@example.com.
  // The second document proves this is a partial read; only the first is validated.
  const db: MongoDbLike = {
    listCollections: () => ({ toArray: async () => [{ name: 'customers' }] }),
    collection: () => ({
      aggregate: () => ({
        toArray: async () => [
          { email: 'a@example.com' },
          { email: 'b@example.com' },
        ],
      }),
    }),
  };
  const [report] = await auditMongo(contract, { db, sampleSize: 1 });
  expect(report!.status).toBe('incomplete');
  expect(report!.passed).toBe(false);
});

it('fails a duplicate the partial sample did see, and trusts _id', async () => {
  const contract: DataContract = {
    apiVersion: 'v3.1.0',
    kind: 'DataContract',
    id: 'customers',
    version: '1.0.0',
    status: 'active',
    schema: [
      {
        name: 'customers',
        properties: [
          { name: '_id', logicalType: 'string', primaryKey: true },
          { name: 'email', logicalType: 'string', unique: true },
        ],
      },
    ],
  };
  const docs = [
    { _id: '1', email: 'a@example.com' },
    { _id: '2', email: 'a@example.com' },
    { _id: '3', email: 'b@example.com' },
  ];
  const [report] = await auditMongo(contract, {
    db: dbWith(docs, 'customers'),
    sampleSize: 2,
  });
  expect(report!.status).toBe('failed');
  expect(report!.findings.map((f) => f.code)).toContain('duplicate-key');
  expect(report!.unchecked).toEqual([]);
});
