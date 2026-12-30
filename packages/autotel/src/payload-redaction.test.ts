import type { AnyValue } from '@opentelemetry/api';
import { describe, expect, it } from 'vitest';
import {
  createAttributeRedactor,
  createSensitiveKeyTest,
} from './attribute-redacting-processor';
import { createRedactionWalker } from './redaction-walker';

/** The CPU time `run` takes, which leaves out waiting on a busy machine. */
function cpuMs(run: () => void): number {
  const start = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}
const BUSY_MACHINE = 60_000;

describe('secrets in tool call payloads', () => {
  const redact = createAttributeRedactor('default');
  const payload = (value: AnyValue, key = 'gen_ai.tool.call.arguments') =>
    JSON.parse(String(redact(key, JSON.stringify(value))));

  const noSecretsLeft = (value: AnyValue) =>
    expect(String(value).includes('hunter2')).toBe(false);

  it('replaces values under secret names at any depth, as valid JSON', () => {
    expect(
      payload({
        id: 'ada@example.com',
        password: 'hun"ter2',
        user: { apiKey: 12_345, credentials: { a: 'b' } },
        list: [{ client_secret: ['x'] }],
      }),
    ).toEqual({
      id: 'a***@***.com',
      password: '[REDACTED]',
      user: { apiKey: '[REDACTED]', credentials: '[REDACTED]' },
      list: [{ client_secret: '[REDACTED]' }],
    });
  });

  it('reads JSON and prose held in a result', () => {
    const result = payload(
      {
        content: [
          { type: 'text', text: '{"password":"hunter2","ok":true}' },
          { type: 'text', text: 'login failed: password=hunter2' },
        ],
      },
      'gen_ai.tool.call.result',
    );
    expect(JSON.parse(result.content[0].text)).toEqual({
      password: '[REDACTED]',
      ok: true,
    });
    expect(result.content[1].text).toBe('login failed: password=[REDACTED]');
  });

  it('reaches tool calls and results inside chat messages', () => {
    const part = (args: AnyValue) => [
      { role: 'assistant', parts: [{ type: 'tool_call', arguments: args }] },
    ];
    for (const key of ['gen_ai.input.messages', 'gen_ai.output.messages']) {
      // Providers send arguments as an object or as JSON text.
      expect(payload(part({ id: 'BA117', password: 'hunter2' }), key)).toEqual(
        part({ id: 'BA117', password: '[REDACTED]' }),
      );
      expect(payload(part('{"password":"hunter2"}'), key)).toEqual(
        part('{"password":"[REDACTED]"}'),
      );
    }
  });

  it('reaches messages a log record holds as nested values', () => {
    expect(
      createRedactionWalker(
        redact,
        createSensitiveKeyTest('default'),
        {},
      )('gen_ai.input.messages', [
        { role: 'user', parts: [{ arguments: '{"password":"hunter2"}' }] },
      ]),
    ).toEqual([
      { role: 'user', parts: [{ arguments: '{"password":"[REDACTED]"}' }] },
    ]);
  });

  it('leaves ordinary chat text alone', () => {
    const chat = [
      {
        role: 'user',
        parts: [
          { type: 'text', content: 'How do I reset my password? It: no.' },
        ],
      },
    ];
    expect(payload(chat, 'gen_ai.input.messages')).toEqual(chat);
  });

  it('redacts a truncated payload', () => {
    expect(
      redact('gen_ai.tool.call.arguments', '{"id":1,"password":"hunter2","no'),
    ).not.toContain('hunter2');
    expect(
      redact('gen_ai.tool.call.arguments', '{"id":1,"password":"hunt'),
    ).not.toContain('hunt');
  });

  it('redacts an escaped credential key when the payload is truncated', () => {
    expect(
      redact(
        'gen_ai.tool.call.arguments',
        String.raw`{"pass\u0077ord":"hunter2","next":`,
      ),
    ).not.toContain('hunter2');
  });

  it('keeps payload JSON valid when a query value uses a custom replacement', () => {
    const redactWithQuotes = createAttributeRedactor({
      builtins: false,
      keyPatterns: [/^token$/],
      replacement: '"hidden"',
    });
    const result = redactWithQuotes(
      'gen_ai.tool.call.arguments',
      '{"url":"https://example.com/?token=hunter2"}',
    );
    expect(JSON.parse(String(result))).toEqual({
      url: 'https://example.com/?token="hidden"',
    });
  });

  it('leaves no part of a secret wherever a payload is cut', () => {
    const whole = JSON.stringify({
      id: 1,
      'my password': 'S3CRET',
      nested: '{"p":1,"pass\\u0077ord":"S3CRET"}',
      credentials: { a: ['S3CRET'] },
    }).replace('my password', String.raw`my pass\u0077ord`);
    for (let end = 1; end <= whole.length; end++) {
      expect(
        redact('gen_ai.tool.call.arguments', whole.slice(0, end)),
      ).not.toContain('S3');
    }
  });

  it('keeps JSON valid when a rule matches a number or a nested value', () => {
    const quoting = createAttributeRedactor({
      builtins: ['phone'],
      keyPatterns: [/^token$/],
      patterns: [/C-\d+/g],
      replacement: '"x"',
    });
    const nested = JSON.stringify({ url: 'https://a.example/?token=t1' });
    const result = JSON.parse(
      String(
        quoting(
          'gen_ai.tool.call.arguments',
          JSON.stringify({ phone: 5_551_234_567, id: 'C-12', nested }),
        ),
      ),
    );
    expect(result).toMatchObject({ phone: '********67', id: '"x"' });
    expect(JSON.parse(result.nested)).toEqual({
      url: 'https://a.example/?token="x"',
    });
  });

  it('still applies an app pattern that reads JSON syntax', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      patterns: [/(?<="customer":")\d+/g],
      replacement: 'X',
    });
    expect(
      custom('gen_ai.tool.call.arguments', '{"customer":"123","n":"123"}'),
    ).toBe('{"customer":"X","n":"123"}');
  });

  it('keeps JSON valid after an app pattern that reads JSON syntax', () => {
    const custom = (pattern: RegExp) =>
      createAttributeRedactor({
        builtins: false,
        patterns: [pattern],
        replacement: '"x"',
      });
    const key = 'gen_ai.tool.call.arguments';
    const inString = custom(/(?<="customer":")\d+/g);
    expect(JSON.parse(String(inString(key, '{"customer":"123"}')))).toEqual({
      customer: '"x"',
    });
    const number = custom(/(?<="customer":)\d+/g);
    expect(number(key, '{"customer":123}')).toBe('{"customer":"x"}');
  });

  it('keeps JSON valid when an app pattern takes a member or a comma', () => {
    const custom = (pattern: RegExp) =>
      createAttributeRedactor({ builtins: false, patterns: [pattern] });
    const key = 'gen_ai.tool.call.arguments';
    const text = '{"customer":"123","n":1}';
    expect(custom(/"customer":"\d+"/g)(key, text)).toBe(
      '{"[REDACTED]":"[REDACTED]","n":1}',
    );
    expect(custom(/"customer":"\d+",/g)(key, text)).toBe('"[REDACTED]"');
  });

  it('reads JSON syntax with an app rule that has a built-in name', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      valuePatterns: [{ name: 'email', pattern: /(?<="contact":")[^"]+/g }],
    });
    expect(
      custom('gen_ai.tool.call.arguments', '{"contact":"ada","n":"ada"}'),
    ).toBe('{"contact":"[REDACTED]","n":"ada"}');
  });

  it('runs an app pattern that reads JSON syntax before other rules', () => {
    const custom = createAttributeRedactor({
      builtins: true,
      keyPatterns: [/^password$/],
      valuePatterns: [
        {
          name: 'pin',
          pattern: /(?<="who":"ada@example\.com","pin":")\d+/g,
          mask: () => '"*"',
        },
      ],
    });
    const key = 'gen_ai.tool.call.arguments';
    const text = '{"who":"ada@example.com","pin":"1234","n":"1234"}';
    expect(JSON.parse(String(custom(key, text)))).toEqual({
      who: 'a***@***.com',
      pin: '"*"',
      n: '1234',
    });
    const cut = custom(
      key,
      `${text.slice(0, -1)},${String.raw`"pass\u0077ord":"hunter2","x`}`,
    );
    expect(cut).not.toContain('"pin":"1234');
    expect(cut).not.toContain('hunter2');
  });

  it('tells a match in the syntax from the same text in a value', () => {
    const redactPin = (text: string) =>
      createAttributeRedactor({
        builtins: false,
        patterns: [/(?<="pin":"|prefix\n)123/g],
      })('gen_ai.tool.call.arguments', text);
    expect(
      redactPin(String.raw`{"pin":"123","note":"prefix\n123"}`),
    ).not.toContain('123');
    expect(redactPin(String.raw`{"pin":"123 prefix\n123"}`)).not.toContain(
      '123',
    );
    // At every level of JSON held as a string.
    expect(
      redactPin(JSON.stringify({ a: JSON.stringify({ pin: '123' }) })),
    ).not.toContain('123');
  });

  it('writes a replacement once when a value shows the whole match', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      patterns: [/ada/g],
      replacement: '<ada>',
    });
    expect(
      custom(
        'gen_ai.tool.call.arguments',
        String.raw`{"é\n\"ada":"\u0041 \\ada\tada","n":[1,"ada"]}`,
      ),
    ).toBe(String.raw`{"é\n\"<ada>":"A \\<ada>\t<ada>","n":[1,"<ada>"]}`);
  });

  it('finds app matches and secrets in the same original text', () => {
    const custom = (
      pattern: RegExp,
      rule: { mask?: (match: string) => string; replacement?: string } = {},
    ) =>
      createAttributeRedactor({
        builtins: false,
        keyPatterns: [/^password$/],
        valuePatterns: [{ name: 'app', pattern, ...rule }],
      });
    const key = 'gen_ai.tool.call.arguments';
    const text = '{"customer":"42","password":123456,"n":1}';
    // The context is a secret.
    expect(custom(/(?<="customer":")\d+(?=","password":\d)/g)(key, text)).toBe(
      '{"customer":"[REDACTED]","password":"[REDACTED]","n":1}',
    );
    // The match holds a secret, and its mask would show it.
    const overlap = custom(/"customer":"\d+","password":\d+/g, {
      mask: (match) => match,
    })(key, text);
    expect(JSON.parse(String(overlap))).toEqual({
      '[REDACTED]': '[REDACTED]',
      n: 1,
    });
    // The match is inside a secret.
    expect(
      custom(/(?<="password":)123/g, { mask: (match) => match })(key, text),
    ).toBe('{"customer":"42","password":"[REDACTED]","n":1}');
    // `$1` reads the match in place.
    expect(
      custom(/(?<="customer":")(\d)(\d)/g, { replacement: '$1*' })(key, text),
    ).toBe('{"customer":"4*","password":"[REDACTED]","n":1}');
  });

  it('matches a dotted key or path at any level of a payload', () => {
    const key = 'gen_ai.input.messages';
    const secret = { customer: { pin: 1234, name: 'A' }, pin: 5 };
    const clean = { customer: { pin: '[REDACTED]', name: 'A' }, pin: 5 };
    for (const config of [
      { keyPatterns: [/^customer\.pin$/] },
      { paths: ['customer.pin'] },
    ]) {
      const custom = createAttributeRedactor({ builtins: false, ...config });
      const sensitive = createSensitiveKeyTest({ builtins: false, ...config });
      for (const wrap of [
        (value: AnyValue) => value,
        (value: AnyValue) => [{ x: 1 }, { parts: [{ arguments: value }] }],
        (value: AnyValue) => ({ text: JSON.stringify(value) }),
      ]) {
        const json = JSON.stringify(wrap(secret));
        expect(JSON.parse(String(custom(key, json)))).toEqual(wrap(clean));
        // A log record holds the same payload as nested values.
        expect(
          createRedactionWalker(custom, sensitive, {})(key, JSON.parse(json)),
        ).toEqual(wrap(clean));
      }
      // A sibling after a nested object is read from the right level.
      expect(
        custom(key, '{"customer":{"a":{"b":1},"pin":2},"b":{"pin":3}}'),
      ).toBe('{"customer":{"a":{"b":1},"pin":"[REDACTED]"},"b":{"pin":3}}');
    }
  });

  it('redacts a private key split across strings of a payload', () => {
    const key = 'gen_ai.tool.call.result';
    const begin = '-----BEGIN PRIVATE KEY-----';
    const lines = [begin, 'MIIEvQ', 'c2VjcmV0', '-----END PRIVATE KEY-----'];
    const hidden = [`${begin}***`, '[REDACTED]', '[REDACTED]', '[REDACTED]'];
    for (const wrap of [
      (all: string[]) => ({ pem: all, id: 'ab', n: 1 }),
      (all: string[]) => all.map((line) => ({ type: 1, line })),
      (all: string[]) => ({ text: JSON.stringify(all), id: 'ab' }),
      (all: string[]) => ({ id: 'ab', ...Object.fromEntries(all.entries()) }),
      ([a, ...rest]: string[]) => ({ head: [a], body: { rest }, id: 'ab' }),
    ]) {
      expect(
        JSON.parse(String(redact(key, JSON.stringify(wrap(lines))))),
      ).toEqual(wrap(hidden));
      expect(
        redact(key, JSON.stringify(wrap(lines)).slice(0, -30)),
      ).not.toMatch(/MIIEvQ|c2VjcmV0/);
    }
    // The first line is inside a value a key rule hides.
    expect(
      redact(
        key,
        JSON.stringify({
          credentials: [lines[0]],
          b: lines[1],
          c: lines[3],
          id: 'c',
        }),
      ),
    ).toBe(
      JSON.stringify({
        credentials: '[REDACTED]',
        b: '[REDACTED]',
        c: '[REDACTED]',
        id: 'c',
      }),
    );
    // Help text and a certificate are not one key.
    const cert = '-----BEGIN CERTIFICATE-----\nMIIC\n-----END CERTIFICATE-----';
    expect(redact(key, JSON.stringify({ help: begin, id: 'c', cert }))).toBe(
      JSON.stringify({ help: `${begin}***`, id: 'c', cert }),
    );
    // One that never ends hides what looks like its lines in other fields.
    expect(
      redact(
        key,
        JSON.stringify({
          a: begin,
          b: 'MIIEvQIBADAN',
          b2: 'AQAB',
          d: 'order shipped',
          e: 'AQAB',
          id: 'c',
        }),
      ),
    ).toBe(
      JSON.stringify({
        a: `${begin}***`,
        b: '[REDACTED]',
        b2: '[REDACTED]',
        d: 'order shipped',
        e: 'AQAB',
        id: 'c',
      }),
    );
    // Its text may start beside the first line, or with headers.
    for (const [first, ...rest] of [
      [`${begin}\nMIIEvQIBADAN`, 'c2VjcmV0c2Vj', 'AQAB'],
      [begin, 'Proc-Type: 4,ENCRYPTED', 'DEK-Info: AES', '', 'c2VjcmV0c2Vj'],
      [begin, 'MI', 'IEv', 'c2VjcmV0c2Vj', 'c2VjA'],
      [`${begin}\nProc-Type: 4,ENCRYPTED\n\nc2Vj`, 'c2VjcmV0c2Vj'],
    ]) {
      const out = String(
        redact(
          key,
          JSON.stringify({
            a: first,
            ...Object.fromEntries(rest.map((line, n) => [`b${n}`, line])),
            z: 'all ok',
          }),
        ),
      );
      expect(out).not.toMatch(/c2Vj|AQAB/);
      expect(out).toContain('"z":"all ok"');
    }
    // Help text in an array hides only what looks like a line of a key.
    const help = [`starts ${begin}`, 'See the setup guide.', ' MIIEvQ '];
    const shown = [`starts ${begin}***`, 'See the setup guide.', '[REDACTED]'];
    expect(redact(key, JSON.stringify(help))).toBe(JSON.stringify(shown));
    expect(redact('steps', help)).toEqual(shown);
    // One that never ends hides such lines in the rest of its own array.
    expect(
      redact(
        key,
        JSON.stringify({
          a: [[begin, 'MIIEvQ', ['x']], 'b'],
          status: 'processing',
          help: begin,
          tag: 'release42',
          id: 'c',
        }),
      ),
    ).toBe(
      JSON.stringify({
        a: [[`${begin}***`, '[REDACTED]', ['[REDACTED]']], 'b'],
        status: 'processing',
        help: `${begin}***`,
        tag: 'release42',
        id: 'c',
      }),
    );
    // A key whole in one string hides nothing after it.
    expect(
      redact(key, JSON.stringify({ pem: lines.join('\n'), id: 'ab' })),
    ).toBe(JSON.stringify({ pem: `${begin}***`, id: 'ab' }));
  });

  it('applies an app pattern that matches a bracket of the payload', () => {
    const key = 'gen_ai.tool.call.arguments';
    const custom = (pattern: RegExp) =>
      createAttributeRedactor({ builtins: false, patterns: [pattern] });
    for (const pattern of [/\[/g, /\]/g, /[{}]/g])
      expect(custom(pattern)(key, '{"a":[1,2]}')).toBe('"[REDACTED]"');
    expect(custom(/\[1,2\]/g)(key, '{"a":[1,2]}')).toBe('{"a":"[REDACTED]"}');
  });

  it('does not take the name of a payload attribute for a field in it', () => {
    const key = 'gen_ai.tool.call.result';
    const custom = createAttributeRedactor({
      builtins: false,
      paths: ['result', 'call.result', 'gen_ai.input.messages'],
    });
    expect(custom(key, '{"status":"ok","result":"x"}')).toBe(
      '{"status":"ok","result":"[REDACTED]"}',
    );
    expect(custom(`${key}.status`, 'ok')).toBe('ok');
    // The attribute itself, named in full.
    expect(custom('gen_ai.input.messages', '[]')).toBe('[REDACTED]');
  });

  it('matches a rule that names more levels than are read by default', () => {
    const path = `${'a.'.repeat(39)}pin`;
    const json = (pin: AnyValue) =>
      `{"w":${'{"a":'.repeat(39)}{"pin":${JSON.stringify(pin)}}${'}'.repeat(39)}}`;
    for (const config of [
      { paths: [path] },
      {
        keyPatterns: [new RegExp(`^${path.replaceAll('.', String.raw`\.`)}$`)],
      },
      { keyPatterns: [/^(?:a\.){39}pin$/] },
    ])
      expect(
        createAttributeRedactor({ builtins: false, ...config })(
          'gen_ai.tool.call.arguments',
          json(1234),
        ),
      ).toBe(json('[REDACTED]'));
  });

  it('hides what is too deep for an open-ended key pattern to be read', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      keyPatterns: [/^(?:a\.)+pin$/],
    });
    const json = (depth: number, inner: string) =>
      '{"a":'.repeat(depth) + inner + '}'.repeat(depth);
    const key = 'gen_ai.tool.call.arguments';
    expect(custom(key, `{"w":${json(90, '{"pin":1,"n":2}')}}`)).toBe(
      `{"w":${json(90, '{"pin":"[REDACTED]","n":2}')}}`,
    );
    expect(custom(key, `{"w":${json(300, '{"pin":1234}')}}`)).not.toContain(
      '1234',
    );
  });

  it('redacts a private key held as an array of lines', () => {
    const begin = '-----BEGIN PRIVATE KEY-----';
    const lines = ['ab', begin, 'MIIEvQ', '-----END PRIVATE KEY-----', 'ab'];
    const hidden = ['ab', `${begin}***`, '[REDACTED]', '[REDACTED]', 'ab'];
    const walk = createRedactionWalker(
      redact,
      createSensitiveKeyTest('default'),
      {},
    );
    for (const key of ['gen_ai.tool.call.result', 'pem']) {
      expect(redact(key, lines)).toEqual(hidden);
      expect(walk(key, { x: lines })).toEqual({ x: hidden });
    }
    expect(redact('pem', ['ab', 'MIIEvQ'])).toEqual(['ab', 'MIIEvQ']);
    const long = [begin, ...Array.from({ length: 150_000 }, () => 'MIIEvQ')];
    expect(redact('pem', long)).not.toContain('MIIEvQ');
  });

  it('expands an app replacement as `replace` does, without the text around it', () => {
    const key = 'gen_ai.tool.call.arguments';
    const pattern = /(?<=")(i)(?<rest>d)(z)?(?=":)/g;
    const json = '{"password":"hunter2","id":"x"}';
    const custom = (replacement: string) =>
      String(
        createAttributeRedactor({
          keyPatterns: [/password/],
          builtins: false,
          valuePatterns: [{ name: 'id', pattern, replacement }],
        })(key, json),
      );
    for (const replacement of [
      '$1-$2',
      '$01$3.',
      '$12$20',
      '$4$0$',
      '$$1',
      '$&$&',
      '$<rest>$<none>',
    ])
      expect(custom(replacement)).toBe(
        json.replace('hunter2', '[REDACTED]').replace(pattern, replacement),
      );
    for (const replacement of ['a$`', "a$'"])
      expect(custom(replacement)).toBe('{"password":"[REDACTED]","a":"x"}');

    // A group captured beside the match, not in it.
    for (const replacement of ['<$1>', '<$<pw>>'])
      expect(
        createAttributeRedactor({
          keyPatterns: [/password/],
          builtins: false,
          valuePatterns: [
            {
              name: 'copy',
              pattern: /(?<="password":"(?<pw>\w+)","id":")x/g,
              replacement,
            },
          ],
        })(key, json),
      ).toBe('{"password":"[REDACTED]","id":"<>"}');
  });

  it(
    'takes time in proportion to the matches of an app rule',
    () => {
      const id = createAttributeRedactor({
        builtins: false,
        valuePatterns: [
          { name: 'id', pattern: /(?<=")(id)/g, replacement: '$1' },
        ],
      });
      const many = JSON.stringify(
        Array.from({ length: 40_000 }, () => ({ id: 1 })),
      );
      expect(cpuMs(() => id('gen_ai.tool.call.arguments', many))).toBeLessThan(
        1000,
      );
    },
    BUSY_MACHINE,
  );

  it('encodes what an app pattern writes for each place it matches', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      valuePatterns: [
        {
          name: 'mixed',
          pattern: /(?<=":"?)\d+|"old":\d|"gone"(?=:)|(?<=:)\[\]/g,
          replacement: 'a "b"',
        },
      ],
    });
    const wrote = 'a "b"';
    expect(
      JSON.parse(
        String(
          custom(
            'gen_ai.tool.call.arguments',
            '{"s":"12 x","n":34,"old":5,"gone":true,"e":[],"status":"ok"}',
          ),
        ),
      ),
    ).toEqual({
      s: `${wrote} x`,
      n: wrote,
      [wrote]: true,
      e: wrote,
      status: 'ok',
    });
  });

  it('redacts by the original names when an app pattern renames one', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      paths: ['customer.pin'],
      valuePatterns: [
        { name: 'rename', pattern: /"customer":/g, replacement: '"buyer":' },
      ],
    });
    const json = (name: string, pin: string) =>
      JSON.stringify({ [name]: JSON.stringify({ pin, n: 1 }), id: 7 });
    expect(custom('gen_ai.tool.call.arguments', json('customer', '1234'))).toBe(
      json('buyer', '[REDACTED]'),
    );
  });

  it('redacts a flattened payload key with too many levels to check', () => {
    const key = `gen_ai.tool.call.arguments.password${'.child'.repeat(33)}`;
    expect(redact(key, 'opaque')).toBe('[REDACTED]');
    const noKeyRules = createAttributeRedactor({ builtins: false });
    expect(noKeyRules(key, 'opaque')).toBe('opaque');
    // Nested JSON checks each level as it goes, so depth alone hides nothing.
    const deep = `${'{"level":'.repeat(40)}{"a.b":1}${'}'.repeat(40)}`;
    expect(redact('gen_ai.tool.call.arguments', deep)).toBe(deep);
  });

  it('reads each array element at the path of the array', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      paths: ['items.pin'],
    });
    const inner = (pin: AnyValue) => JSON.stringify({ pin });
    expect(
      custom(
        'gen_ai.tool.call.arguments',
        JSON.stringify({ items: [{ other: { meta: 1 } }, inner(1234)] }),
      ),
    ).toBe(
      JSON.stringify({ items: [{ other: { meta: 1 } }, inner('[REDACTED]')] }),
    );
  });

  it('redacts below a path given in full in a flattened payload', () => {
    const key = 'gen_ai.tool.call.arguments';
    const custom = createAttributeRedactor({
      builtins: false,
      paths: [`${key}.customer`],
    });
    expect(custom(`${key}.customer.pin`, '1234')).toBe('[REDACTED]');
    expect(custom(`${key}.id`, '1234')).toBe('1234');
  });

  it('does not push a payload over the size cap by redacting it', () => {
    const key = 'gen_ai.input.messages';
    const size = (value: AnyValue) =>
      new TextEncoder().encode(String(value)).length;
    // Just under the cap until each `x` is written as `[REDACTED]`.
    const short = JSON.stringify([
      'é'.repeat(97_000),
      ...Array.from({ length: 250 }, () => ({ password: 'x' })),
    ]);
    expect(size(short)).toBeLessThan(200_000);
    const held = JSON.stringify([{ content: short }, { token: 7 }]);
    for (const json of [short, held]) {
      const out = String(redact(key, json));
      expect(size(out)).toBeLessThanOrEqual(Math.max(size(json), 200_000));
      expect(JSON.parse(out)).toHaveLength(JSON.parse(json).length);
      expect(out).not.toMatch(/x|"token":7/);
      expect(out).toContain('é');
    }
    // A lower cap the app set.
    const cut = '[{"password":"x","n":"ab"}]';
    expect(redact(key, cut, { [`${key}.max_size`]: 28 })).toBe(
      '[{"password":"","n":"ab"}]',
    );
    const custom = createAttributeRedactor({
      builtins: false,
      valuePatterns: [
        { name: 'all', pattern: /"x"|7/g, replacement: '[masked]' },
      ],
    });
    expect(custom(key, '"x"', { [`${key}.max_size`]: 3 })).toBe('""');
    expect(custom(key, '7', { [`${key}.max_size`]: 1 })).toBe('0');
    const uncapped = `${'a '.repeat(100_500)}password=x`;
    expect(redact(key, uncapped, { [`${key}.max_size`]: 0 })).toBe(
      uncapped.replace(/x$/, '[REDACTED]'),
    );
    // One under the cap keeps the usual mark.
    expect(redact(key, '[{"password":"x"}]')).toBe(
      '[{"password":"[REDACTED]"}]',
    );
  });

  it('keeps a payload that is one number valid JSON', () => {
    const key = 'gen_ai.tool.call.result';
    expect(redact(key, '4111111111111111')).toBe('"****1111"');
    expect(redact(key, '42')).toBe('42');
    // A log value under it is not JSON.
    expect(redact(`${key}.card`, '4111111111111111')).toBe('****1111');
  });

  it('masks a short Bearer token but not the words after `Bearer`', () => {
    expect(redact('k', 'sent Bearer aB3x9 ok')).toBe('sent Bearer *** ok');
    for (const text of ['Bearer token expired', 'Bearer 401', 'a Bearer auth'])
      expect(redact('k', text)).toBe(text);
  });

  it('keeps an all-digit span id in a payload', () => {
    const key = 'gen_ai.tool.call.result';
    const id = '4111111111111111';
    expect(redact(`${key}.span_id`, id)).toBe(id);
    expect(redact(key, `{"span_id":"${id}","card":"${id}"}`)).toBe(
      `{"span_id":"${id}","card":"****1111"}`,
    );
  });

  it('masks a JWT with no signature', () => {
    for (const end of ['', ' b', '"'])
      expect(redact('k', `a eyJhbGciOiJub25lIn0.e30.${end}`)).toBe(
        `a eyJ***.***${end}`,
      );
  });

  it('masks a whole JWT after a dotted word that looks like its header', () => {
    expect(redact('k', 'a eyJson.foo.eyJhbGci.eyJzdWIi.c2ln b')).toBe(
      'a eyJ***.*** b',
    );
  });

  it(
    'masks a JWT joined to a word, and leaves dotted code alone',
    () => {
      expect(redact('k', 'session_eyJhbGci.eyJzdWIi.c2ln b')).toBe(
        'session_eyJ***.*** b',
      );
      expect(redact('k', 'keyJson.parse.x')).toBe('keyJson.parse.x');
      for (const part of ['eyJ', 'eyJ-', 'xeyJ', 'eyJ.', 'x_eyJa.eyJ'])
        expect(cpuMs(() => redact('k', part.repeat(50_000)))).toBeLessThan(
          1000,
        );
    },
    BUSY_MACHINE,
  );

  it('redacts below a secret name in a flattened payload', () => {
    const key = 'gen_ai.tool.call.arguments';
    expect(redact(`${key}.password.value`, 'hunter2')).toBe('[REDACTED]');
    expect(redact(`${key}.user.password.a.b`, 7)).toBe('[REDACTED]');
    expect(redact(`${key}.user.name`, 'x')).toBe('x');
    expect(payload({ 'password.value': 'hunter2', n: 1 })).toEqual({
      'password.value': '[REDACTED]',
      n: 1,
    });
    // Elsewhere what follows a secret name describes it.
    expect(redact('auth.token.type', 'x')).toBe('x');
  });

  it(
    'matches a dotted key under a long path, and stays linear on long names',
    () => {
      const custom = createAttributeRedactor({
        builtins: false,
        paths: ['customer.pin'],
      });
      const key = 'gen_ai.tool.call.arguments';
      for (const [name, levels] of [
        ['x'.repeat(400), 1],
        ['level', 200],
      ] as const) {
        const json =
          `{"${name}":`.repeat(levels) +
          '{"customer":{"pin":1234}}' +
          '}'.repeat(levels);
        expect(custom(key, json)).toBe(json.replace('1234', '"[REDACTED]"'));
      }
      // A rule for the whole path, and nesting too deep to read.
      const long = 'x'.repeat(400);
      const exact = createAttributeRedactor({
        builtins: false,
        paths: [`${key}.${long}.pin`],
      });
      expect(exact(key, `{"${long}":{"pin":1234}}`)).toBe(
        `{"${long}":{"pin":"[REDACTED]"}}`,
      );
      const deep = `${'{"level":'.repeat(500)}{"customer":{"pin":1234}}${'}'.repeat(500)}`;
      expect(custom(key, deep)).not.toContain('1234');
      expect(() => JSON.parse(String(custom(key, deep)))).not.toThrow();
      expect(createAttributeRedactor({ builtins: false })(key, deep)).toBe(
        deep,
      );
      const dotted = JSON.stringify({ ['a.'.repeat(50_000)]: { b: 1 } });
      expect(cpuMs(() => redact(key, dotted))).toBeLessThan(1000);
    },
    BUSY_MACHINE,
  );

  it('hides a whole value when an app pattern takes part of a token in it', () => {
    const custom = createAttributeRedactor({
      builtins: true,
      valuePatterns: [
        { name: 'head', pattern: /(?<=":")(?:eyJ|ada)/g, replacement: '-' },
      ],
    });
    expect(
      custom(
        'gen_ai.tool.call.result',
        '{"jwt":"eyJhbGci.eyJzdWIi.c2ln","mail":"ada@example.com","n":"ada b"}',
      ),
    ).toBe('{"jwt":"[REDACTED]","mail":"[REDACTED]","n":"- b"}');
  });

  it('writes what an app pattern captures in the payload, not in the value', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      valuePatterns: [
        {
          name: 'customer',
          pattern: /(?<="customer":")(\d+)|(\d+)/g,
          replacement: '$2',
        },
      ],
    });
    expect(
      custom('gen_ai.tool.call.arguments', '{"customer":"42","n":"7"}'),
    ).toBe('{"customer":"","n":"7"}');
  });

  it('redacts a number under a secret name in a structured log value', () => {
    const walk = createRedactionWalker(
      redact,
      createSensitiveKeyTest('default'),
      {},
    );
    const value = { password: 123_456, credentials: { pin: [1, 2] }, n: 5 };
    expect(walk('gen_ai.tool.call.arguments', value)).toEqual({
      password: '[REDACTED]',
      credentials: { pin: ['[REDACTED]', '[REDACTED]'] },
      n: 5,
    });
    // Elsewhere a number is a measure, not a credential.
    expect(walk('usage', { token: 5 })).toEqual({ token: 5 });
  });

  it('redacts a secret whose field an app pattern renames', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      keyPatterns: [/^password$/],
      valuePatterns: [
        { name: 'f', pattern: /"password":/g, replacement: '"hidden":' },
      ],
    });
    expect(
      custom('gen_ai.tool.call.arguments', '{"password":"hunter2","n":1}'),
    ).toBe('{"hidden":"[REDACTED]","n":1}');
  });

  it('masks a whole Bearer token that starts like a vendor key', () => {
    expect(
      redact('note', 'Bearer sk-ant-api03-abc123def456ghi789.secretSuffix'),
    ).toBe('Bearer ***');
  });

  it('accepts a mask on a pattern without the global flag', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      valuePatterns: [{ name: 'id', pattern: /C-\d+/, mask: () => 'C-*' }],
    });
    expect(custom('gen_ai.tool.call.arguments', '{"id":"C-12"}')).toBe(
      '{"id":"C-*"}',
    );
  });

  it('decodes a payload that is one JSON string', () => {
    expect(payload('sent Bearer\nabcdef1234567890')).toBe('sent Bearer ***');
    expect(JSON.parse(payload('{"password":"hunter2"}'))).toEqual({
      password: '[REDACTED]',
    });
  });

  it('masks a whole token that holds a phone-shaped part', () => {
    expect(redact('note', 'Bearer 555-123-4567-secretSuffix')).toBe(
      'Bearer ***',
    );
    expect(redact('note', 'got eyJhbGci-555-123-4567.eyJzdWIi.c2ln')).toBe(
      'got eyJ***.***',
    );
  });

  it('changes only the secret: numbers, spacing and duplicate names stay', () => {
    const noBuiltins = createAttributeRedactor({
      builtins: false,
      keyPatterns: [/^password$/i],
    });
    const arguments_ = (text: string) =>
      noBuiltins('gen_ai.tool.call.arguments', text);
    expect(
      arguments_(
        String.raw`{ "id": 12345678901234567890, "password": "a\"}b", "n": 1.0, "n": 1e400 }`,
      ),
    ).toBe(
      '{ "id": 12345678901234567890, "password": "[REDACTED]", "n": 1.0, "n": 1e400 }',
    );
    // The same inside JSON held as a string, and after a secret object.
    expect(
      arguments_(
        String.raw`{"text":"{\"id\":12345678901234567890,\"password\":\"x\"}","password":{"a":["}"]},"id":12345678901234567890}`,
      ),
    ).toBe(
      String.raw`{"text":"{\"id\":12345678901234567890,\"password\":\"[REDACTED]\"}","password":"[REDACTED]","id":12345678901234567890}`,
    );
    // An escaped name is still the name.
    expect(arguments_(String.raw`{"pass\u0077ord":"x"}`)).toBe(
      String.raw`{"pass\u0077ord":"[REDACTED]"}`,
    );
  });

  it(
    'stays linear on a large payload',
    () => {
      const large = JSON.stringify({
        rows: Array.from({ length: 5000 }, () => ({ password: 'hunter2' })),
        body: String.raw`\"`.repeat(50_000),
      });
      let out: AnyValue;
      const time = cpuMs(() => {
        out = redact('gen_ai.tool.call.result', large);
      });
      noSecretsLeft(out);
      expect(time).toBeLessThan(1000);
    },
    BUSY_MACHINE,
  );

  it('returns a payload with no secret exactly as written', () => {
    const text =
      '{ "id": 12345678901234567890, "nextToken": null, "totalTokens": 5 }';
    expect(
      createAttributeRedactor({
        builtins: false,
        keyPatterns: [/token$/i],
      })('gen_ai.tool.call.result', text),
    ).toBe(text);
  });

  it('survives nesting too deep to serialise', () => {
    const deep = `${'['.repeat(20_000)}{"password":"hunter2"}${']'.repeat(20_000)}`;
    expect(redact('gen_ai.tool.call.arguments', deep)).not.toContain('hunter2');
  });

  it('preserves unrelated large integer literals when redacting a field', () => {
    expect(
      redact(
        'gen_ai.tool.call.arguments',
        '{"id":12345678901234567890,"password":"hunter2"}',
      ),
    ).toBe('{"id":12345678901234567890,"password":"[REDACTED]"}');
  });
});
