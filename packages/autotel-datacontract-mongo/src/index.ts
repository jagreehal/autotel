/**
 * MongoDB collections held to ODCS contracts. Everything here is read-only:
 * `listCollections` and `aggregate([{ $sample }])`, nothing else. Values are
 * checked by autotel-datacontract's `checkRecords`; this file only reads
 * documents, turns BSON into plain values, and adds what lenient reading
 * would hide (an ObjectId stored as text, a date stored as a string).
 */
import {
  checkRecords,
  inferObject,
  isZeroTolerance,
  profileRecords,
  report,
  type CheckOptions,
  type CheckReport,
  type DataContract,
  type Finding,
  type InferOptions,
  type PropertyShape,
  type QualityResult,
  type SlaResult,
  type SchemaObject,
  type SchemaProperty,
} from 'autotel-datacontract';
import { sampleSizeOf } from 'autotel-datacontract/db';

// ---------------------------------------------------------------- driver

/** The slice of a MongoDB driver `Db` this package calls. Pass a `Db` (or `mongoose.connection.db`). */
export interface MongoDbLike {
  listCollections(
    filter?: Record<string, unknown>,
    options?: { nameOnly?: boolean },
  ): { toArray(): Promise<Array<{ name: string; type?: string }>> };
  collection(name: string): {
    aggregate(
      pipeline: Array<Record<string, unknown>>,
      options?: {
        maxTimeMS?: number;
        allowDiskUse?: boolean;
        promoteValues?: boolean;
      },
    ): { toArray(): Promise<unknown[]> };
  };
}

export interface MongoReadOptions {
  db: MongoDbLike;
  /** Documents sampled per collection: a non-negative integer, or Infinity for every document. Default 1000. */
  sampleSize?: number;
  /** Only these collections (by contract object name for audits, collection name for drafts). */
  collections?: string[];
  /** Server-side time limit per sample. Default 60000. */
  maxTimeMS?: number;
  /** The raw error of a failed sample, in-process only; reports carry the driver's code name. */
  onQueryError?: (error: unknown, collection: string) => void;
}

async function collectionNames(db: MongoDbLike): Promise<string[]> {
  const all = await db.listCollections({}, { nameOnly: true }).toArray();
  return all
    .map((c) => c.name)
    .filter((n) => !n.startsWith('system.'))
    .toSorted();
}

/** `size + 1` asked, so a short answer proves the sample read the whole collection. */
async function sample(
  options: MongoReadOptions,
  name: string,
): Promise<{ docs: Array<Record<string, unknown>>; whole: boolean }> {
  const size = sampleSizeOf(options);
  const pipeline = size === Infinity ? [] : [{ $sample: { size: size + 1 } }];
  // SAFETY: an aggregate with no $project returns whole documents, which are objects.
  const docs = (await options.db
    .collection(name)
    .aggregate(pipeline, {
      maxTimeMS: options.maxTimeMS ?? 60_000,
      allowDiskUse: true,
      // Keep Int32, Double and Long as BSON values: as JS numbers they read alike.
      promoteValues: false,
    })
    .toArray()) as Array<Record<string, unknown>>;
  return { docs: docs.slice(0, size), whole: docs.length <= size };
}

/** Driver error code name only: a message can quote the value it rejected. */
export function queryFailure(error: unknown): string {
  // SAFETY: every field is optional and read through a typeof check below.
  const e = error as { codeName?: unknown; code?: unknown; name?: unknown };
  const code =
    typeof e?.codeName === 'string'
      ? e.codeName
      : typeof e?.code === 'number' || typeof e?.code === 'string'
        ? String(e.code)
        : typeof e?.name === 'string'
          ? e.name
          : 'error';
  return `query failed (${code})`;
}

// ---------------------------------------------------------------- BSON

const BSON_TYPES = new Map(
  Object.entries({
    ObjectId: 'objectId',
    ObjectID: 'objectId',
    Decimal128: 'decimal',
    Long: 'long',
    Int32: 'int',
    Double: 'double',
    Binary: 'binData',
    UUID: 'binData',
    Timestamp: 'timestamp',
    BSONRegExp: 'regex',
    Code: 'javascript',
    BSONSymbol: 'symbol',
    DBRef: 'object',
    MinKey: 'minKey',
    MaxKey: 'maxKey',
  }),
);

/** The BSON type of a driver value, by MongoDB's `$type` alias (`objectId`, `string`, `date`, `decimal`, …). */
export function bsonTypeOf(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  // SAFETY: value is a non-null object here or a primitive, and the tag is checked as a string.
  const tag = (value as { _bsontype?: unknown })._bsontype;
  if (typeof tag === 'string') return BSON_TYPES.get(tag) ?? tag;
  if (value instanceof Date) return 'date';
  if (value instanceof Uint8Array) return 'binData';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'bigint') return 'long';
  if (typeof value === 'number') return 'number';
  return typeof value === 'object' ? 'object' : typeof value;
}

/**
 * A driver document as plain values the validator reads: ObjectId and
 * binary as hex text, Decimal128 as exact decimal text (read as a number in
 * lenient mode), Long and Timestamp as bigint. Dates stay Dates.
 */
export function toPlain(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || value instanceof Date)
    return value;
  if (Array.isArray(value)) return value.map((x) => toPlain(x));
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  // SAFETY: value is a non-null object that is not a Date, array or Uint8Array; `_bsontype` picks the methods read below.
  const v = value as Record<string, any>;
  switch (v._bsontype) {
    case undefined: {
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, toPlain(x)]),
      );
    }
    case 'Long':
    case 'Timestamp': {
      return BigInt(v.toString());
    }
    case 'Int32':
    case 'Double': {
      return v.valueOf();
    }
    case 'DBRef': {
      return toPlain(v.toJSON());
    }
    default: {
      return typeof v.toHexString === 'function'
        ? v.toHexString()
        : // SAFETY: a BSON Binary's toString takes an encoding.
          v._bsontype === 'Binary'
          ? (v as { toString(enc: string): string }).toString('hex')
          : String(v);
    }
  }
}

type Tally = Map<string, { types: Map<string, number>; rows: Set<number> }>;

/** One more value of BSON `type` at `path`, in document `row`. */
function count(tally: Tally, path: string, type: string, row: number): void {
  let t = tally.get(path);
  if (!t) tally.set(path, (t = { types: new Map(), rows: new Set() }));
  t.types.set(type, (t.types.get(type) ?? 0) + 1);
  t.rows.add(row);
}

/** Per path: documents affected, their share of the sample, and the types seen. */
function tallied(tally: Tally, docs: number) {
  return [...tally].map(([path, t]) => ({
    path,
    count: t.rows.size,
    rate: t.rows.size / docs,
    actual: [...t.types].map(([type, n]) => `${type}: ${n}`).join(', '),
  }));
}

/**
 * Types a lenient read accepts in another's place: an ObjectId read as its
 * hex text, a date string as a timestamp, 0/1 as a boolean. Where one side
 * of a mismatch is among these, only the BSON type shows it.
 */
const HIDDEN_BY_LENIENT = new Set([
  'objectId',
  'decimal',
  'long',
  'date',
  'bool',
  'binData',
  'timestamp',
]);

/** Numeric BSON types: every one reads as a number, so only the BSON type tells them apart. */
const NUMERIC = new Set(['int', 'double', 'long', 'decimal']);

/**
 * Where a property's declared `physicalType` (a BSON `$type` alias) differs
 * from what is stored. Decode with `promoteValues: false`, as the sampler
 * does: an int, double or long promoted to a JS number reads as `number`.
 */
export function physicalDriftFindings(
  obj: SchemaObject,
  docs: Array<Record<string, unknown>>,
): Finding[] {
  const tally: Tally = new Map();
  const expectedAt = new Map<string, string>();
  const visit = (
    prop: PropertyShape,
    value: unknown,
    path: string,
    row: number,
  ) => {
    if (value === null || value === undefined) return;
    const actual = bsonTypeOf(value);
    const expected = prop.physicalType;
    if (
      expected &&
      actual !== expected &&
      (HIDDEN_BY_LENIENT.has(expected) ||
        HIDDEN_BY_LENIENT.has(actual) ||
        // A lenient read takes "42" for a number too.
        (NUMERIC.has(expected) && (NUMERIC.has(actual) || actual === 'string')))
    ) {
      expectedAt.set(path, expected);
      count(tally, path, actual, row);
    }
    if (Array.isArray(value)) {
      if (prop.items)
        for (const item of value) visit(prop.items, item, `${path}[]`, row);
    } else if (actual === 'object') {
      // SAFETY: bsonTypeOf returned 'object': a plain, non-null object.
      const o = value as Record<string, unknown>;
      for (const p of prop.properties ?? [])
        visit(p, o[p.name], `${path}.${p.name}`, row);
      if (prop.map)
        for (const x of Object.values(o))
          visit(prop.map.value, x, `${path}{}`, row);
    }
  };
  docs.forEach((doc, row) => {
    for (const p of obj.properties ?? []) visit(p, doc[p.name], p.name, row);
  });
  return tallied(tally, docs.length).map((t) => ({
    object: obj.name,
    code: 'physical-type-drift' as const,
    severity: 'error' as const,
    message: `stored as another BSON type than ${expectedAt.get(t.path)}`,
    expected: expectedAt.get(t.path),
    ...t,
  }));
}

/** Keys that are data, not names: ObjectId hex, integers, UUIDs. */
const ID_KEY =
  /^(?:[\da-f]{24}|\d+|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i;

/** A key a field name could be; anything else (an email, a sentence) may be data. */
const NAME_KEY = /^[A-Za-z_$][\w$-]{0,63}$/;
const isDataLike = (key: string) => !NAME_KEY.test(key) || ID_KEY.test(key);

/** Where a key is reported: by name, unless it looks like data. */
function keyLabel(key: string): string {
  return isDataLike(key) ? '(data-like key)' : key;
}

/**
 * Fields the documents carry that the contract does not declare, by name.
 * MongoDB has no catalog: the keys documents carry are its catalog, as
 * column names are a SQL database's. A key that looks like data (an id,
 * an email) is reported as `(data-like key)`, never spelled out.
 */
export function unknownFieldFindings(
  obj: SchemaObject,
  docs: Array<Record<string, unknown>>,
): Finding[] {
  const tally: Tally = new Map();
  const walk = (
    props: SchemaProperty[],
    o: Record<string, unknown>,
    prefix: string,
    row: number,
  ) => {
    const known = new Map(props.map((p) => [p.name, p]));
    for (const [key, value] of Object.entries(o)) {
      const prop = known.get(key);
      if (prop) {
        visit(prop, value, `${prefix}${key}`, row);
        continue;
      }
      count(tally, `${prefix}${keyLabel(key)}`, bsonTypeOf(value), row);
    }
  };
  const visit = (
    prop: PropertyShape,
    value: unknown,
    path: string,
    row: number,
  ) => {
    if (Array.isArray(value)) {
      if (prop.items)
        for (const item of value) visit(prop.items, item, `${path}[]`, row);
    } else if (bsonTypeOf(value) === 'object') {
      // SAFETY: bsonTypeOf returned 'object' for both branches: a plain, non-null object.
      if (prop.properties)
        walk(
          prop.properties,
          // SAFETY: bsonTypeOf returned 'object': a plain, non-null object.
          value as Record<string, unknown>,
          `${path}.`,
          row,
        );
      else if (prop.map)
        for (const x of Object.values(value as Record<string, unknown>))
          visit(prop.map.value, x, `${path}{}`, row);
    }
  };
  docs.forEach((doc, row) => walk(obj.properties ?? [], doc, '', row));
  return tallied(tally, docs.length).map((t) => ({
    object: obj.name,
    code: 'unknown-field' as const,
    severity: 'warning' as const,
    message: 'field is not in the contract',
    ...t,
  }));
}

// ---------------------------------------------------------------- audit

/** Collections no contract object names, reported as `object: '(uncontracted)'`. */
export const UNCONTRACTED_OBJECT = '(uncontracted)';

const PARTIAL = 'the sample did not read the whole collection';

/**
 * What a partial sample cannot prove, taken back. Batch rules become
 * `not-run`, unless a zero-tolerance rule already failed. A freshness breach
 * or a retention keep becomes `unknown` (the newest or oldest document may
 * be outside the sample). A unique key with no duplicate in the sample is
 * `unchecked`; `_id` is proven by the index every collection has.
 */
function unproven(
  checked: CheckReport,
  obj: SchemaObject,
): Pick<CheckReport, 'quality' | 'sla' | 'unchecked'> {
  const quality = checked.quality.map((q): QualityResult =>
    (q.status === 'passed' || q.status === 'failed') &&
    !(q.status === 'failed' && isZeroTolerance(q.rule))
      ? {
          object: q.object,
          property: q.property,
          rule: q.rule,
          metric: q.metric,
          status: 'not-run',
          skipped: PARTIAL,
        }
      : q,
  );
  const sla = checked.sla.map((s): SlaResult =>
    (s.property === 'freshness' && s.status === 'breached') ||
    (s.property === 'retention' && s.status === 'kept')
      ? { ...s, status: 'unknown', passed: false, error: PARTIAL }
      : s,
  );
  const props = obj.properties ?? [];
  const pk = props.filter((p) => p.primaryKey).map((p) => p.name);
  const keys = pk.length > 0 ? [pk.join(',')] : [];
  for (const p of props)
    if (p.unique && !(pk.length === 1 && pk[0] === p.name)) keys.push(p.name);
  const unchecked = keys
    .filter(
      (k) =>
        k !== '_id' &&
        !checked.findings.some(
          (f) => f.code === 'duplicate-key' && f.path === k,
        ),
    )
    .map(
      (k) =>
        `unique ${k}: the sample read ${checked.rows} documents, not the whole collection`,
    );
  return { quality, sla, unchecked: [...checked.unchecked, ...unchecked] };
}

export interface MongoAuditOptions
  extends MongoReadOptions, Pick<CheckOptions, 'now' | 'maxClockSkewMs'> {}

/**
 * Hold a MongoDB database to a contract. Per contract object (matched to a
 * collection by `physicalName`, else `name`): every value check over a
 * sample, BSON type drift the lenient read hides, fields the contract does
 * not know, fields it promises that never appear. Plus one report of
 * collections no object names. Read-only.
 */
export async function auditMongo(
  contract: DataContract,
  options: MongoAuditOptions,
): Promise<CheckReport[]> {
  sampleSizeOf(options); // a bad size fails before any query
  const names = await collectionNames(options.db);
  const covered = new Set<string>();
  const reports: CheckReport[] = [];
  for (const obj of contract.schema ?? []) {
    const physical = obj.physicalName ?? obj.name;
    covered.add(physical);
    if (options.collections && !options.collections.includes(obj.name))
      continue;
    if (!names.includes(physical)) {
      reports.push(
        report(
          contract,
          obj.name,
          0,
          [
            {
              object: obj.name,
              path: '$',
              code: 'missing-column',
              severity: 'error',
              message: `collection ${physical} not found`,
            },
          ],
          [],
        ),
      );
      continue;
    }
    let read: Awaited<ReturnType<typeof sample>>;
    try {
      read = await sample(options, physical);
    } catch (error) {
      options.onQueryError?.(error, physical);
      reports.push(
        report(
          contract,
          obj.name,
          0,
          [],
          [],
          [],
          [`sample: ${queryFailure(error)}`],
        ),
      );
      continue;
    }
    // SAFETY: toPlain keeps a plain object a plain object.
    const plain = read.docs.map((d) => toPlain(d) as Record<string, unknown>);
    const checked = checkRecords(contract, obj.name, plain, {
      lenient: true,
      unknownFields: false, // named below: in Mongo the documents are the catalog
      sampled: !read.whole,
      now: options.now,
      maxClockSkewMs: options.maxClockSkewMs,
    });
    const findings = [
      ...checked.findings,
      ...unknownFieldFindings(obj, read.docs),
      ...physicalDriftFindings(obj, read.docs),
    ];
    // Batch rules run over the sample, so a partial read takes them back in `unproven`.
    const { quality, sla, unchecked } = read.whole
      ? checked
      : unproven(checked, obj);
    reports.push(
      report(
        contract,
        obj.name,
        checked.rows,
        findings,
        quality,
        sla,
        unchecked,
      ),
    );
  }
  const uncontracted = names.filter((n) => !covered.has(n));
  if (!options.collections && uncontracted.length > 0)
    reports.push(
      report(
        contract,
        UNCONTRACTED_OBJECT,
        0,
        uncontracted.map((n) => ({
          object: UNCONTRACTED_OBJECT,
          path: n,
          code: 'unknown-column' as const,
          severity: 'warning' as const,
          message: 'collection is not in the contract',
        })),
        [],
      ),
    );
  return reports;
}

// ---------------------------------------------------------------- contracts

export interface ContractOptions {
  id: string;
  name?: string;
  version?: string;
  status?: string;
}

/** A contract over collections: version `0.1.0` and status `draft` unless given. */
function contractOf(
  options: ContractOptions,
  schema: SchemaObject[],
): DataContract {
  return {
    apiVersion: 'v3.1.0',
    kind: 'DataContract',
    id: options.id,
    name: options.name ?? options.id,
    version: options.version ?? '0.1.0',
    status: options.status ?? 'draft',
    schema,
  };
}

function collectionObject(
  name: string,
  properties: SchemaProperty[],
  businessName?: string,
): SchemaObject {
  return {
    name,
    physicalName: name,
    physicalType: 'collection',
    ...(businessName && { businessName }),
    properties,
  };
}

// ---------------------------------------------------------------- draft

export interface MongoDraftOptions extends MongoReadOptions, InferOptions {
  id: string;
  name?: string;
  /** An object with more distinct keys than this across the sample is drafted as a map. Default 50. */
  maxObjectKeys?: number;
  /** Nesting drafted below the top level. Default 8. */
  maxDepth?: number;
}

/** Single BSON types worth stating: the ones a lenient read cannot tell apart. */
const DRAFTED_PHYSICAL = new Set([...HIDDEN_BY_LENIENT, 'string']);

/** Draft properties from driver documents, nested objects and array items included. */
export function inferDocuments(
  docs: Array<Record<string, unknown>>,
  options: Omit<MongoDraftOptions, 'db' | 'id'> = {},
  depth = 0,
): SchemaProperty[] {
  // SAFETY: toPlain keeps a plain object a plain object.
  const plain = docs.map((d) => toPlain(d) as Record<string, unknown>);
  const props =
    inferObject('$', profileRecords(plain), options).properties ?? [];
  // A data-like key at this level can't be drafted as a map; leave it out rather than spell it.
  return props
    .filter((p) => !isDataLike(p.name))
    .map((prop) => {
      const raw = docs
        .map((d) => d[prop.name])
        .filter((v) => v !== null && v !== undefined);
      const bson = new Set(raw.map((v) => bsonTypeOf(v)));
      const only = bson.size === 1 ? [...bson][0]! : undefined;
      if (only && DRAFTED_PHYSICAL.has(only)) prop.physicalType = only;
      if (depth >= (options.maxDepth ?? 8) || bson.size !== 1) return prop;
      if (only === 'object') {
        // SAFETY: every value here has BSON type 'object': a plain, non-null object.
        const objs = raw as Array<Record<string, unknown>>;
        const keys = new Set(objs.flatMap((o) => Object.keys(o)));
        // Maps are told apart by key count and id-shaped keys; declare the property by hand where that guess is wrong.
        if (
          keys.size > (options.maxObjectKeys ?? 50) ||
          [...keys].some((k) => isDataLike(k))
        ) {
          prop.logicalType = 'map';
          prop.map = {
            key: { logicalType: 'string' },
            value: specOf(
              objs.flatMap((o) => Object.values(o)),
              options,
              depth + 1,
            ),
          };
        } else prop.properties = inferDocuments(objs, options, depth + 1);
      } else if (only === 'array') {
        // SAFETY: every value here has BSON type 'array'.
        const items = (raw as unknown[][]).flat();
        if (items.length > 0) prop.items = specOf(items, options, depth + 1);
      }
      return prop;
    });
}

function specOf(
  values: unknown[],
  options: Omit<MongoDraftOptions, 'db' | 'id'>,
  depth: number,
): PropertyShape {
  const [prop] = inferDocuments(
    values.map((v) => ({ v })),
    options,
    depth,
  );
  if (!prop) return {};
  const { name: _name, required: _required, ...spec } = prop;
  return spec;
}

/**
 * Data-first: draft an ODCS contract from the documents a database holds.
 * One object per collection, nested shapes included, `_id` as primary key.
 * A field is `required` when every sampled document has it, non-null.
 * Status `draft`, version `0.1.0`. Read-only.
 */
export async function draftContractFromMongo(
  options: MongoDraftOptions,
): Promise<DataContract> {
  sampleSizeOf(options);
  const schema: SchemaObject[] = [];
  for (const name of await collectionNames(options.db)) {
    if (options.collections && !options.collections.includes(name)) continue;
    const { docs } = await sample(options, name);
    const properties = inferDocuments(docs, options);
    const id = properties.find((p) => p.name === '_id');
    if (id) id.primaryKey = true;
    schema.push(collectionObject(name, properties));
  }
  return contractOf({ id: options.id, name: options.name }, schema);
}

// ---------------------------------------------------------------- mongoose

/** What this package reads from a Mongoose SchemaType. */
export interface MongooseSchemaTypeLike {
  instance: string;
  isRequired?: boolean;
  originalRequiredValue?: unknown;
  enumValues?: unknown[];
  options?: Record<string, unknown>;
  schema?: MongooseSchemaLike;
  caster?: unknown;
  embeddedSchemaType?: MongooseSchemaTypeLike;
  $__schemaType?: MongooseSchemaTypeLike;
  $isMongooseDocumentArray?: boolean;
}

export interface MongooseSchemaLike {
  paths: Record<string, MongooseSchemaTypeLike>;
  options?: { collection?: string; versionKey?: string | false };
}

/** A Mongoose model (`mongoose.model(name, schema)`; no connection needed), or `{ modelName, schema, collectionName }`. */
export interface MongooseModelLike {
  modelName: string;
  schema: MongooseSchemaLike;
  collection?: { collectionName?: string };
  collectionName?: string;
}

const MONGOOSE_TYPES = new Map<string, PropertyShape>(
  Object.entries({
    String: { logicalType: 'string', physicalType: 'string' },
    Number: { logicalType: 'number' },
    Double: { logicalType: 'number' },
    Int32: { logicalType: 'integer' },
    BigInt: { logicalType: 'integer', physicalType: 'long' },
    Decimal128: { logicalType: 'number', physicalType: 'decimal' },
    Boolean: { logicalType: 'boolean', physicalType: 'bool' },
    Date: { logicalType: 'timestamp', physicalType: 'date' },
    ObjectId: { logicalType: 'string', physicalType: 'objectId' },
    ObjectID: { logicalType: 'string', physicalType: 'objectId' },
    UUID: { logicalType: 'string', physicalType: 'binData' },
    Buffer: { physicalType: 'binData' },
  }),
);

function isSchemaType(v: unknown): v is MongooseSchemaTypeLike {
  // SAFETY: optional chaining covers null and primitives; the field is checked as a string.
  return typeof (v as { instance?: unknown })?.instance === 'string';
}

function specOfSchemaType(
  st: MongooseSchemaTypeLike,
  expanding: Set<MongooseSchemaLike>,
): PropertyShape {
  const spec: PropertyShape = { ...MONGOOSE_TYPES.get(st.instance) };
  // A schema already being expanded (it contains itself) promises nothing further.
  const nested = (schema: MongooseSchemaLike): PropertyShape =>
    expanding.has(schema)
      ? { logicalType: 'object' }
      : { logicalType: 'object', properties: propertiesOf(schema, expanding) };
  if (
    st.schema &&
    (st.$isMongooseDocumentArray ||
      st.instance === 'Array' ||
      st.instance === 'DocumentArray')
  ) {
    spec.logicalType = 'array';
    spec.items = nested(st.schema);
  } else if (st.schema) {
    Object.assign(spec, nested(st.schema));
  } else if (st.instance === 'Array') {
    spec.logicalType = 'array';
    const item =
      st.embeddedSchemaType ??
      (isSchemaType(st.caster) ? st.caster : undefined);
    if (item && item.instance !== 'Mixed')
      spec.items = specOfSchemaType(item, expanding);
  } else if (st.instance === 'Map') {
    spec.logicalType = 'map';
    spec.map = {
      key: { logicalType: 'string' },
      value: st.$__schemaType
        ? specOfSchemaType(st.$__schemaType, expanding)
        : {},
    };
  }
  // A `required` function decides per document: no unconditional promise.
  // `originalRequiredValue` holds it however it was set (option, array, `.required(fn)`).
  const required = st.originalRequiredValue ?? st.options?.required;
  if (
    st.isRequired === true &&
    typeof (Array.isArray(required) ? required[0] : required) !== 'function'
  )
    spec.required = true;
  if (st.options?.unique === true) spec.unique = true;
  const values = st.enumValues?.length ? st.enumValues : st.options?.enum;
  if (Array.isArray(values)) {
    const kept = values.filter((v): v is string | number | boolean =>
      ['string', 'number', 'boolean'].includes(typeof v),
    );
    if (kept.length > 0) spec.enum = kept.map((value) => ({ value }));
  }
  return spec;
}

/**
 * Properties of a Mongoose schema; dotted paths become nested objects. A
 * schema that contains itself (`children: [nodeSchema]`) is expanded once:
 * the inner occurrence is an object with no declared properties.
 */
export function propertiesOf(
  schema: MongooseSchemaLike,
  expanding = new Set<MongooseSchemaLike>(),
): SchemaProperty[] {
  expanding.add(schema);
  const root: SchemaProperty[] = [];
  for (const [path, st] of Object.entries(schema.paths)) {
    const parts = path.split('.');
    // Map value paths (`prices.$*`) are carried by the Map's own value type.
    if (parts.some((p) => p.startsWith('$'))) continue;
    let list = root;
    for (const part of parts.slice(0, -1)) {
      let parent = list.find((p) => p.name === part);
      if (!parent) list.push((parent = { name: part, logicalType: 'object' }));
      list = parent.properties ??= [];
    }
    list.push({ name: parts.at(-1)!, ...specOfSchemaType(st, expanding) });
  }
  expanding.delete(schema);
  return root;
}

/**
 * What the code promises: one contract object per Mongoose model, named by
 * its collection. `Mixed`, `Object` and untyped `Array` fields promise
 * nothing about their contents and are drafted that way.
 */
export function contractFromMongoose(
  models: MongooseModelLike[],
  options: ContractOptions,
): DataContract {
  return contractOf(
    options,
    models.map((m) => {
      const collection =
        m.collection?.collectionName ??
        m.collectionName ??
        m.schema.options?.collection ??
        m.modelName;
      const properties = propertiesOf(m.schema);
      // Mongoose adds the version key when the model compiles, outside `paths`.
      const versionKey = m.schema.options?.versionKey ?? '__v';
      if (versionKey && !properties.some((p) => p.name === versionKey))
        properties.push({ name: versionKey, logicalType: 'integer' });
      const id = properties.find((p) => p.name === '_id');
      if (id) id.primaryKey = true;
      return collectionObject(collection, properties, m.modelName);
    }),
  );
}

// ---------------------------------------------------------------- prisma

/** A field of Prisma's DMMF (`Prisma.dmmf.datamodel`, or `getDMMF()` from `@prisma/internals`). */
export interface PrismaFieldLike {
  name: string;
  dbName?: string | null;
  kind: string;
  type: string;
  isList?: boolean;
  isRequired?: boolean;
  isUnique?: boolean;
  isId?: boolean;
  nativeType?: readonly [string, readonly string[]] | null;
  relationName?: string | null;
}

export interface PrismaModelLike {
  name: string;
  dbName?: string | null;
  fields: readonly PrismaFieldLike[];
  uniqueFields?: readonly (readonly string[])[];
}

/** Prisma's DMMF datamodel: `Prisma.dmmf.datamodel` from a generated client. */
export interface PrismaDatamodelLike {
  models: readonly PrismaModelLike[];
  enums?: readonly {
    name: string;
    values: readonly { name: string; dbName?: string | null }[];
  }[];
  /** Composite types (MongoDB embedded documents). */
  types?: readonly { name: string; fields: readonly PrismaFieldLike[] }[];
}

const PRISMA_TYPES = new Map<string, PropertyShape>(
  Object.entries({
    String: { logicalType: 'string', physicalType: 'string' },
    Int: { logicalType: 'integer' },
    BigInt: { logicalType: 'integer', physicalType: 'long' },
    Float: { logicalType: 'number' },
    Decimal: { logicalType: 'number', physicalType: 'decimal' },
    Boolean: { logicalType: 'boolean', physicalType: 'bool' },
    DateTime: { logicalType: 'timestamp', physicalType: 'date' },
    Bytes: { physicalType: 'binData' },
    Json: {},
  }),
);

/**
 * What the code promises, from a Prisma schema: one contract object per
 * model, named by its collection (`@@map`, else the model name). Relation
 * fields are not stored and are left out; composite types become nested
 * objects; `@map` names, `@db.ObjectId`, enums, `@id`, `@unique` and
 * `@@unique` are kept.
 */
export function contractFromPrisma(
  datamodel: PrismaDatamodelLike,
  options: ContractOptions,
): DataContract {
  const enums = new Map(
    (datamodel.enums ?? []).map((e) => [
      e.name,
      e.values.map((v) => ({ value: v.dbName ?? v.name })),
    ]),
  );
  const types = new Map((datamodel.types ?? []).map((t) => [t.name, t]));
  const storedName = (f: PrismaFieldLike) => f.dbName ?? f.name;
  // A composite type already being expanded (it contains itself) promises nothing further.
  const expanding = new Set<string>();
  const fieldsOf = (fields: readonly PrismaFieldLike[]): SchemaProperty[] =>
    fields
      .filter((f) => !f.relationName && f.kind !== 'unsupported')
      .map((f) => {
        let spec: PropertyShape;
        if (f.kind === 'enum')
          spec = { logicalType: 'string', enum: enums.get(f.type) ?? [] };
        else if (f.kind === 'object') {
          const t = types.get(f.type);
          spec = { logicalType: 'object' };
          if (t && !expanding.has(t.name)) {
            expanding.add(t.name);
            spec.properties = fieldsOf(t.fields);
            expanding.delete(t.name);
          }
        } else spec = { ...PRISMA_TYPES.get(f.type) };
        if (f.nativeType?.[0] === 'ObjectId') spec.physicalType = 'objectId';
        if (spec.enum?.length === 0) delete spec.enum;
        const prop: SchemaProperty = f.isList
          ? { name: storedName(f), logicalType: 'array', items: spec }
          : { name: storedName(f), ...spec };
        if (f.isRequired && !f.isList) prop.required = true;
        if (f.isId) prop.primaryKey = true;
        if (f.isUnique) prop.unique = true;
        return prop;
      });
  return contractOf(
    options,
    datamodel.models.map((m) => {
      const byName = new Map(m.fields.map((f) => [f.name, storedName(f)]));
      const object = collectionObject(
        m.dbName ?? m.name,
        fieldsOf(m.fields),
        m.name,
      );
      const compound = (m.uniqueFields ?? []).filter((u) => u.length > 1);
      if (compound.length > 0)
        object.quality = compound.map((u) => ({
          metric: 'duplicateValues',
          mustBe: 0,
          arguments: { properties: u.map((n) => byName.get(n) ?? n) },
        }));
      return object;
    }),
  );
}
