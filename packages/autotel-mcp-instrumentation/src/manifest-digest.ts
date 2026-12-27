/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-known-value-widening -- Decodes SDK registration configs and schemas whose types vary by SDK and schema library; every field is read through values.ts. */
/** The fingerprint of a tool, resource or prompt definition. */
import {
  CALLBACK_MEMBERS,
  MAX_LAZIES,
  NAMING_KEYWORDS,
  NOT_TOLD,
  type SchemaSide,
  UNREAD,
  descriptorOf,
  isGetter,
  isHolder,
  isOpaque,
  isRawFields,
  isSchema,
  schemaAsJson,
  zodInternals,
} from './schema-reader.js';
import {
  type UnknownRecord,
  asFunction,
  asRecord,
  member,
  readProperty,
} from './values.js';

/** The parts of a registration that tell a model what a tool is and does. */
export const DEFINITION_FIELDS = [
  'title',
  'description',
  'inputSchema',
  'outputSchema',
  'annotations',
  'icons',
  'execution',
  '_meta',
  // What else a resource's metadata holds: a listing sends all of it.
  'metadata',
  // A resource's address, or its template, and what is there.
  'uri',
  'uriTemplate',
  'mimeType',
  'size',
  // Not McpServer's own names, but configs and surfaces state parameters here.
  'parameters',
  'arguments',
  'argsSchema',
];

/** The definition fields that hold a schema, or schemas by name. */
const SCHEMA_FIELDS = new Set([
  'inputSchema',
  'outputSchema',
  'parameters',
  'argsSchema',
]);

function fieldPosition(
  field: string,
  value: unknown,
  side: SchemaSide,
): Position['within'] {
  if (!SCHEMA_FIELDS.has(field)) return 'literal';
  return isRawFields(value, side) ? 'names' : 'schema';
}

/** Schema keywords that hold a value rather than a schema. */
const LITERAL_KEYWORDS = new Set([
  'const',
  'enum',
  'default',
  'examples',
  // Not a keyword, but where `zodStatement` puts a schema's metadata.
  'meta',
]);
/** The `z.lazy` schemas met so far, and what each stands for. */
interface Lazies {
  ids: Map<unknown, number>;
  contents: unknown[];
  /** How many values were read. */
  read: number;
}

/**
 * Far more than a real definition holds. One that uses each of its parts twice
 * doubles with every level, which a listing suffers too and a call must not.
 */
const MAX_VALUES = 100_000;

/** Stands in a schema for the `z.lazy` with this id. */
class LazyRef {
  constructor(readonly id: number) {}
}

/** Where in a definition a value stands. */
interface Position {
  side: SchemaSide;
  /**
   * Only a `schema`'s own `required` is a list whose order says nothing. An
   * `answer` is a value that the handler gets as it is.
   */
  within: 'schema' | 'names' | 'literal' | 'answer';
  ancestors: readonly unknown[];
  /** The key it is under, which JSON tells a `toJSON()`. */
  key?: string;
  lazies: Lazies;
}

/**
 * Notes what a `z.lazy` stands for, once, and puts a reference in its place.
 * Throws when that cannot be told yet: no digest is better than one that
 * changes when it can.
 */
function canonicalLazy(
  schema: unknown,
  stated: UnknownRecord,
  at: Position,
): unknown {
  const { ids, contents } = at.lazies;
  const known = ids.get(schema);
  if (known !== undefined) return new LazyRef(known);
  // Covers the first MAX_LAZIES; raise it for a schema with more.
  if (ids.size >= MAX_LAZIES) return '[more]';
  const meant = asFunction(stated.getter)?.();
  if (meant === NOT_TOLD) return meant;
  if (!isSchema(meant, at.side)) throw new TypeError('a z.lazy is not ready');
  const id = ids.size;
  ids.set(schema, id);
  // On its own, so that it reads the same wherever it is used.
  contents[id] = canonical(meant, {
    ...at,
    within: 'schema',
    ancestors: [],
  });
  return new LazyRef(id);
}

/**
 * A schema and its `z.lazy` contents as text. Recursion makes them a graph, so
 * those that say the same count as one, and are numbered in the order they are
 * met: sharing one or repeating it is no change. (Minimizing an automaton.)
 */
function withLazies(schema: unknown, { contents }: Lazies): string {
  const text = (value: unknown, nameOf: (id: number) => number | undefined) =>
    JSON.stringify(value, (_key, item: unknown) =>
      item instanceof LazyRef ? { '[lazy]': nameOf(item.id) } : item,
    ) ?? '';
  // All alike at first, then told apart by what they refer to until that
  // makes no more kinds.
  let kinds = contents.map(() => 0);
  for (let count = -1; count !== new Set(kinds).size;) {
    count = new Set(kinds).size;
    const found = new Map<string, number>();
    const previous = kinds;
    kinds = contents.map((content) => {
      const key = text(content, (id) => previous[id]);
      const kind = found.get(key) ?? found.size;
      found.set(key, kind);
      return kind;
    });
  }
  const names = new Map<number | undefined, number>();
  const met: number[] = [];
  const nameOf = (id: number) => {
    const kind = kinds[id];
    if (!names.has(kind)) {
      names.set(kind, names.size);
      met.push(id);
    }
    return names.get(kind);
  };
  const lines = [text(schema, nameOf)];
  // Grows as contents refer to more of them.
  for (const id of met) lines.push(text(contents[id], nameOf));
  return lines.join('\n');
}

/** A date with a time: as ISO text, or as `toUTCString()` or `toString()` do. */
const DATE_TIMES =
  /\d{4}-\d\d-\d\dT\d\d:\d\d[\d:.]*(?:Z|[+-]\d\d:?\d\d)?|[A-Z][a-z]{2},? [\w ]{11} \d\d:\d\d:\d\d GMT(?:[+-]\d{4}(?: \([^)]*\))?)?/g;

/** What can be the time in seconds or in milliseconds, or any other number. */
const TIMESTAMPS = /(?<!\d)\d{10}(?:\d{3})?(?!\d)/g;

/**
 * Zod 4 does not say whether a default is a value or a callback's, so it is
 * asked often enough to tell one of two at random (once in 2^31 it is missed).
 */
const TIMES_ASKED = 32;

/**
 * A default's value, unless it is made anew each time, such as an id: a digest
 * that changed by itself would mute the alert it is for. For the same reason a
 * date-time in it is left out, also a fixed one, for the two look alike. A bare
 * number is, only if it is the time right now.
 * Today's date without a time does count, as it changes what is listed.
 */
function steadyAnswer(ask: () => unknown, at: Position): string {
  const answer = () => {
    const from = Date.now();
    const json =
      JSON.stringify(canonical(ask(), { ...at, within: 'answer', key: '' })) ??
      '';
    const isNow = (digits: string) => {
      const unit = digits.length === 10 ? 1000 : 1;
      const time = Number(digits) * unit;
      return time >= Math.floor(from / unit) * unit && time <= Date.now();
    };
    return json
      .replaceAll(DATE_TIMES, '[time]')
      .replaceAll(TIMESTAMPS, (text) => (isNow(text) ? '[time]' : text));
  };
  const first = answer();
  for (let asked = 1; asked < TIMES_ASKED; asked++)
    if (answer() !== first) return '[varies]';
  return first;
}

function positionUnder(key: string, at: Position): Position['within'] {
  if (at.within === 'literal' || at.within === 'answer') return at.within;
  if (at.within === 'names') return 'schema';
  if (LITERAL_KEYWORDS.has(key)) return 'literal';
  return NAMING_KEYWORDS.has(key) ? 'names' : 'schema';
}

/**
 * Not even a getter is run in an output schema: the SDK has yet to use it, and
 * may be given another answer once we had the first.
 */
function isUnaskedGetter(
  holder: UnknownRecord | unknown[],
  key: string | number,
  at: Position,
): boolean {
  return at.side === 'output' && isGetter(holder, key);
}

/** What built-in a value is, such as `URL`. */
function tagOf(value: unknown): string {
  return Object.prototype.toString.call(value).slice(8, -1);
}

/**
 * A value that JSON would drop, reject or write like another one, such as a
 * bigint, under a key that no plain object has by accident. Read without its
 * own methods, which the application can replace.
 */
function keptFromJson(value: unknown, at: Position): UnknownRecord | undefined {
  const all = (items: Iterable<unknown>) => canonical([...items], at);
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- this asks about the representation itself.
  switch (typeof value) {
    case 'bigint': {
      return { '\0bigint': String(value) };
    }
    case 'number': {
      return Number.isFinite(value) && !Object.is(value, -0)
        ? undefined
        : { '\0number': Object.is(value, -0) ? '-0' : String(value) };
    }
    case 'undefined':
    case 'symbol':
    case 'function': {
      return at.within === 'answer'
        ? { [`\0${tagOf(value)}`]: true }
        : undefined;
    }
  }
  if (value instanceof RegExp)
    return { '\0regexp': String(structuredClone(value)) };
  if (value instanceof Map)
    return { '\0map': all(Map.prototype.entries.call(value)) };
  if (value instanceof Set)
    return { '\0set': all(Set.prototype.values.call(value)) };
  if (at.side === 'input') return undefined;
  if (value instanceof Date)
    return { '\0date': Date.prototype.getTime.call(value) };
  if (value instanceof URL)
    return { '\0url': URL.prototype.toString.call(value) };
  return undefined;
}

/** Holders of a plain value: `new Number(1)`. */
const BOXES = [Number, String, Boolean];

/**
 * A value as plain JSON that does not depend on the order it was written in:
 * a reformatted tool file must not read as a changed tool, or the alert gets
 * muted.
 */
function canonical(value: unknown, at: Position, listed = false): unknown {
  if (value === UNREAD) throw new TypeError('part of a schema is unread');
  if (++at.lazies.read > MAX_VALUES) throw new RangeError('too much to digest');
  // Which one it leads back to, counted from the top.
  const above = at.ancestors.indexOf(value);
  if (above !== -1) return `[recursive ${above}]`;
  const ancestors = isHolder(value) ? [...at.ancestors, value] : at.ancestors;
  const inside: Position = { ...at, ancestors };
  if (at.side === 'output' && at.within === 'schema' && isOpaque(value))
    return '[opaque]';
  // Listed as what it says it is. Asked once, as JSON does.
  const isListedAsSchema = at.within === 'schema' && isSchema(value, at.side);
  const isAsked = at.side === 'input' && !listed && !isListedAsSchema;
  const toJson =
    isAsked && isHolder(value) && asFunction(member(value, 'toJSON'));
  if (toJson) {
    const answer = toJson.call(value, at.key ?? '');
    const said = canonical(answer, answer === value ? at : inside, true);
    // The handler gets the object itself, not what it says.
    return at.within === 'answer'
      ? { [`\0${tagOf(value)}`]: said, data: canonical(value, at, true) }
      : said;
  }
  // As JSON takes them.
  // An output schema's own `valueOf()` is application code, which a copy lacks.
  if (isHolder(value) && BOXES.some((box) => value instanceof box))
    return at.side === 'output'
      ? structuredClone(value).valueOf()
      : value.valueOf();
  const kept = keptFromJson(value, inside);
  if (kept) return kept;
  if (Array.isArray(value)) {
    // Its holes too, which are listed one by one.
    at.lazies.read += value.length;
    if (at.lazies.read > MAX_VALUES) throw new RangeError('too much to digest');
    return Array.from({ length: value.length }, (_, index) => {
      if (isUnaskedGetter(value, index, at)) return '[not asked]';
      // A gap may be filled by a getter it inherits.
      const isGap = at.side === 'output' && !Object.hasOwn(value, index);
      return isGap
        ? undefined
        : canonical(value[index], { ...inside, key: String(index) });
    });
  }
  // `_meta` and constants are advertised as they are, whatever they look like,
  // and a field by any name does not make its siblings a schema.
  const schema =
    at.within === 'schema' ? schemaAsJson(value, at.side) : undefined;
  const record = schema ?? asRecord(value);
  // JSON leaves a function out, unless it has a `toJSON` to call.
  if (!record) return asFunction(value) ? undefined : value;
  const here: Position = schema ? { ...at, within: 'schema' } : at;
  const under = (within: Position['within']): Position => ({
    ...at,
    within,
    ancestors,
  });
  // This package targets ES2022, where `toSorted` does not exist. Both arrays
  // sorted here are fresh, so no caller can observe it.
  return Object.fromEntries(
    Object.keys(record)
      // eslint-disable-next-line unicorn/no-array-sort -- ES2022 target, see above
      .sort()
      .map((key) => {
        const runsNothing = at.side === 'output';
        if (isUnaskedGetter(record, key, at)) return [key, '[not asked]'];
        const field = record[key];
        const ask = schema && asFunction(field);
        // Zod 4 has its answer to a `z.lazy`, or `UNREAD`.
        const isAnswered =
          key === 'getter' && zodInternals(value) !== undefined;
        if (
          ask &&
          runsNothing &&
          !isAnswered &&
          (CALLBACK_MEMBERS.has(key) || key === 'getter')
        )
          return [key, '[not asked]'];
        if (ask && CALLBACK_MEMBERS.has(key))
          return [key, steadyAnswer(ask, under('literal'))];
        if (ask && key === 'getter')
          return [key, canonicalLazy(value, record, under('schema'))];
        const said = canonical(field, {
          ...under(positionUnder(key, here)),
          key,
        });
        return key === 'required' &&
          here.within === 'schema' &&
          Array.isArray(said)
          ? // eslint-disable-next-line unicorn/no-array-sort -- ES2022 target, see above
            [key, said.sort()]
          : [key, said];
      }),
  );
}

/**
 * SHA-256 of what a model is told about a tool, resource or prompt: its name,
 * title, description, input and output schemas, annotations and the other
 * fields a listing carries (`DEFINITION_FIELDS`). Truncated to
 * 64 bits. It is of how a schema is declared: the same type written another way,
 * such as inline instead of in a `z.lazy`, is a change.
 *
 * Undefined while something in a schema is not ready, or was never read (see
 * `UNREAD`), and for a definition too large to read on each call. A `tools/list` or a validation reads it.
 *
 * It holds what Zod itself notes of a schema, so a Zod upgrade can change it.
 * The parameters that task handles add to a listing are not in it.
 *
 * Of an input schema the application's other callbacks are run, as a listing
 * does; a default that is made anew each time is left out (see
 * `steadyAnswer`). Of an output schema no callback is run, so a default's value
 * in it, and what a Zod 3 `z.lazy` stands for, are not covered.
 *
 * Web Crypto rather than `node:crypto`, so this works unchanged on Workers and
 * in the browser. Truncated because the job is change detection on an attribute
 * a backend groups by: 64 bits is far past the point where an accidental
 * collision between two versions of one tool is a real risk, and a full digest
 * is just a longer label.
 */
export async function manifestDigest(
  type: 'tool' | 'resource' | 'prompt',
  name: string,
  definition: unknown,
): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  try {
    const stated = Object.fromEntries(
      DEFINITION_FIELDS.map((field) => {
        const holder = asRecord(definition);
        const isOutput = field === 'outputSchema';
        if (isOutput && holder && descriptorOf(holder, field)?.get)
          return [field, '[not asked]'];
        const value = readProperty(definition, field);
        const side = isOutput ? 'output' : 'input';
        const at: Position = {
          side,
          within: fieldPosition(field, value, side),
          ancestors: [],
          lazies: { ids: new Map(), contents: [], read: 0 },
        };
        return isOutput && isOpaque(value)
          ? [field, '[opaque]']
          : [
              field,
              withLazies(canonical(value, { ...at, key: field }), at.lazies),
            ];
      }),
    );
    const digest = await subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify([type, name, stated])),
    );
    return [...new Uint8Array(digest)]
      .slice(0, 8)
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}
