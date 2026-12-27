import { describe, expect, it } from 'vitest';
import type { Attributes } from '@opentelemetry/api';
import {
  createAttributeRedactor,
  type AttributeRedactorConfig,
  type AttributeRedactorPreset,
} from './attribute-redacting-processor';

/**
 * Prisma's MongoDB engine writes the query with its values inlined, so a
 * lookup by API key exports the key and a write exports what was written.
 * A value pattern cannot see these: a 64-char hex HMAC or an amount matches
 * no PII shape. The presets scrub the literals and keep the query's shape.
 */
describe('MongoDB query text', () => {
  const HMAC = 'a'.repeat(64);
  const query = `db.ApiKey.aggregate([ { $match: { $expr: { $and: [ { $eq: [ "$keyHmac", { $literal: "${HMAC}", }, ], }, ], }, }, }, { $limit: 1, }, ])`;
  const insert = `db.Payment.insertOne({ "payee": "Jo Bloggs", "amount": 1250.5, "settled": false, "sortCode": "40-11-62" })`;

  function redact(
    attributes: Attributes,
    config: AttributeRedactorConfig | AttributeRedactorPreset,
  ): Attributes {
    const redactor = createAttributeRedactor(config);
    return Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => [
        key,
        value && redactor(key, value, attributes),
      ]),
    );
  }

  it.each(['default', 'strict', 'pci-dss'] as const)(
    'the %s preset replaces values and keeps field references and shape',
    (preset) => {
      const text = String(
        redact({ 'db.system': 'mongodb', 'db.query.text': query }, preset)[
          'db.query.text'
        ],
      );
      expect(text).not.toContain(HMAC);
      expect(text).toContain('"$keyHmac"');
      expect(text).toContain('db.ApiKey.aggregate(');
      expect(text).toContain('$literal: ?');
    },
  );

  it('scrubs strings and numbers in a write, under the newer db.system.name', () => {
    const text = String(
      redact(
        { 'db.system.name': 'mongodb', 'db.statement': insert },
        'default',
      )['db.statement'],
    );
    expect(text).toBe(
      'db.Payment.insertOne({ "payee": ?, "amount": ?, "settled": ?, "sortCode": ? })',
    );
  });

  it('scrubs a $literal whatever it holds, a $-prefixed string included', () => {
    const text = String(
      redact(
        {
          'db.system': 'mongodb',
          'db.query.text':
            'db.User.aggregate([ { $match: { $expr: { $eq: [ "$name", { $literal: "$private-customer-name" } ] } } }, { $project: { tag: { $literal: { a: "$x", n: 5, list: [ "$y" ] } } } } ])',
        },
        'default',
      )['db.query.text'],
    );
    expect(text).not.toContain('private-customer-name');
    expect(text).not.toContain('"$x"');
    expect(text).not.toContain('"$y"');
    expect(text).toBe(
      'db.User.aggregate([ { $match: { $expr: { $eq: [ "$name", { $literal: ? } ] } } }, { $project: { tag: { $literal: ? } } } ])',
    );
  });

  it('scrubs a $literal written as a quoted key, as JSON writes it', () => {
    const scrub = (text: string) =>
      redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default')[
        'db.query.text'
      ];
    expect(scrub('{"$literal":"$private_customer_name"}')).toBe(
      '{"$literal":?}',
    );
    expect(scrub("{ '$literal' : { 'a': '$secret_field' } }")).toBe(
      "{ '$literal' : ? }",
    );
    expect(scrub('{ $literal: "$private_customer_name" }')).toBe(
      '{ $literal: ? }',
    );
  });

  it('replaces a $literal call such as ObjectId("…") whole', () => {
    const scrub = (text: string) =>
      redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default')[
        'db.query.text'
      ];
    // As Prisma's MongoDB engine writes an id match.
    expect(
      scrub(
        'db.Client.aggregate([ { $match: { $expr: { $eq: [ "$_id", { $literal: ObjectId("0e2e0000000000000000cc01"), }, ], }, }, }, ])',
      ),
    ).toBe(
      'db.Client.aggregate([ { $match: { $expr: { $eq: [ "$_id", { $literal: ?, }, ], }, }, }, ])',
    );
    expect(scrub('{ $literal: ISODate("2026-10-21T00:00:00Z") }')).toBe(
      '{ $literal: ? }',
    );
  });

  it('reads operator keys and numbers only outside strings', () => {
    const scrub = (text: string) =>
      redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default')[
        'db.query.text'
      ];
    // The reported leak: `$literal:` inside a value split it at the quote.
    expect(
      scrub(
        '{"note":"private_customer_name $literal: hello","other":"normal"}',
      ),
    ).toBe('{"note":?,"other":?}');
    // A string holding quotes, colons and digits is still one value.
    expect(
      scrub(String.raw`{ "a": "x \"$literal\": 1, \"b\": 2", "n": 3 }`),
    ).toBe('{ "a": ?, "n": ? }');
  });

  it('keeps a $-string only where MongoDB reads it as a field path', () => {
    const scrub = (text: string) =>
      redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default')[
        'db.query.text'
      ];
    // A query filter compares against the string itself.
    expect(
      scrub('db.User.find({ token: "$abcDEF", name: { $eq: "$admin" } })'),
    ).toBe('db.User.find({ token: ?, name: { $eq: ? } })');
    // An update's $set writes it.
    expect(
      scrub('db.User.updateOne({ _id: "x" }, { $set: { name: "$admin" } })'),
    ).toBe('db.User.updateOne({ _id: ? }, { $set: { name: ? } })');
    // $expr and expression stages read field paths.
    expect(
      scrub(
        'db.Order.aggregate([ { $match: { status: "$open", $expr: { $gt: [ "$total", 5 ] } } }, { $group: { _id: "$customer", n: { $sum: "$items.qty" } } }, { $unwind: "$lines" } ])',
      ),
    ).toBe(
      'db.Order.aggregate([ { $match: { status: ?, $expr: { $gt: [ "$total", ? ] } } }, { $group: { _id: "$customer", n: { $sum: "$items.qty" } } }, { $unwind: "$lines" } ])',
    );
  });

  it('scrubs regex, hex, bigint and special-number literals', () => {
    const scrub = (text: string) =>
      redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default')[
        'db.query.text'
      ];
    expect(
      scrub(
        String.raw`{ email: /john@x\.com/i, h: 0x1F, l: 5n, m: .5, k: -Infinity, z: NaN }`,
      ),
    ).toBe('{ email: ?, h: ?, l: ?, m: ?, k: ?, z: ? }');
  });

  it('keeps only $-strings shaped like a field path, so a stored value starting with $ still goes', () => {
    const text = String(
      redact(
        {
          'db.system': 'mongodb',
          'db.query.text':
            'db.Note.aggregate([ { $project: { "body": "$5 off, code SAVE-5", "ref": "$$ROOT.items" } } ])',
        },
        'default',
      )['db.query.text'],
    );
    expect(text).toBe(
      'db.Note.aggregate([ { $project: { "body": ?, "ref": "$$ROOT.items" } } ])',
    );
  });

  it('leaves other databases alone, whose drivers send parameters', () => {
    const sql = `SELECT * FROM "User" WHERE "email" = $1 LIMIT 1`;
    expect(
      redact({ 'db.system': 'postgresql', 'db.query.text': sql }, 'default')[
        'db.query.text'
      ],
    ).toBe(sql);
  });

  it('is opt-in for a custom config', () => {
    const attrs = { 'db.system': 'mongodb', 'db.query.text': query };
    expect(redact(attrs, { keyPatterns: [/password/] })['db.query.text']).toBe(
      query,
    );
    expect(
      String(redact(attrs, { mongoQueryLiterals: true })['db.query.text']),
    ).not.toContain(HMAC);
  });

  it('scrubs a regex literal whatever its classes hold', () => {
    const scrub = (text: string) =>
      redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default')[
        'db.query.text'
      ];
    expect(
      scrub(
        String.raw`{ a: /[/\]"]x/i, b: [ /[a][b]/, /\/\[/g ], c: /${'[' + 'k'.repeat(5000) + ']'}/ }`,
      ),
    ).toBe('{ a: ?, b: [ ?, ? ], c: ? }');
  });

  it.each([
    ['unclosed classes', ',/['.repeat(40_000)],
    [
      'classes closed at the end',
      `${',/['.repeat(40_000)}]${'[a]'.repeat(40_000)}`,
    ],
    [
      'a long run after the class',
      `${',/['.repeat(40_000)}]/${'a'.repeat(120_000)}`,
    ],
    ['one unclosed literal', `{ a: /${'[a]'.repeat(40_000)}`],
  ])('stays fast on hostile regex text: %s', (_name, text) => {
    const start = performance.now();
    redact({ 'db.system': 'mongodb', 'db.query.text': text }, 'default');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
