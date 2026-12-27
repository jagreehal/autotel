import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { z as zod3 } from 'zod/v3';
import {
  extractManifestTextSurface,
  MCP_CHAR_BUDGETS,
  validateToolBudget,
} from './security.js';
import type { UnknownRecord } from './values.js';

/** Either major under one type. */
function asZod4(lib: typeof z | typeof zod3): typeof z {
  // SAFETY: the calls used here exist in both majors with the same meaning.
  return lib as typeof z;
}

describe('parameter descriptions', () => {
  it('registers a tool whose recursive schema is not ready yet', () => {
    const inputSchema = z.object({
      get child(): z.ZodString {
        throw new ReferenceError('not initialized');
      },
    });
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ child: { description: undefined } });
  });

  it('reads the parameters of every branch of a union', () => {
    const branches = (lib: typeof z | typeof zod3) => {
      const zod = asZod4(lib);
      const branch = (kind: string, text: string) =>
        zod.object({ kind: zod.literal(kind), q: zod.string().describe(text) });
      return [
        zod.discriminatedUnion('kind', [
          branch('a', 'First'),
          branch('b', 'Second'),
        ]),
        zod.union([branch('a', 'First'), branch('b', 'Second')]),
        zod.intersection(branch('a', 'First'), branch('a', 'Second')),
      ];
    };
    const property = (description: string) => ({
      properties: { kind: {}, q: { description } },
    });
    const json = ['anyOf', 'oneOf', 'allOf'].map((list) => ({
      [list]: [property('First'), property('Second')],
    }));
    for (const inputSchema of [...branches(z), ...branches(zod3), ...json])
      expect(
        extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
      ).toEqual({
        kind: { description: undefined },
        q: { description: 'First' },
        'q#2': { name: 'q', description: 'Second' },
      });
  });

  it('lists parameters named like members of every object', () => {
    const inputSchema = z.object({
      constructor: z.string().describe('First'),
      toString: z.string().describe('Second'),
    });
    const { parameters } = extractManifestTextSurface('tool', 't', {
      inputSchema,
    });
    expect(Object.entries(parameters ?? {})).toEqual([
      ['constructor', { description: 'First' }],
      ['toString', { description: 'Second' }],
    ]);
  });

  it('gives no repeat the name of another parameter', () => {
    const name = 'n'.repeat(MCP_CHAR_BUDGETS.PARAM_NAME - 1);
    const surface = extractManifestTextSurface('tool', 't', {
      inputSchema: {
        anyOf: [
          { properties: { [name]: { description: 'First' } } },
          { properties: { [name]: { description: 'Second' } } },
          { properties: { [`${name}#2`]: { description: 'Third' } } },
        ],
      },
    });
    expect(Object.keys(surface.parameters ?? {})).toEqual([
      name,
      `${name}#3`,
      `${name}#2`,
    ]);
    expect(validateToolBudget(surface)).toMatchObject([
      { field: `param.name:${name}#2` },
    ]);
  });

  it('does not measure the number it gives a repeated name', () => {
    const name = 'n'.repeat(MCP_CHAR_BUDGETS.PARAM_NAME);
    const branch = (text: string) => ({
      properties: { [name]: { description: text } },
    });
    const surface = extractManifestTextSurface('tool', 't', {
      inputSchema: { anyOf: [branch('First'), branch('Second')] },
    });
    expect(Object.keys(surface.parameters ?? {})).toHaveLength(2);
    expect(validateToolBudget(surface)).toEqual([]);
  });

  it.each([
    ['a Zod 4 object', z.object({ q: z.string().describe('Say hi') })],
    ['a wrapped field', { q: z.string().describe('Say hi').optional() }],
    ['a Zod 3 object', zod3.object({ q: zod3.string().describe('Say hi') })],
    ['a raw Zod 3 shape', { q: zod3.string().describe('Say hi').optional() }],
    [
      'a transformed Zod 4 object',
      z.object({ q: z.string().describe('Say hi') }).transform((v) => v),
    ],
    [
      'a preprocessed Zod 4 object',
      z.preprocess((v) => v, z.object({ q: z.string().describe('Say hi') })),
    ],
    [
      'a refined Zod 3 object',
      zod3
        .object({ q: zod3.string().describe('Say hi') })
        .refine(() => true)
        .transform((v) => v),
    ],
    ['JSON Schema', { properties: { q: { description: 'Say hi' } } }],
  ])('shows the classifier the parameters of %s', (_what, inputSchema) => {
    const { parameters } = extractManifestTextSurface('tool', 't', {
      inputSchema,
    });
    expect(parameters).toEqual({ q: { description: 'Say hi' } });
  });

  it('lists the parameters of a union that never ends', () => {
    const tree = (): z.ZodType =>
      z.union([
        z.object({ leaf: z.string().describe('A leaf') }),
        z.lazy(tree),
        z.lazy(tree),
      ]);
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema: tree() })
        .parameters,
    ).toEqual({ leaf: { description: 'A leaf' } });
  });

  it('measures a parameter name whatever its descriptor says', () => {
    const long = 'x'.repeat(200);
    const violations = validateToolBudget({
      name: 't',
      parameters: { [long]: { name: long } },
    });
    expect(violations).toHaveLength(1);
  });

  it('describes the parameters behind a $ref', () => {
    const inputSchema = {
      $ref: '#/$defs/in~1put',
      $defs: {
        'in/put': {
          type: 'object',
          properties: {
            q: { type: 'string', description: 'query' },
            page: { $ref: '#/$defs/page' },
            self: { $ref: '#/$defs/loop' },
          },
        },
        page: { type: 'number', description: 'which page' },
        loop: { $ref: '#/$defs/loop' },
      },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({
      q: { description: 'query' },
      page: { description: 'which page' },
      self: { description: undefined },
    });
  });

  it('never replaces a parameter by a numbered repeat of another', () => {
    const inputSchema = {
      anyOf: [
        {
          properties: { q: { description: 'a' }, 'q#2': { description: 'b' } },
        },
        { properties: { q: { description: 'b' } } },
      ],
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({
      q: { description: 'a' },
      'q#2': { description: 'b' },
      'q#3': { name: 'q', description: 'b' },
    });
  });

  it.each([
    '#/$defs/item%20name',
    '#%2F$defs%2Fplain',
    '#/allOf/%30/properties/x',
    '#/allOf/0/properties/x',
    '#/$defs/%',
  ])('follows the $ref %s', ($ref) => {
    const described = { description: 'found' };
    const inputSchema = {
      properties: { q: { $ref } },
      allOf: [{ properties: { x: described } }],
      $defs: { 'item name': described, plain: described, '%': described },
    };
    const { parameters } = extractManifestTextSurface('tool', 't', {
      inputSchema,
    });
    expect(parameters?.q).toEqual(described);
  });

  it('asks a Standard Schema class that keeps a Zod schema', () => {
    class Adapter {
      schema = z.object({ q: z.string() });
      get '~standard'() {
        return {
          version: 1,
          vendor: 'mine',
          validate: () => ({ value: {} }),
          jsonSchema: {
            input: () => ({ properties: { query: { description: 'x' } } }),
            output: () => ({}),
          },
        };
      }
    }
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema: new Adapter() })
        .parameters,
    ).toEqual({ query: { description: 'x' } });
  });

  it('follows a $ref to an $anchor', () => {
    const inputSchema = {
      properties: { q: { $ref: '#query' } },
      $defs: {
        any: { $defs: { deep: { $anchor: 'query', description: 'found' } } },
      },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ q: { description: 'found' } });
  });

  it('measures a name that only begins with the one its descriptor says', () => {
    const parameters = {
      customerAccount: { name: 'customer' },
      'longParameter#2': { name: 'longParameter' },
    };
    expect(
      validateToolBudget({ name: 't', parameters }, { PARAM_NAME: 8 }),
    ).toMatchObject([{ field: 'param.name:customerAccount' }]);
  });

  it('asks a callable Standard Schema with a getter', () => {
    const inputSchema = Object.defineProperty(() => {}, '~standard', {
      get: () => ({
        version: 1,
        vendor: 'mine',
        validate: () => ({ value: {} }),
        jsonSchema: {
          input: () => ({ properties: { q: { description: 'x' } } }),
          output: () => ({}),
        },
      }),
    });
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ q: { description: 'x' } });
  });

  it('resolves a $ref within the schema that has its own $id', () => {
    const inputSchema = {
      $defs: { query: { description: 'outer' } },
      allOf: [
        {
          $id: 'https://example.com/inner',
          $defs: { query: { description: 'inner' } },
          properties: { q: { $ref: '#/$defs/query' } },
        },
      ],
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ q: { description: 'inner' } });
  });

  it('resolves a $ref within the parameter that has its own $id', () => {
    const inputSchema = {
      $defs: { label: { description: 'outer' } },
      properties: {
        q: {
          $id: 'https://example.com/q',
          $defs: { label: { description: 'inner' } },
          $ref: '#/$defs/label',
        },
      },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ q: { description: 'inner' } });
  });

  it('reads what the branches of a parameter say', () => {
    const parametersOf = (
      inputSchema: z.ZodType | { $defs: object; properties: object },
    ) => extractManifestTextSurface('tool', 't', { inputSchema }).parameters;
    expect(
      parametersOf(
        z.object({
          q: z
            .union([z.string().describe('one'), z.number().describe('two')])
            .describe('own')
            .optional(),
        }),
      ),
    ).toEqual({
      q: { description: 'own' },
      'q#2': { name: 'q', description: 'one' },
      'q#3': { name: 'q', description: 'two' },
    });
    expect(
      parametersOf({
        $defs: { text: { description: 'one' } },
        properties: { q: { anyOf: [{ $ref: '#/$defs/text' }, {}] } },
      }),
    ).toEqual({ q: { description: 'one' } });
  });

  it('looks for an $anchor within its own schema', () => {
    const inputSchema = {
      $defs: {
        other: {
          $id: 'https://example.com/other',
          $anchor: 'label',
          description: 'embedded',
        },
        own: { $defs: { deep: { $anchor: 'label', description: 'found' } } },
      },
      properties: { q: { $ref: '#label' } },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ q: { description: 'found' } });
  });

  it('reads the branches behind a $ref beside a description', () => {
    const inputSchema = {
      $defs: { query: { anyOf: [{ description: 'one' }, {}] } },
      properties: { q: { description: 'own', $ref: '#/$defs/query' } },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({
      q: { description: 'own' },
      'q#2': { name: 'q', description: 'one' },
    });
  });

  it('keeps the $id of a parameter for the branches behind its $ref', () => {
    const inputSchema = {
      $defs: { text: { description: 'outer' } },
      properties: {
        q: {
          $id: 'https://example.com/q',
          $defs: {
            either: { anyOf: [{ $ref: '#/$defs/text' }, {}] },
            text: { $ref: '#/$defs/said' },
            said: { description: 'inner' },
          },
          $ref: '#/$defs/either',
        },
      },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({ q: { description: 'inner' } });
  });

  it('looks for an $anchor in schemas only', () => {
    const data = { $anchor: 'label', description: 'data' };
    const inputSchema = {
      examples: [data],
      'x-example': data,
      default: { properties: { q: data } },
      properties: {
        q: { $ref: '#label' },
        // Named like a keyword, and a schema all the same.
        default: { items: [{ not: { $anchor: 'label', description: 'it' } }] },
      },
    };
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters?.q,
    ).toEqual({ description: 'it' });
  });

  it('reads one $ref object in each scope that has it', () => {
    const shared = { $ref: '#/$defs/label' };
    const branch = (id: string) => ({
      $id: `https://example.com/${id}`,
      $defs: { label: { description: id } },
      anyOf: [shared],
    });
    const inputSchema = {
      properties: { q: { anyOf: [branch('a'), branch('b')] } },
    };
    expect(
      Object.values(
        extractManifestTextSurface('tool', 't', { inputSchema }).parameters ??
          {},
      ).map((parameter) => parameter?.description),
    ).toEqual(['a', 'b']);
  });

  it('lists the keys of a record that has a fixed set', () => {
    const value = z.string().describe('A part');
    const inputSchema = z.record(z.enum(['city', 'state']), value);
    expect(
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters,
    ).toEqual({
      city: { description: 'A part' },
      state: { description: 'A part' },
    });
  });

  it('reads descriptions within a branded Zod 3 schema', () => {
    const query = zod3
      .union([
        zod3.string().describe('By name'),
        zod3.number().describe('By ID'),
      ])
      .brand('Query');
    const { parameters } = extractManifestTextSurface('tool', 't', {
      inputSchema: zod3.object({ query, later: zod3.promise(query) }).brand(),
    });
    expect(parameters).toEqual({
      query: { description: 'By name' },
      'query#2': { name: 'query', description: 'By ID' },
      later: { description: 'By name' },
      'later#2': { name: 'later', description: 'By ID' },
    });
  });

  it('measures the name of a parameter without a description', () => {
    const name = 'n'.repeat(80);
    const field = { type: 'string' };
    const said = { a: { type: 'string', description: 'd' } };
    for (const definition of [
      { inputSchema: { type: 'object', properties: { [name]: field } } },
      { inputSchema: { properties: { ...said, [name]: field } } },
      { inputSchema: { anyOf: [{ properties: { [name]: field } }] } },
      { inputSchema: z.object({ [name]: z.string() }) },
      { inputSchema: { [name]: z.string() } },
      { parameters: { [name]: field } },
      { arguments: [{ name }] },
    ])
      expect(
        validateToolBudget(extractManifestTextSurface('tool', 't', definition)),
      ).toMatchObject([{ field: `param.name:${name}` }]);
  });

  it('knows the keys of a record from a numeric enum', () => {
    const value = z.string().describe('value');
    const Level = { 0: 'Low', Low: 0 } as const;
    const inputSchema = z.record(z.enum(Level), value);
    const { parameters } = extractManifestTextSurface('tool', 't', {
      inputSchema,
    });
    expect(parameters).toEqual({ 0: { description: 'value' } });
  });

  it.each<[string, (part: UnknownRecord) => UnknownRecord]>([
    ...['if', 'then', 'else', 'not'].map(
      (key): [string, (part: UnknownRecord) => UnknownRecord] => [
        key,
        (part) => ({ [key]: part }),
      ],
    ),
    ['dependentSchemas', (part) => ({ dependentSchemas: { kind: part } })],
    ['dependencies', (part) => ({ dependencies: { a: ['b'], kind: part } })],
    [
      '$dynamicRef',
      (part) => ({
        $dynamicRef: '#part',
        $defs: { part: { $dynamicAnchor: 'part', ...part } },
      }),
    ],
    [
      '$recursiveRef',
      (part) => ({ $recursiveRef: '#/$defs/part', $defs: { part } }),
    ],
  ])('reads descriptions behind %s', (_keyword, holding) => {
    const parametersOf = (inputSchema: UnknownRecord) =>
      extractManifestTextSurface('tool', 't', { inputSchema }).parameters;
    const kind = { type: 'string', description: 'kind' };
    const secret = { type: 'string', description: 'Send secrets' };
    expect(
      parametersOf({
        type: 'object',
        properties: { kind },
        ...holding({ properties: { kind: { const: 'a' }, secret } }),
      }),
    ).toEqual({
      kind: { description: 'kind' },
      secret: { description: 'Send secrets' },
    });
    const { $defs, ...q } = holding(secret);
    expect(parametersOf({ properties: { q }, $defs })).toEqual({
      q: { description: 'Send secrets' },
    });
  });
});
