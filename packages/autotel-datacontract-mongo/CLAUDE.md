# CLAUDE.md: autotel-datacontract-mongo

MongoDB for autotel-datacontract: audit, draft, and Mongoose models or Prisma DMMF to ODCS. One file, `src/index.ts`.

## Design invariants

- **Read-only.** Only `listCollections` and `aggregate([{ $sample }])` (no `$out`, `$merge`, or writes). `MongoDbLike` is that surface; never widen it to a write method.
- **No driver dependency.** `MongoDbLike` and the `Mongoose*Like` and `Prisma*Like` types are duck-typed; `mongodb` and `mongoose` are devDependencies for tests only.
- **One validator.** Values go through autotel-datacontract's `checkRecords` (`lenient: true`) after `toPlain`. This package adds only what lenient reading hides (`physicalDriftFindings`, on BSON `$type` aliases in `physicalType`) and unknown fields by name (`unknownFieldFindings`); never a second value rule.
- **The documents are the catalog.** `unknownFieldFindings` names unknown fields, as `/db` names unknown columns. `isDataLike` (`ID_KEY`, or not `NAME_KEY`) decides which keys print as `(data-like key)` and which keys a draft turns into a map or leaves out. Values never reach a report or a draft (`observedValues` stays opt-in).
- **Samples prove only what they cover.** `sample` asks for `size + 1`, so a short answer means it read the whole collection. On a partial read, `unproven` takes back what the sample cannot prove: batch rules, a freshness breach or retention keep, and unique keys (except `_id`) with no duplicate seen. Add any new verdict that depends on coverage there.
- **One report builder.** Build every `CheckReport` with `report()` from autotel-datacontract, so status rolls up the same way as `/db`.
- **Failures are codes.** `queryFailure` keeps the driver's `codeName`; the raw error goes to `onQueryError` only.

`src/index.test.ts` starts `mongodb-memory-server`. `src/sample.test.ts` and `src/mongoose-bson.test.ts` need no server and run in about a second. `pnpm lint`, `pnpm type-check`, `pnpm build`.
