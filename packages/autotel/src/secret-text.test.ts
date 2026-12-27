import { describe, expect, it } from 'vitest';
import type { Attributes } from '@opentelemetry/api';
import {
  createAttributeRedactor,
  createRedactedSpan,
  type AttributeRedactorConfig,
  type AttributeRedactorPreset,
} from './attribute-redacting-processor';
import { createStringRedactor } from './redact-values';
import { readableSpanDouble } from './testing/doubles.js';

const redactor = createAttributeRedactor('default');
const inError = (text: string) => redactor('exception.message', text);
const inUrl = (text: string) => redactor('link.href', text);

describe('secrets in error text', () => {
  it.each([
    [
      'login failed password=hunter2 token=plain-token user=bob',
      'login failed password=[REDACTED] token=[REDACTED] user=bob',
    ],
    [
      'upstream client_secret="s3cr3t value" x',
      'upstream client_secret="[REDACTED]" x',
    ],
    [
      'rejected {"apiKey":"k_123","region":"eu"}',
      'rejected {"apiKey":"[REDACTED]","region":"eu"}',
    ],
    ['failed password=cred,a;b=c&d next', 'failed password=[REDACTED] next'],
    ['failed token==abc next', 'failed token==[REDACTED] next'],
    ["password => 's1'", "password => '[REDACTED]'"],
    ["Map(1) { 'password' => 's1' }", "Map(1) { 'password' => '[REDACTED]' }"],
    ["password == 's1' ok", "password == '[REDACTED]' ok"],
    ['"password" = "s1"', '"password" = "[REDACTED]"'],
    ["password=hunt'er2 ok", 'password=[REDACTED] ok'],
    ['body: user[password]=s1 ok', 'body: user[password]=[REDACTED] ok'],
    ["{\n\tpassword: 's1',", "{\n\tpassword: '[REDACTED]',"],
    [
      '{"token":null,"password":"s1","user":"bob"}',
      '{"token":[REDACTED],"password":"[REDACTED]","user":"bob"}',
    ],
    [
      '{"authorization":null,"user":"bob"}',
      '{"authorization":[REDACTED],"user":"bob"}',
    ],
    ["data='token=abc'|user='bob'", "data='token=[REDACTED]'|user='bob'"],
    ['see "token=abc". Next', 'see "token=[REDACTED]". Next'],
    ['sent Authorization: Splunk ab12 x y', 'sent Authorization: [REDACTED]'],
    ['sent authorization: SSWS ab12cd34 x y', 'sent authorization: [REDACTED]'],
    ['authorization: abc123', 'authorization: [REDACTED]'],
    ['csrf-token: ab12 ok', 'csrf-token: [REDACTED] ok'],
    ['X-Api-Key: abc123 ok', 'X-Api-Key: [REDACTED] ok'],
    [
      "curl -H 'Authorization: s1' failed",
      "curl -H 'Authorization: [REDACTED]",
    ],
    ['got authorization: Token abc123def', 'got authorization: [REDACTED]'],
    [
      '/cb?token=abc&page=2&sort=asc failed',
      '/cb?token=[REDACTED]&page=2&sort=asc failed',
    ],
    ['failed token="abc def\nnext line', 'failed token="[REDACTED]\nnext line'],
    [
      'fetch failed url=https://host/?a=1&token=abc data="secret=s1 x" done',
      'fetch failed url=https://host/?a=1&token=[REDACTED] data="secret=[REDACTED] x" done',
    ],
    ['sent user.password=x1 ok', 'sent user.password=[REDACTED] ok'],
    [
      'sent authorization=Bearer abc.def ok',
      'sent authorization=[REDACTED] ok',
    ],
    ['a="1" password="2"', 'a="1" password="[REDACTED]"'],
    ['mysql --password=hunter2 failed', 'mysql --password=[REDACTED] failed'],
    [
      '{"password":["s1","b"],"user":"bob"}',
      '{"password":[REDACTED],"user":"bob"}',
    ],
    [
      '{"credentials":{"user":"bob","value":"s}1"},"id":1}',
      '{"credentials":[REDACTED],"id":1}',
    ],
    ['{"credentials":{"value":"s1', '{"credentials":[REDACTED]'],
    [
      'token = {\n    at load (a.ts:1:1)',
      'token = [REDACTED]\n    at load (a.ts:1:1)',
    ],
    [
      "{ password: 's1', user: 'bob' }",
      "{ password: '[REDACTED]', user: 'bob' }",
    ],
    [
      String.raw`body "{\"password\":\"a\\\"s1\",\"id\":\"x\"}"`,
      String.raw`body "{\"password\":\"[REDACTED]\",\"id\":\"x\"}"`,
    ],
    ['authorization=Token s1', 'authorization=[REDACTED]'],
    ['authorization=BEARER s1 ok', 'authorization=[REDACTED] ok'],
    [
      'Authorization: Digest username="bob", response="s1"\nHost: a',
      'Authorization: [REDACTED]\nHost: a',
    ],
  ])('%s', (text, expected) => {
    expect(inError(text)).toBe(expected);
  });

  it.each([
    'Unexpected token: found }',
    'totalTokens=1200 passwordChangedAt=2026-01-01',
    'password is required',
    'password: must be at least 8 characters',
    'Failed authorization: user 42 is not an admin of org 7',
    'authorization: denied by policy billing.read',
    'Error: authorization: insufficient_permissions for user 42',
    'Failed authorization: token expired at 10:00',
    'two-token: see docs',
    'at token => refresh(token)',
    '{"password":"?"}',
  ])('keeps %s', (text) => {
    expect(inError(text)).toBe(text);
  });

  it('reads values of any size', () => {
    const size = 12_000_000;
    expect(inError(`token=${'x'.repeat(size)}`)).toBe('token=[REDACTED]');
    expect(inError(`token=${"x'".repeat(size / 20)}x`)).toBe(
      'token=[REDACTED]',
    );
  });

  it('applies an empty replacement', () => {
    const strip = createAttributeRedactor({
      keyPatterns: [/^password$/],
      replacement: '',
    });
    expect(strip('error.message', '{"password":"s1"} password=s1')).toBe(
      '{"password":""} password=',
    );
  });

  it('replaces a whole quoted value, with escaped quotes', () => {
    const text = `rejected ${JSON.stringify({ password: `a"b-${'x'.repeat(2000)}`, user: 'bob' })}`;
    expect(inError(text)).toBe(
      'rejected {"password":"[REDACTED]","user":"bob"}',
    );
  });

  it('covers stacks, status messages and strings without a key', () => {
    const text = 'Error: password=hunter2\n    at handler (app.ts:1:1)';
    const expected = 'Error: password=[REDACTED]\n    at handler (app.ts:1:1)';
    expect(redactor('exception.stacktrace', text)).toBe(expected);
    expect(redactor('error.stack', text)).toBe(expected);
    expect(createStringRedactor('default')(text)).toBe(expected);

    const status = { code: 2, message: 'password=hunter2 for a@example.com' };
    const span = createRedactedSpan(
      readableSpanDouble({ status, attributes: {}, events: [], links: [] }),
      redactor,
    );
    expect(span.status).toEqual({
      code: 2,
      message: 'password=[REDACTED] for a***@***.com',
    });
    expect(status.message).toContain('hunter2');
  });

  it('leaves a query its own shape', () => {
    const query = 'SELECT id FROM users WHERE token = $1';
    expect(redactor('db.query.text', query)).toBe(query);
  });

  it('the strict preset hides whatever the default one does', () => {
    const strict = createAttributeRedactor('strict');
    const values = [
      'SG.abcdefgh.s1',
      '"a s1"',
      "'a s1'",
      '["a", "s1"]',
      '{"value":"s1"}',
      'a,b;s1',
      String.raw`\"a s1\"`,
      String.raw`"a\"s1"`,
    ];
    for (const value of values) {
      for (const pair of [`api_key=${value}`, `{"api_key":${value}}`]) {
        const text = `failed ${pair}`;
        expect(inError(text), text).not.toContain('s1');
        expect(strict('exception.message', text), text).not.toContain('s1');
        expect(createStringRedactor('strict')(text), text).not.toContain('s1');
      }
    }
    // Where names in text are not read, the pattern stands alone.
    expect(strict('note', 'api_key=SG.abc.s1 ok')).toBe('[REDACTED] ok');
  });

  it('applies a dotted path to the name written in text', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      paths: ['user.password'],
    });
    expect(custom('error.message', 'user.password=s1 password=ok')).toBe(
      'user.password=[REDACTED] password=ok',
    );
  });

  it('follows the names a custom config declares', () => {
    const custom = createAttributeRedactor({
      builtins: false,
      keyPatterns: [/_ref$/],
      paths: ['pin'],
      replacement: '***',
    });
    expect(custom('error.message', 'order_ref=A1 pin=12 password=x')).toBe(
      'order_ref=*** pin=*** password=x',
    );
  });

  it('stays linear on long text', () => {
    const inputs = [
      'password="a '.repeat(20_000),
      'x='.repeat(50_000),
      `token=${'a'.repeat(200_000)}`,
      `a="${'x'.repeat(200_000)}`,
      'a="b=\'c '.repeat(20_000),
      '?'.repeat(200_000) + '=',
      '&a'.repeat(100_000) + '=',
      'a.'.repeat(100_000),
      '{"password":['.repeat(20_000),
      String.raw`password=\"`.repeat(30_000),
    ];
    for (const input of inputs) {
      const start = performance.now();
      inError(input);
      expect(performance.now() - start, input.slice(0, 16)).toBeLessThan(1000);
    }
  });
});

describe('secrets in URL parameters', () => {
  it.each([
    [
      'https://a.example/cb?access_token=o1&password=p1&keep=ok',
      'https://a.example/cb?access_token=[REDACTED]&password=[REDACTED]&keep=ok',
    ],
    [
      'https://a.example/cb#access_token=f1&state=xyz&token_type=bearer',
      'https://a.example/cb#access_token=[REDACTED]&state=xyz&token_type=bearer',
    ],
    ['/#/callback?token=r1', '/#/callback?token=[REDACTED]'],
    [
      '/cb?access_tok%65n=opaque&keep=ok',
      '/cb?access_tok%65n=[REDACTED]&keep=ok',
    ],
    ['/cb?a%zz=1&token%=2&tok%65n=3', '/cb?a%zz=1&token%=2&tok%65n=[REDACTED]'],
    [
      '/cb?user[password]=p1&user%5Btoken%5D=t1',
      '/cb?user[password]=[REDACTED]&user%5Btoken%5D=[REDACTED]',
    ],
    [
      'postgres://user:pa?token=abc@host/db?password=pw',
      'postgres://user:***@host/db?password=[REDACTED]',
    ],
  ])('%s', (url, expected) => {
    expect(inUrl(url)).toBe(expected);
  });

  it.each([
    'https://docs.example.com/guide#password-reset',
    '/#/settings/token',
    '/cb?token=&next=/home',
  ])('keeps %s', (url) => {
    expect(inUrl(url)).toBe(url);
  });
});

describe('card numbers', () => {
  it.each([
    'Order 1234 5678 1234 5678 shipped',
    'ref 1234-5678-1234-5678',
    '1766830433000123',
  ])('keeps %s, which fails the Luhn checksum', (text) => {
    expect(inUrl(text)).toBe(text);
  });

  it('masks a number that passes', () => {
    expect(inUrl('Card 4242-4242-4242-4242 declined')).toBe(
      'Card ****4242 declined',
    );
  });

  it('keeps an id under a trace key, and scans any other text there', () => {
    expect(redactor('span_id', '4111111111111111')).toBe('4111111111111111');
    expect(redactor('dd.parentSpanId', '4111111111111111')).toBe(
      '4111111111111111',
    );
    expect(redactor('span_id', 'card 4111111111111111')).toBe('card ****1111');
    expect(redactor('request_id', '4111111111111111')).toBe('****1111');
  });
});

/**
 * An outbound call's `url.full` carries whatever the query string does:
 * account ids, emails, signed tokens. The HTTP conventions say to scrub
 * sensitive query values and to write `REDACTED` in their place. The presets
 * replace every value and keep the parameter names.
 */
describe('URL query values', () => {
  const redact = (
    attributes: Attributes,
    config: AttributeRedactorConfig | AttributeRedactorPreset,
  ): Attributes => {
    const redactor = createAttributeRedactor(config);
    return Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => [
        key,
        value && redactor(key, value, attributes),
      ]),
    );
  };

  it.each(['default', 'strict', 'pci-dss'] as const)(
    'the %s preset keeps names and replaces values',
    (preset) => {
      expect(
        redact(
          {
            'url.full':
              'https://bank.example/v1/balances/find?on_behalf_of=1234-5678&page=2#top',
            'url.query': 'account_id=1234-5678&flag',
            'http.url': 'http://svc/x?token=abc',
            'http.target': '/api/users?email=jo%40example.com',
          },
          preset,
        ),
      ).toEqual({
        'url.full':
          'https://bank.example/v1/balances/find?on_behalf_of=REDACTED&page=REDACTED#top',
        'url.query': 'account_id=REDACTED&flag',
        'http.url': 'http://svc/x?token=REDACTED',
        'http.target': '/api/users?email=REDACTED',
      });
    },
  );

  it('replaces values in a fragment too', () => {
    expect(
      redact(
        { 'url.full': 'https://app.example/cb#access_token=abc&state=x' },
        'default',
      )['url.full'],
    ).toBe('https://app.example/cb#access_token=REDACTED&state=REDACTED');
  });

  it('leaves a URL without a query alone, and is opt-in for a custom config', () => {
    expect(
      redact({ 'url.full': 'https://bank.example/v1/x' }, 'default')[
        'url.full'
      ],
    ).toBe('https://bank.example/v1/x');
    const url = 'https://bank.example/v1/x?id=7';
    expect(redact({ 'url.full': url }, { keyPatterns: [] })['url.full']).toBe(
      url,
    );
    expect(
      redact({ 'url.full': url }, { urlQueryValues: true })['url.full'],
    ).toBe('https://bank.example/v1/x?id=REDACTED');
  });
});
