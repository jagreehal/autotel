# autotel-datacontract-mongo

[Open Data Contract Standard](https://bitol-io.github.io/open-data-contract-standard/) (ODCS v3) contracts for MongoDB, built on [`autotel-datacontract`](../autotel-datacontract).

A MongoDB database enforces no schema, so after a few years the documents and the code that writes them disagree. This package shows you where.

| You have                   | Call                       | You get                                                                                                                                                             |
| -------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mongoose models            | `contractFromMongoose()`   | An ODCS contract of what the code promises, one object per collection                                                                                               |
| A Prisma schema (MongoDB)  | `contractFromPrisma()`     | The same, from Prisma's DMMF                                                                                                                                        |
| A database and a contract  | `auditMongo()`             | Per collection: failed checks, BSON type drift, fields the contract does not know (by name), fields it promises that never appear, and collections with no contract |
| A database and no contract | `draftContractFromMongo()` | A `draft` contract from the documents, with nested objects, array items, maps and BSON types                                                                        |

The package only reads. It calls `listCollections` and `aggregate([{ $sample }])`, and nothing else.

## Install

```bash
pnpm add autotel-datacontract autotel-datacontract-mongo
```

Bring your own `mongodb` driver (or Mongoose connection). The package does not depend on either.

## Audit a database against your Mongoose models

```ts
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { formatReport } from 'autotel-datacontract';
import { auditMongo, contractFromMongoose } from 'autotel-datacontract-mongo';

// Models need no connection: mongoose.model() only compiles the schema.
const contract = contractFromMongoose(
  [
    mongoose.model('Order', orderSchema),
    mongoose.model('Customer', customerSchema),
  ],
  { id: 'shop' },
);

const client = await MongoClient.connect(process.env.MONGO_URI!, {
  readPreference: 'secondaryPreferred',
});
const reports = await auditMongo(contract, {
  db: client.db('shop'),
  sampleSize: 1000,
});
console.log(formatReport(reports));
```

If you have `{ name, schema }` pairs instead of models, pass `{ modelName, schema, collectionName }`. Mongoose's collection name is `schema.get('collection') ?? mongoose.pluralize()(name)`.

What a report holds, by severity:

- **error**: `type-mismatch`, `required-missing`, `invalid-value` and the other value checks from `autotel-datacontract`. `physical-type-drift` means a document stores a different BSON type from the one the contract states, in a case where a lenient read would accept both: an ObjectId stored as text, a date stored as a string, a boolean stored as `0`/`1`, or a double where the contract says `int`. `missing-column` means the collection does not exist.
- **warning**: `unknown-field` names a field the documents carry and the contract does not declare, with the types it holds. `never-present` names a declared field that no sampled document has. The audit lists collections that no contract object names under the object `(uncontracted)`.
- **info**: `undocumented`, a field with no description.

Mongo has no catalog, so the audit treats the keys in your documents as the catalog and names unknown fields, as `/db` names unknown columns. It reports a key that looks like data (an ObjectId, an integer, a UUID, an email) as `(data-like key)` and does not print it. Reports contain no values.

A sample proves what it read. If it did not read the whole collection:

- Batch quality rules (`nullValues`, `duplicateValues`, …) come back `not-run`, unless the sample already breaks a zero-tolerance rule.
- A freshness breach or a retention keep comes back `unknown`, since the sample may have missed the newest or oldest document. A freshness keep or a retention breach stands.
- A `unique` or primary key with no duplicate in the sample goes under `unchecked`, and the report reads `incomplete`. A duplicate in the sample fails the report. `_id` needs no proof: MongoDB indexes it as unique.

## Mongoose mapping

| Mongoose                                      | ODCS                                                     |
| --------------------------------------------- | -------------------------------------------------------- |
| `String`                                      | `string`, physicalType `string`                          |
| `Number`, `Double` / `Int32`                  | `number` / `integer`                                     |
| `Decimal128`                                  | `number`, physicalType `decimal` (checked as exact text) |
| `Boolean`                                     | `boolean`, physicalType `bool`                           |
| `Date`                                        | `timestamp`, physicalType `date`                         |
| `ObjectId`                                    | `string`, physicalType `objectId`                        |
| `[T]`, `[subSchema]`                          | `array` with `items`                                     |
| nested paths, single subdocuments             | `object` with `properties`                               |
| `Map` of T                                    | `map`                                                    |
| `Mixed`, `Object`, untyped `Array`            | no type: anything goes, and the audit says nothing       |
| `required` (not a function), `unique`, `enum` | `required`, `unique`, `enum`                             |
| `_id`, version key                            | `primaryKey`, `__v` integer                              |

`physicalType` on a property is a MongoDB `$type` alias. Set it by hand on a contract and the audit checks the stored type.

## Prisma

Prisma's parsed schema (DMMF) ships in the generated client. Loading the client opens no connection.

```ts
import { Prisma } from '@prisma/client';
import { auditMongo, contractFromPrisma } from 'autotel-datacontract-mongo';

const contract = contractFromPrisma(Prisma.dmmf.datamodel, { id: 'payments' });
const reports = await auditMongo(contract, { db, sampleSize: Infinity });
```

`@@map` names the collection, or the model name if there is none. Fields use their `@map` name (`id @map("_id")` is `_id`). Prisma does not store relation fields, so the contract leaves them out. Composite `type`s become nested objects, and enums become `enum`. `@db.ObjectId` becomes physicalType `objectId`, and `DateTime` becomes `date`. `@id` maps to `primaryKey`, `@unique` to `unique`, and a compound `@@unique` to a zero-tolerance `duplicateValues` rule over its fields. Without a generated client, `getDMMF({ datamodel })` from `@prisma/internals` returns the same `datamodel`.

Only a sample that read the whole collection can prove a compound key, so a partial sample leaves those reports `incomplete`. On a small database, use `sampleSize: Infinity`.

## Draft from the data

```ts
import { stringify } from 'yaml';
import { draftContractFromMongo } from 'autotel-datacontract-mongo';

const draft = await draftContractFromMongo({
  db,
  id: 'shop',
  sampleSize: 1000,
});
writeFileSync('shop.odcs.yaml', stringify(draft));
```

The draft marks a field `required` when every sampled document has it, non-null. It drafts an object as a `map` when its keys look like data (ids, emails, anything that is not a field name) or when it has more than `maxObjectKeys` (50) distinct keys across the sample. It leaves out a data-like key at the top level of a document. `observedValues: true` adds examples and enums from the data. Those are real values, so review them before you commit the draft.

## API

- `auditMongo(contract, { db, sampleSize?, collections?, maxTimeMS?, onQueryError?, now?, maxClockSkewMs? })` → `CheckReport[]`
- `draftContractFromMongo({ db, id, name?, sampleSize?, collections?, maxObjectKeys?, maxDepth?, observedValues? })` → `DataContract`
- `contractFromMongoose(models, { id, name?, version?, status? })` → `DataContract`
- `contractFromPrisma(datamodel, { id, name?, version?, status? })` → `DataContract`
- Building blocks: `toPlain`, `bsonTypeOf`, `inferDocuments`, `propertiesOf`, `physicalDriftFindings`, `unknownFieldFindings`, `queryFailure`, `UNCONTRACTED_OBJECT`.

Reports are `autotel-datacontract` `CheckReport`s. `formatReport` prints them, and `recordReports` from `autotel-datacontract/runtime` turns a nightly audit into OpenTelemetry metrics.
