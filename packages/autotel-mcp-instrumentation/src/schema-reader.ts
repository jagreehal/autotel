/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-known-value-widening -- Decodes SDK registration configs and schemas whose types vary by SDK and schema library; every field is read through values.ts. */
/**
 * Reads the schemas a registration carries (Zod 3 and 4, Standard Schema, JSON
 * Schema) without settling anything the SDK has yet to read.
 */
import {
  type UnknownFunction,
  type UnknownRecord,
  asFunction,
  asNumber,
  asRecord,
  asString,
  callIfPresent,
  member,
  readProperty,
} from './values.js';

/**
 * Whether a schema can only be read through another library's code. Nobody can
 * tell what that settles, so it is not run on an output schema, which the SDK
 * has yet to use. A deliberate limit: the digest says that there is one, and
 * does not change with it.
 */
export function isOpaque(schema: unknown): boolean {
  return isStandard(schema, 'output') && !isZod(schema);
}

/** How a member is declared, its own or an inherited one. */
export function descriptorOf(
  holder: UnknownRecord | UnknownFunction,
  key: string,
): PropertyDescriptor | undefined {
  let at: unknown = holder;
  while (at) {
    const stated = Object.getOwnPropertyDescriptor(at, key);
    if (stated) return stated;
    at = Object.getPrototypeOf(at);
  }
  return undefined;
}

/** What a schema says of itself as a Standard Schema; its getter may throw. */
function standardOf(value: unknown): unknown {
  // SAFETY: a schema may be callable (ArkType), and a function has members too.
  const holder = (asFunction(value) ?? asRecord(value)) as
    { '~standard'?: unknown } | undefined;
  try {
    return holder?.['~standard'];
  } catch {
    return undefined;
  }
}

/**
 * Whether a value is a Standard Schema, told for an output schema without
 * running a getter. Raw fields can have one by that name, which is a schema
 * itself.
 */
function isStandard(value: unknown, side: SchemaSide = 'input'): boolean {
  const holder = asFunction(value) ?? asRecord(value);
  if (!holder || !('~standard' in holder)) return false;
  const stated = descriptorOf(holder, '~standard');
  // A getter is not run, but raw fields have it as their own, beside others.
  if (stated?.get && side === 'output')
    return (
      !Object.hasOwn(holder, '~standard') ||
      !ownValues(value).some((field) => isZod(field))
    );
  // Any JSON Schema can have a keyword by that name too.
  const standard = asRecord(stated?.get ? standardOf(value) : stated?.value);
  return (
    standard !== undefined &&
    'vendor' in standard &&
    ('validate' in standard || 'jsonSchema' in standard) &&
    !isZod(standard)
  );
}

/** How a schema is advertised: what a caller sends, or what it gets back. */
export type SchemaSide = 'input' | 'output';

/** Definition members whose reading runs the application's own callback. */
export const CALLBACK_MEMBERS = new Set(['defaultValue', 'catchValue']);

/** What a value has of its own under a name, without running a getter. */
function ownValue(source: unknown, key: string): unknown {
  const holder = asFunction(source) ?? asRecord(source);
  return holder && Object.getOwnPropertyDescriptor(holder, key)?.value;
}

export function isGetter(
  holder: UnknownRecord | unknown[],
  key: string | number,
): boolean {
  return Object.getOwnPropertyDescriptor(holder, key)?.get !== undefined;
}

/** Where a Zod 4 schema keeps its own. Raw fields can have one by that name. */
export function zodInternals(value: unknown): UnknownRecord | undefined {
  const internals = asRecord(ownValue(value, '_zod'));
  return internals && ownValue(internals, '_zod') === undefined
    ? internals
    : undefined;
}

/** Whether a value is a Zod 3 or 4 schema, told without reading its fields. */
function isZod(value: unknown): boolean {
  return (
    zodInternals(value) !== undefined ||
    asString(ownValue(ownValue(value, '_def'), 'typeName')) !== undefined
  );
}

/**
 * Whether a schema has to be left alone until the tool is called. Zod keeps
 * what a field's getter first returns, so reading a schema while its module is
 * still loading can change what the tool then accepts. By the first call the
 * SDK has read what it was given (see `UNREAD`).
 */
export function isReadOnFirstCall(schema: unknown): boolean {
  // Asked with `in`, which also finds a class's getter and does not run it.
  const converts = (value: unknown) =>
    asFunction(value) !== undefined ||
    isStandard(value, 'output') ||
    isZod(value);
  const members = Object.getOwnPropertyDescriptors(asRecord(schema) ?? {});
  return (
    converts(schema) ||
    Object.values(members).some(
      (member) => member.get !== undefined || converts(member.value),
    )
  );
}

/** What a record holds, without running a getter in it. */
function ownValues(record: unknown): unknown[] {
  return Object.values(
    Object.getOwnPropertyDescriptors(asRecord(record) ?? {}),
  ).map((member) => member.value);
}

/** A function that does no more than return a variable: calling it is safe. */
const RETURNS_VARIABLE =
  /^(?:\(\)\s*=>\s*[\w$]+|function\s*\(\)\s*\{\s*return [\w$]+;?\s*\})$/;

/**
 * The fields of a Zod 3 object, if they can be told without running anything:
 * those a validation has used, or those of an object that was written out. One
 * made with `extend` runs what it extends, which may be a `z.late.object`.
 */
function settledFields(schema: unknown): unknown {
  const used = ownValue(ownValue(schema, '_cached'), 'shape');
  if (used !== undefined) return used;
  const ask = asFunction(ownValue(ownValue(schema, '_def'), 'shape'));
  return ask && RETURNS_VARIABLE.test(Function.prototype.toString.call(ask))
    ? ask()
    : undefined;
}

function registryEntry(schema: unknown): unknown {
  if (zodInternals(schema) === undefined) return undefined;
  const registry = asRecord(member(globalThis, '__zod_globalRegistry'));
  return asFunction(registry?.get)?.call(registry, schema);
}

/**
 * The same, with the getters in it as they are. Zod runs them when asked, and a
 * schema passes its metadata on to those derived from it, except the id.
 */
function unreadRegistryEntry(schema: unknown): UnknownRecord | undefined {
  const internals = zodInternals(schema);
  if (internals === undefined) return undefined;
  const registry = asRecord(member(globalThis, '__zod_globalRegistry'));
  const entries = asRecord(registry?._map);
  const own = asRecord(asFunction(entries?.get)?.call(entries, schema));
  const inherited = unreadRegistryEntry(ownValue(internals, 'parent'));
  if (!own && !inherited) return undefined;
  const { id: _id, ...passedOn } = Object.getOwnPropertyDescriptors(
    inherited ?? {},
  );
  return Object.defineProperties(
    {},
    { ...passedOn, ...Object.getOwnPropertyDescriptors(own ?? {}) },
  );
}

/** A `.catch()` callback may need the input that failed; there is none here. */
function withoutInput(def: UnknownRecord, key: string): unknown {
  try {
    return callIfPresent(def, key);
  } catch {
    return '[varies]';
  }
}

/**
 * What nobody has read of a Zod 4 schema: a `z.lazy`, a field's getter, or the
 * fields of an extended object. Zod keeps the first answer, so being the first
 * to ask can change what a tool accepts, or what its results may be. A listing
 * or a validation asks; until one has, there is no digest.
 */
export const UNREAD = Symbol('unread');

/** Zod before 4.4 does not note that it read a `z.lazy`, so nobody can tell. */
export const NOT_TOLD = '[not told]';

/** What Zod 4 was told that a `z.lazy` stands for. */
function lazyAnswer(schema: unknown, def: UnknownRecord): unknown {
  const version = readProperty(zodInternals(schema), 'version');
  const minor = asNumber(readProperty(version, 'minor')) ?? 0;
  return (
    ownValue(def, '_cachedInner') ??
    (readProperty(version, 'major') === 4 && minor < 4 ? NOT_TOLD : UNREAD)
  );
}

/** The fields a listing would show, or those a validation got, if it cannot. */
function writtenFields(schema: unknown): unknown {
  try {
    return readProperty(schema, 'shape');
  } catch (error) {
    const used = ownValue(ownValue(schema, '_cached'), 'shape');
    if (used === undefined) throw error;
    return used;
  }
}

/** An object schema's fields, without settling any. */
function fieldsOf(
  schema: unknown,
  def: UnknownRecord,
  side: SchemaSide,
): unknown {
  if (asString(ownValue(def, 'typeName')) === 'ZodObject')
    // Zod 3 has a callback for some objects, and keeps what a validation got.
    return side === 'output'
      ? (settledFields(schema) ?? UNREAD)
      : writtenFields(schema);
  const own = Object.getOwnPropertyDescriptor(def, 'shape');
  if (!own?.get) return own?.value;
  // Zod's note of the fields as they were written: reading `shape` copies them.
  const written = asRecord(member(own.get, 'raw'));
  if (!written) return UNREAD;
  return Object.fromEntries(
    Object.entries(Object.getOwnPropertyDescriptors(written))
      .filter(([, field]) => field.enumerable)
      .map(([name, field]) => [name, field.get ? UNREAD : field.value]),
  );
}

/**
 * What a Zod 3 or 4 schema (or a Zod 4 check) states, with its nested schemas
 * as they are. Undefined for anything else. What only the application's own
 * callback can tell is left as a function to ask: a default's value, and the
 * `getter` of a `z.lazy`.
 */
export function zodStatement(
  value: unknown,
  side: SchemaSide = 'input',
): UnknownRecord | undefined {
  const zod3 = asRecord(ownValue(value, '_def'));
  const def =
    asRecord(ownValue(zodInternals(value), 'def')) ??
    (asString(ownValue(zod3, 'typeName')) === undefined ? undefined : zod3);
  if (!def) return undefined;
  const stated: UnknownRecord = {};
  for (const key of Object.keys(def))
    if (CALLBACK_MEMBERS.has(key))
      stated[key] = () =>
        // Zod 4 answers for a default itself, and the value may be a function.
        key === 'defaultValue' &&
        asString(ownValue(def, 'typeName')) === undefined
          ? def[key]
          : key === 'defaultValue'
            ? callIfPresent(def, key)
            : withoutInput(def, key);
    else if (key === 'getter')
      stated[key] = () =>
        asString(ownValue(def, 'typeName')) === undefined
          ? lazyAnswer(value, def)
          : callIfPresent(def, key);
    // That note is there only once it was asked.
    else if (key !== 'shape' && key !== '_cachedInner')
      stated[key] =
        side === 'output' && isGetter(def, key) ? '[not asked]' : def[key];
  // Zod 4's registry entry: a title, examples and whatever else is listed. Zod
  // Mini has no method for it, and all copies of Zod 4 share the one registry.
  stated.meta =
    side === 'output'
      ? unreadRegistryEntry(value)
      : (callIfPresent(value, 'meta') ?? registryEntry(value));
  // On an output, what is noted of a description, for asking runs a getter.
  stated.description =
    side === 'output'
      ? ownValue(def, 'description')
      : (readProperty(value, 'description') ??
        readProperty(stated.meta, 'description'));
  stated.fields = fieldsOf(value, def, side);
  return stated;
}

/** What a `z.lazy` stands for, if that can be told yet. */
export function lazyContents(stated: UnknownRecord | undefined): unknown {
  try {
    return asFunction(stated?.getter)?.();
  } catch {
    return undefined;
  }
}

/**
 * What a Zod schema states, or another Standard Schema as JSON Schema where it
 * has one. Undefined when it is not a schema. A Zod one is not converted: that
 * settles what is unread, and runs callbacks.
 */
export function schemaAsJson(
  value: unknown,
  side: SchemaSide,
): UnknownRecord | undefined {
  const stated = zodStatement(value, side);
  if (stated) return stated;
  // Of an output, a foreign one is not read at all (see `isOpaque`).
  if (side === 'output' || !isStandard(value)) return undefined;
  const standard = standardOf(value);
  if (standard === undefined) return undefined;
  const converter = asRecord(readProperty(standard, 'jsonSchema'));
  try {
    const json = asRecord(
      asFunction(converter?.[side])?.call(converter, {
        target: 'draft-2020-12',
      }),
    );
    if (json) return json;
  } catch {
    // A type JSON Schema cannot express, such as a date.
  }
  return { description: asString(readProperty(value, 'description')) };
}

/** The raw form the SDKs accept for a schema: Zod fields by name. */
export function isRawFields(
  value: unknown,
  side: SchemaSide = 'input',
): boolean {
  if (isSchema(value, side)) return false;
  const fields =
    side === 'output' ? ownValues(value) : Object.values(asRecord(value) ?? {});
  return fields.some((field) => isZod(field));
}

/** Those that hold schemas by a name of the author's choosing. */
export const NAMING_KEYWORDS = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'dependentSchemas',
  'dependencies',
  'fields',
]);

/** Enough for real schemas; one that makes new ones forever stops here. */
export const MAX_LAZIES = 100;

/** Zod's own schemas, or a value with `~standard`. */
export function isSchema(value: unknown, side: SchemaSide): boolean {
  return isZod(value) || isStandard(value, side);
}

/** Whether other values can be in it, and it in them. */
export function isHolder(value: unknown): value is object {
  return (
    Array.isArray(value) || (asFunction(value) ?? asRecord(value)) !== undefined
  );
}
