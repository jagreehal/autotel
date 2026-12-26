/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-known-value-widening -- Decodes SDK registration configs and schemas whose types vary by SDK and schema library; every field is read through values.ts. */
/** What a definition says of each of its parameters, for the classifier and the budgets. */
import {
  MAX_LAZIES,
  isHolder,
  isRawFields,
  lazyContents,
  schemaAsJson,
  zodStatement,
  NAMING_KEYWORDS,
} from './schema-reader.js';
import {
  type UnknownRecord,
  asRecord,
  asString,
  readProperty,
} from './values.js';

/** One parameter, as the manifest surface describes it. */
export interface ParameterDescription {
  /** What the schema calls it, when it is listed under a numbered name. */
  name?: string;
  description?: string;
}

/** Parameter descriptions by name, however the config spelled them. */
export type ParameterDescriptions = Record<string, ParameterDescription>;

/** The schema a Zod wrapper takes its input through, if it is one. */
function wrappedBy(zod: UnknownRecord | undefined): unknown {
  // `z.preprocess`: a transform, then the schema that says what is accepted.
  if (zodStatement(zod?.in)?.type === 'transform') return zod?.out;
  // Zod 3's `brand()` and `promise()`; an array has its items there.
  if (zod?.typeName === 'ZodBranded' || zod?.typeName === 'ZodPromise')
    return zod.type;
  return zod?.innerType ?? zod?.in ?? zod?.schema ?? lazyContents(zod);
}

/** More parts than a schema written by hand has. */
const MAX_PARTS = 1000;

/** Where a union or an intersection keeps its parts: Zod's names, JSON's. */
const PART_LISTS = ['options', 'anyOf', 'oneOf', 'allOf'];
/** Keywords for one more schema of the same value, for several by name, and for a reference. */
const PART_KEYWORDS = ['if', 'then', 'else', 'not'];
const PARTS_BY_NAME = ['dependentSchemas', 'dependencies'];
const REFERENCES = ['$ref', '$dynamicRef', '$recursiveRef'];

/** The fragment of a local `$ref`: a JSON Pointer, or an anchor's name. */
function fragmentOf(ref: string): string {
  try {
    return decodeURIComponent(ref.slice(1));
  } catch {
    // Not encoded.
    return ref.slice(1);
  }
}

/** Keywords of JSON Schema that hold a schema or a list of them. */
const SCHEMA_KEYWORDS = [
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'items',
  'prefixItems',
  'additionalItems',
  'unevaluatedItems',
  'additionalProperties',
  'unevaluatedProperties',
  'propertyNames',
  'contains',
  'contentSchema',
];

/** The schemas one level into a JSON Schema, and nothing that is data. */
function schemasIn(schema: unknown): unknown[] {
  // `fields` is Zod's.
  const naming = [...NAMING_KEYWORDS].filter((keyword) => keyword !== 'fields');
  const named = naming.flatMap((keyword) =>
    Object.values(asRecord(readProperty(schema, keyword)) ?? {}),
  );
  const held = SCHEMA_KEYWORDS.flatMap((keyword) =>
    readProperty(schema, keyword),
  );
  return [...named, ...held];
}

/** The part of a JSON Schema with an `$anchor`, however deep. */
function anchored(root: unknown, anchor: string): unknown {
  const parts = new Set([root]);
  // A Set also visits what is added on the way, and nothing twice.
  for (const part of parts) {
    // An embedded schema with its own `$id` has anchors of its own.
    if (part !== root && asString(readProperty(part, '$id')) !== undefined)
      continue;
    if (
      readProperty(part, '$anchor') === anchor ||
      readProperty(part, '$dynamicAnchor') === anchor
    )
      return part;
    if (parts.size > MAX_PARTS) return undefined;
    for (const value of schemasIn(part)) if (isHolder(value)) parts.add(value);
  }
  return undefined;
}

/** What a `$ref` stands for within its schema. One hop: that may have one too. */
function referenced(ref: string | undefined, root: unknown): unknown {
  if (!root || !ref?.startsWith('#')) return undefined;
  const fragment = fragmentOf(ref);
  if (fragment === '') return root;
  if (!fragment.startsWith('/')) return anchored(root, fragment);
  return fragment
    .slice(1)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce(
      (within, part) =>
        Array.isArray(within)
          ? within[Number(part)]
          : readProperty(within, part),
      root,
    );
}

/** The other schemas that say something of the same value as this one. */
function partsOfSchema(
  stated: UnknownRecord | undefined,
  root: unknown,
): unknown[] {
  return [
    // Of a Zod intersection.
    stated?.left,
    stated?.right,
    ...REFERENCES.map((key) => referenced(asString(stated?.[key]), root)),
    ...PART_LISTS.flatMap((key) => {
      const list = stated?.[key];
      return Array.isArray(list) ? list : [];
    }),
    ...PART_KEYWORDS.map((key) => stated?.[key]),
    ...PARTS_BY_NAME.flatMap((key) =>
      Object.values(asRecord(stated?.[key]) ?? {}),
    ),
  ];
}

/** Which schemas were read, each once within the schema its `$ref` is about. */
class Visits {
  private readonly seen = new Map<unknown, Set<unknown>>();
  private count = 0;

  isFirst(schema: unknown, within: unknown): boolean {
    const scopes = this.seen.get(schema) ?? new Set<unknown>();
    if (scopes.has(within) || this.count >= MAX_PARTS) return false;
    this.seen.set(schema, scopes.add(within));
    this.count += 1;
    return true;
  }
}

/** The keys that a Zod 4 record lists, where it has a fixed set of them. */
function recordKeys(zod: UnknownRecord | undefined): string[] {
  const key = zod?.type === 'record' ? zodStatement(zod.keyType) : undefined;
  if (Array.isArray(key?.values)) return key.values.map(String);
  const entries = Object.entries(asRecord(key?.entries) ?? {});
  const numbers = new Set(entries.map(([, value]) => value));
  // A numeric enum of TypeScript also names each of its values.
  const members = entries.filter(([name]) => !numbers.has(Number(name)));
  return members.map(([, value]) => String(value));
}

/** A parameter's name, its schema and the JSON Schema that is part of. */
type Parameter = [name: string, schema: unknown, root?: unknown];

/**
 * The top-level parameters a schema takes, whichever form it was declared in.
 * A union can name one twice, with a description each.
 */
function parameterEntries(
  schema: unknown,
  visits = new Visits(),
  depth = 0,
  above?: unknown,
): Parameter[] {
  // A `z.lazy` can make a new schema each time it is asked.
  if (schema === undefined || depth > MAX_LAZIES) return [];
  if (!visits.isFirst(schema, above)) return [];
  const zod = zodStatement(schema);
  const stated =
    zod ??
    (isRawFields(schema)
      ? { fields: schema }
      : (schemaAsJson(schema, 'input') ?? asRecord(schema)));
  if (!stated) return [];
  // One with an `$id` of its own is what the references in it are within.
  const isRoot = above === undefined || asString(stated.$id) !== undefined;
  const root = zod ? undefined : isRoot ? stated : above;
  // `.transform()`, `.refine()` and such wrap the object that has the fields.
  const parts = [wrappedBy(zod), ...partsOfSchema(stated, root)];
  const raw = zod !== undefined || isRawFields(schema);
  const fields = readProperty(stated, raw ? 'fields' : 'properties');
  return [
    ...recordKeys(zod).map((name): Parameter => [name, zod?.valueType]),
    ...Object.entries(asRecord(fields) ?? {}).map(
      ([name, field]): Parameter => [name, field, root],
    ),
    ...parts.flatMap((part) => parameterEntries(part, visits, depth + 1, root)),
  ];
}

/**
 * All that a parameter is said to be: its description, which Zod may keep inside
 * `.optional()` and such, then those of a union's branches.
 */
function descriptionsOf(
  parameter: unknown,
  root?: unknown,
  visits = new Visits(),
): string[] {
  let schema = parameter;
  let own: string | undefined;
  let within = root;
  const branches: unknown[] = [];
  // Once each, for a schema can lead back to itself.
  while (asRecord(schema) && visits.isFirst(schema, within)) {
    const zod = zodStatement(schema);
    const stated = zod ?? asRecord(schema);
    own ??= asString(stated?.description);
    if (root && asString(stated?.$id) !== undefined) within = stated;

    branches.push(...partsOfSchema(stated, within));
    schema = wrappedBy(zod);
  }
  const said = branches.flatMap((branch) =>
    descriptionsOf(branch, within, visits),
  );
  return [...new Set(own === undefined ? said : [own, ...said])];
}

export function extractParameterDescriptions(
  config: UnknownRecord,
): ParameterDescriptions | undefined {
  // A tool states its parameters as a JSON schema's `properties`, an object
  // of `parameters`, or a list of `arguments` - all three are in the wild.
  const listed = Array.isArray(config.arguments) ? config.arguments : [];
  return (
    describeParameters(parameterEntries(config.inputSchema)) ??
    describeParameters(parameterEntries(config.argsSchema)) ??
    describeParameters(Object.entries(asRecord(config.parameters) ?? {})) ??
    describeParameters(
      listed.flatMap((item) => {
        const name = asString(asRecord(item)?.name);
        return name === undefined ? [] : [[name, item]];
      }),
    )
  );
}

/** Descriptions by name. One name described twice is numbered: `q`, `q#2`. */
function describeParameters(
  entries: Parameter[],
): ParameterDescriptions | undefined {
  // A Map, for a parameter may be called `constructor`.
  const described = new Map<string, ParameterDescription>();
  const names = new Set(entries.map(([name]) => name));
  const said = entries.flatMap(([name, parameter, root]) => {
    const [first, ...others] = descriptionsOf(parameter, root);
    return [first, ...others].map((description) => ({ name, description }));
  });
  for (const { name, description } of said) {
    // Named again, and nothing said of it.
    if (description === undefined && described.has(name)) continue;
    let key = name;
    // A numbered name may be another parameter's own, listed or yet to be.
    for (
      let count = 2;
      described.has(key) || (key !== name && names.has(key));
      count += 1
    ) {
      const listed = described.get(key);
      const isSame = listed && (listed.name ?? key) === name;
      if (isSame && listed.description === description) break;
      key = `${name}#${count}`;
    }
    described.set(key, key === name ? { description } : { name, description });
  }
  return described.size > 0 ? Object.fromEntries(described) : undefined;
}
