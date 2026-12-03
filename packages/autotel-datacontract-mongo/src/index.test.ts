import {
  lintContract,
  type CheckReport,
  type SchemaObject,
} from 'autotel-datacontract';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  BSON,
  Decimal128,
  Int32,
  Long,
  MongoClient,
  ObjectId,
  type Db,
} from 'mongodb';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  UNCONTRACTED_OBJECT,
  auditMongo,
  contractFromMongoose,
  contractFromPrisma,
  draftContractFromMongo,
  inferDocuments,
  physicalDriftFindings,
  toPlain,
} from './index.js';

const line = new mongoose.Schema({
  sku: { type: String, required: true },
  qty: Number,
});
const Order = mongoose.model(
  'Order',
  new mongoose.Schema(
    {
      customerId: { type: mongoose.Schema.Types.ObjectId, required: true },
      status: { type: String, enum: ['open', 'paid'] },
      total: mongoose.Schema.Types.Decimal128,
      placedAt: Date,
      lines: [line],
      tags: [String],
      extra: Object,
      address: { city: String, postcode: String },
      prices: { type: Map, of: Number },
    },
    { timestamps: true },
  ),
);
const Ghost = mongoose.model('Ghost', new mongoose.Schema({ name: String }));

const HEX_KEY = new ObjectId().toHexString();
let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = await MongoClient.connect(server.getUri());
  db = client.db('shop');
  const now = new Date();
  await db.collection('orders').insertMany([
    {
      customerId: new ObjectId(),
      status: 'open',
      total: Decimal128.fromString('10.50'),
      placedAt: now,
      lines: [{ sku: 'a', qty: 1 }],
      tags: ['x'],
      extra: { anything: true },
      address: { city: 'Leeds', postcode: 'LS1' },
      prices: { gbp: 1 },
      createdAt: now,
      updatedAt: now,
    },
    {
      customerId: 'not-an-object-id', // drift a lenient read hides
      status: 'shipped', // not in the enum
      placedAt: '2024-01-01T00:00:00Z', // a date stored as text
      lines: [{ qty: 'two' }], // missing sku, wrong qty type
      legacyFlag: true, // not in the model
      [HEX_KEY]: 1, // keys that are data are never spelled out
      'someone@example.com': 1,
      address: { city: 'York', county: 'N Yorks' },
      createdAt: now,
      updatedAt: now,
    },
  ]);
  await db.collection('audit_log').insertOne({ at: now });
  await db.collection('sessions').insertMany(
    Array.from({ length: 3 }, (_, i) => ({
      _id: new ObjectId(),
      user: { id: new ObjectId(), name: `u${i}` },
      byRelease: { [new ObjectId().toHexString()]: { share: 0.5 } },
      events: [{ kind: 'login', at: now }],
    })),
  );
  // The first run downloads the MongoDB binary (about 120 MB).
}, 120_000);

afterAll(async () => {
  await client?.close();
  await server?.stop();
});

const byObject = (reports: CheckReport[], name: string) =>
  reports.find((r) => r.object === name)!;
const codesAt = (r: CheckReport, path: string) =>
  r.findings
    .filter((f) => f.path === path && f.severity !== 'info')
    .map((f) => f.code)
    .toSorted();

describe('contractFromMongoose', () => {
  const contract = contractFromMongoose([Order, Ghost], { id: 'shop' });
  const orders = contract.schema!.find((o) => o.name === 'orders')!;
  const prop = (name: string) =>
    orders.properties!.find((p) => p.name === name)!;

  it('is valid ODCS named by collection', () => {
    expect(
      lintContract(contract).filter((i) => i.severity === 'error'),
    ).toEqual([]);
    expect(contract.schema!.map((o) => o.name)).toEqual(['orders', 'ghosts']);
    expect(orders.businessName).toBe('Order');
  });

  it('maps types, nesting, arrays, maps, enums and required', () => {
    expect(prop('_id')).toMatchObject({
      physicalType: 'objectId',
      primaryKey: true,
    });
    expect(prop('customerId')).toMatchObject({
      logicalType: 'string',
      physicalType: 'objectId',
      required: true,
    });
    expect(prop('status').enum).toEqual([{ value: 'open' }, { value: 'paid' }]);
    expect(prop('total')).toMatchObject({
      logicalType: 'number',
      physicalType: 'decimal',
    });
    expect(prop('lines').items).toMatchObject({
      logicalType: 'object',
      properties: expect.arrayContaining([
        expect.objectContaining({ name: 'sku', required: true }),
      ]),
    });
    expect(prop('tags').items).toMatchObject({ logicalType: 'string' });
    expect(prop('extra').logicalType).toBeUndefined();
    expect(prop('address').properties!.map((p) => p.name)).toEqual([
      'city',
      'postcode',
    ]);
    expect(prop('prices')).toMatchObject({
      logicalType: 'map',
      map: { value: { logicalType: 'number' } },
    });
    expect(prop('createdAt')).toMatchObject({ physicalType: 'date' });
  });
});

describe('auditMongo', () => {
  let reports: CheckReport[];
  beforeAll(async () => {
    reports = await auditMongo(
      contractFromMongoose([Order, Ghost], { id: 'shop' }),
      { db },
    );
  });

  it('finds variances in a collection', () => {
    const orders = byObject(reports, 'orders');
    expect(orders.status).toBe('failed');
    expect(orders.rows).toBe(2);
    expect(codesAt(orders, 'customerId')).toEqual(['physical-type-drift']);
    expect(codesAt(orders, 'placedAt')).toEqual(['physical-type-drift']);
    expect(codesAt(orders, 'status')).toEqual(['invalid-value']);
    expect(codesAt(orders, 'lines[].sku')).toEqual(['required-missing']);
    expect(codesAt(orders, 'lines[].qty')).toEqual(['type-mismatch']);
    expect(codesAt(orders, 'legacyFlag')).toEqual(['unknown-field']);
    expect(codesAt(orders, 'address.county')).toEqual(['unknown-field']);
    expect(codesAt(orders, '(data-like key)')).toEqual(['unknown-field']);
    // Declared (Mongoose adds it on compile); these documents were inserted without Mongoose.
    expect(codesAt(orders, '__v')).toEqual(['never-present']);
    // Decimal128 is read as an exact number, not drift.
    expect(codesAt(orders, 'total')).toEqual([]);
  });

  it('never puts values in a report', () => {
    const text = JSON.stringify(byObject(reports, 'orders'));
    for (const value of [
      'not-an-object-id',
      'shipped',
      'two',
      'Leeds',
      'York',
      'someone@example.com',
      HEX_KEY,
    ])
      expect(text).not.toContain(value);
  });

  it('reports missing and uncontracted collections', () => {
    expect(codesAt(byObject(reports, 'ghosts'), '$')).toEqual([
      'missing-column',
    ]);
    const extra = byObject(reports, UNCONTRACTED_OBJECT);
    expect(extra.findings.map((f) => f.path)).toEqual([
      'audit_log',
      'sessions',
    ]);
    expect(extra.status).toBe('passed');
  });
});

describe('draftContractFromMongo', () => {
  it('drafts nested shapes, maps for id-keyed objects, and BSON types', async () => {
    const draft = await draftContractFromMongo({
      db,
      id: 'shop',
      collections: ['sessions'],
    });
    expect(lintContract(draft).filter((i) => i.severity === 'error')).toEqual(
      [],
    );
    const props = draft.schema![0]!.properties!;
    const prop = (name: string) => props.find((p) => p.name === name)!;
    expect(prop('_id')).toMatchObject({
      physicalType: 'objectId',
      primaryKey: true,
      required: true,
    });
    expect(prop('user').properties).toEqual([
      expect.objectContaining({ name: 'id', physicalType: 'objectId' }),
      expect.objectContaining({ name: 'name', logicalType: 'string' }),
    ]);
    expect(prop('byRelease')).toMatchObject({
      logicalType: 'map',
      map: {
        value: {
          logicalType: 'object',
          properties: [expect.objectContaining({ name: 'share' })],
        },
      },
    });
    expect(prop('events').items).toMatchObject({
      logicalType: 'object',
      properties: expect.arrayContaining([
        expect.objectContaining({ name: 'at', physicalType: 'date' }),
      ]),
    });
    // No data-chosen keys in the draft.
    expect(JSON.stringify(draft)).not.toMatch(/[\da-f]{24}/);
  });

  it('audits clean against its own draft', async () => {
    const draft = await draftContractFromMongo({
      db,
      id: 'shop',
      collections: ['sessions'],
    });
    const [report] = await auditMongo(draft, { db, collections: ['sessions'] });
    expect(report!.findings.filter((f) => f.severity !== 'info')).toEqual([]);
    expect(report!.status).toBe('passed');
  });
});

describe('toPlain', () => {
  it('turns BSON into values the validator reads', () => {
    const id = new ObjectId();
    expect(toPlain({ id, d: Decimal128.fromString('1.10'), n: [id] })).toEqual({
      id: id.toHexString(),
      d: '1.10',
      n: [id.toHexString()],
    });
  });
});

describe('contractFromPrisma', () => {
  // Shaped as Prisma 6's `Prisma.dmmf.datamodel`.
  const f = (
    name: string,
    type: string,
    extra: Record<string, unknown> = {},
  ) => ({
    name,
    kind: 'scalar',
    type,
    isList: false,
    isRequired: true,
    isUnique: false,
    isId: false,
    nativeType: null,
    ...extra,
  });
  const datamodel = {
    enums: [
      {
        name: 'Status',
        values: [
          { name: 'OPEN', dbName: null },
          { name: 'PAID', dbName: 'paid' },
        ],
      },
    ],
    types: [
      {
        name: 'Address',
        fields: [
          f('city', 'String'),
          f('postcode', 'String', { isRequired: false }),
        ],
      },
    ],
    models: [
      {
        name: 'Invoice',
        dbName: null,
        uniqueFields: [['ref', 'customerId']],
        fields: [
          f('id', 'String', {
            dbName: '_id',
            isId: true,
            nativeType: ['ObjectId', []],
          }),
          f('ref', 'String'),
          f('customerId', 'String', { nativeType: ['ObjectId', []] }),
          f('customer', 'Customer', {
            kind: 'object',
            relationName: 'CustomerToInvoice',
          }),
          f('status', 'Status', { kind: 'enum' }),
          f('amount', 'Float'),
          f('issuedAt', 'DateTime', { nativeType: ['Date', []] }),
          f('tags', 'String', { isList: true }),
          f('address', 'Address', { kind: 'object', isRequired: false }),
          f('meta', 'Json', { isRequired: false }),
          f('number', 'Int', { dbName: 'invoice_no', isUnique: true }),
        ],
      },
    ],
  };
  const contract = contractFromPrisma(datamodel, { id: 'billing' });
  const invoices = contract.schema![0]!;
  const prop = (name: string) =>
    invoices.properties!.find((p) => p.name === name);

  it('maps stored names, types, enums, composites and keys', () => {
    expect(
      lintContract(contract).filter((i) => i.severity === 'error'),
    ).toEqual([]);
    expect(invoices).toMatchObject({
      name: 'Invoice',
      businessName: 'Invoice',
    });
    expect(prop('_id')).toMatchObject({
      physicalType: 'objectId',
      primaryKey: true,
    });
    expect(prop('customer')).toBeUndefined(); // relations are not stored
    expect(prop('customerId')).toMatchObject({
      physicalType: 'objectId',
      required: true,
    });
    expect(prop('status')!.enum).toEqual([
      { value: 'OPEN' },
      { value: 'paid' },
    ]);
    expect(prop('issuedAt')).toMatchObject({
      logicalType: 'timestamp',
      physicalType: 'date',
    });
    expect(prop('tags')).toMatchObject({
      logicalType: 'array',
      items: { logicalType: 'string' },
    });
    expect(
      prop('address')!.properties!.map((p) => [p.name, p.required ?? false]),
    ).toEqual([
      ['city', true],
      ['postcode', false],
    ]);
    expect(prop('meta')!.logicalType).toBeUndefined();
    expect(prop('invoice_no')).toMatchObject({
      logicalType: 'integer',
      unique: true,
    });
    expect(invoices.quality).toEqual([
      {
        metric: 'duplicateValues',
        mustBe: 0,
        arguments: { properties: ['ref', 'customerId'] },
      },
    ]);
  });

  it('audits a Prisma collection', async () => {
    const at = new Date();
    await db.collection('Invoice').insertMany([
      {
        ref: 'r1',
        customerId: new ObjectId(),
        status: 'OPEN',
        amount: 1,
        issuedAt: at,
        tags: [],
        invoice_no: 1,
      },
      {
        ref: 'r1',
        customerId: 'abc',
        status: 'void',
        amount: 2,
        issuedAt: '2024-01-01',
        tags: [],
        invoice_no: 1,
      },
    ]);
    const [report] = await auditMongo(contract, {
      db,
      collections: ['Invoice'],
    });
    expect(codesAt(report!, 'customerId')).toEqual(['physical-type-drift']);
    expect(codesAt(report!, 'issuedAt')).toEqual(['physical-type-drift']);
    expect(codesAt(report!, 'status')).toEqual(['invalid-value']);
    expect(codesAt(report!, 'invoice_no')).toEqual(['duplicate-key']);
    expect(report!.quality.map((q) => q.status)).toEqual(['passed']); // ObjectId vs text: no repeat
  });
});

describe('recursive schemas and longs', () => {
  const node = new mongoose.Schema({ name: String, size: BigInt });
  node.add({ children: [node] });
  const Node = mongoose.model('Node', node);

  it('expands a self-referencing schema once, then promises nothing', () => {
    const contract = contractFromMongoose([Node], { id: 'tree' });
    const children = contract.schema![0]!.properties!.find(
      (p) => p.name === 'children',
    )!;
    // The root schema is already being expanded, so `children` is the cycle.
    expect(children.items).toEqual({ logicalType: 'object' });
  });

  it('holds long against int, read as the sampler decodes', () => {
    const decode = (n: unknown) =>
      BSON.deserialize(BSON.serialize({ n }), { promoteLongs: false });
    const obj: SchemaObject = {
      name: 'counts',
      properties: [{ name: 'n', logicalType: 'integer', physicalType: 'long' }],
    };
    expect(physicalDriftFindings(obj, [decode(Long.fromNumber(42))])).toEqual(
      [],
    );
    expect(physicalDriftFindings(obj, [decode(new Int32(42))])).toEqual([
      expect.objectContaining({ code: 'physical-type-drift' }),
    ]);
  });

  it('drafts data-like keys as a map, never by name', () => {
    const props = inferDocuments([
      { contacts: { 'person@example.com': { enabled: true } } },
      { 'person@example.com': 1 },
    ]);
    expect(JSON.stringify(props)).not.toContain('person@example.com');
    expect(props.find((p) => p.name === 'contacts')).toMatchObject({
      logicalType: 'map',
    });
  });

  it('reads a stored Long as long, not number', async () => {
    await db.collection('nodes').insertOne({
      name: 'root',
      size: Long.fromNumber(42),
      children: [{ name: 'a', size: Long.fromNumber(7), children: [{ x: 1 }] }],
      __v: 0,
    });
    const [report] = await auditMongo(
      contractFromMongoose([Node], { id: 'tree' }),
      { db, collections: ['nodes'] },
    );
    expect(codesAt(report!, 'size')).toEqual([]);
    expect(codesAt(report!, 'children[].size')).toEqual([]);
    expect(report!.findings.filter((f) => f.code === 'unknown-field')).toEqual(
      [],
    );
  });
});
