import { checkRecords, type DataContract } from 'autotel-datacontract';
import { Double } from 'mongodb';
import mongoose from 'mongoose';
import { expect, it } from 'vitest';
import {
  auditMongo,
  contractFromMongoose,
  physicalDriftFindings,
  toPlain,
} from './index.js';

it('does not turn a conditional Mongoose requirement into an unconditional one', async () => {
  const schema = new mongoose.Schema({
    kind: String,
    detail: {
      type: String,
      required: function (this: { kind?: string }) {
        return this.kind === 'special';
      },
    },
  });
  const Model = mongoose.model('ConditionalReview', schema);
  const document = new Model({ kind: 'normal' });
  await document.validate();
  const contract = contractFromMongoose([Model], { id: 'conditional' });
  const report = checkRecords(
    contract,
    contract.schema![0]!.name,
    // SAFETY: toPlain keeps a plain object a plain object.
    [toPlain(document.toObject()) as Record<string, unknown>],
    { lenient: true },
  );
  expect(
    report.findings.filter(
      (f) => f.path === 'detail' && f.severity === 'error',
    ),
  ).toEqual([]);
});

it('detects a double where an int physical type is declared', () => {
  expect(
    physicalDriftFindings(
      {
        name: 'counts',
        properties: [
          { name: 'n', logicalType: 'integer', physicalType: 'int' },
        ],
      },
      [{ n: new Double(42) }],
    ),
  ).toEqual([
    expect.objectContaining({ code: 'physical-type-drift', expected: 'int' }),
  ]);
});

it('keeps a static Mongoose requirement', () => {
  const Model = mongoose.model(
    'StaticRequired',
    new mongoose.Schema({
      a: { type: String, required: true },
      b: { type: String, required: [true, 'b is needed'] },
    }),
  );
  const props = contractFromMongoose([Model], { id: 'r' }).schema![0]!
    .properties!;
  expect(props.filter((p) => p.required).map((p) => p.name)).toEqual([
    'a',
    'b',
  ]);
});

it.each(['int', 'double'])(
  'detects numeric text stored instead of BSON %s',
  async (physicalType) => {
    const contract: DataContract = {
      apiVersion: 'v3.1.0',
      kind: 'DataContract',
      id: 'counts',
      version: '1.0.0',
      status: 'active',
      schema: [
        {
          name: 'counts',
          properties: [{ name: 'n', logicalType: 'number', physicalType }],
        },
      ],
    };
    const [report] = await auditMongo(contract, {
      db: {
        listCollections: () => ({ toArray: async () => [{ name: 'counts' }] }),
        collection: () => ({
          aggregate: () => ({ toArray: async () => [{ n: '42' }] }),
        }),
      },
    });
    expect(report!.findings).toContainEqual(
      expect.objectContaining({
        code: 'physical-type-drift',
        path: 'n',
      }),
    );
  },
);

it('does not make a conditional requirement installed with required(fn) unconditional', async () => {
  const schema = new mongoose.Schema({ kind: String, detail: String });
  // Mongoose takes a function here at runtime; its typings only declare boolean.
  const onlyIfSpecial = function (this: { kind?: string }) {
    return this.kind === 'special';
  };
  // SAFETY: Mongoose runs a function passed to required() per document; its types declare boolean only.
  schema.path('detail').required(onlyIfSpecial as unknown as boolean);
  const Model = mongoose.model('MethodRequiredReview', schema);
  const document = new Model({ kind: 'normal' });
  await document.validate();
  const contract = contractFromMongoose([Model], { id: 'conditional' });
  const report = checkRecords(
    contract,
    contract.schema![0]!.name,
    // SAFETY: toPlain keeps a plain object a plain object.
    [toPlain(document.toObject()) as Record<string, unknown>],
    { lenient: true },
  );
  expect(
    report.findings.filter(
      (f) => f.path === 'detail' && f.severity === 'error',
    ),
  ).toEqual([]);
});
