import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { createStringRedactor } from './redact-values';

describe('createStringRedactor', () => {
  it('redacts emails with default preset', () => {
    const redact = createStringRedactor('default');
    expect(redact('Contact john@example.com for help')).toBe(
      'Contact [REDACTED] for help',
    );
  });

  it('redacts credit cards with default preset', () => {
    const redact = createStringRedactor('default');
    expect(redact('Card: 4111-1111-1111-1111')).toBe('Card: [REDACTED]');
  });

  it('redacts every matching value in the same string', () => {
    const redact = createStringRedactor('default');
    expect(redact('Contacts: a@example.com and b@example.com')).toBe(
      'Contacts: [REDACTED] and [REDACTED]',
    );
  });

  it('keeps a 16-digit number that fails the Luhn checksum', () => {
    const redact = createStringRedactor('default');
    expect(redact('order 1766830433000123')).toBe('order 1766830433000123');
  });

  it('redacts secrets written into error text and URLs', () => {
    const redact = createStringRedactor('default');
    expect(redact('login failed password=hunter2 user=bob')).toBe(
      'login failed password=[REDACTED] user=bob',
    );
    expect(
      redact('GET https://a.example/cb?access_token=t1 {"apiKey":"k"}'),
    ).toBe(
      'GET https://a.example/cb?access_token=[REDACTED] {"apiKey":"[REDACTED]"}',
    );
    expect(createStringRedactor('pci-dss')('password=x')).toBe('password=x');
  });

  it('stays fast on a long run that holds no address', () => {
    const start = performance.now();
    createStringRedactor('strict')('a.'.repeat(50_000));
    createStringRedactor('strict')('a@' + 'a.'.repeat(50_000));
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it.each(['default', 'strict'] as const)(
    'replaces a JWT whose header holds another `eyJ` with the %s preset',
    (preset) => {
      const redact = createStringRedactor(preset);
      expect(redact('a eyJabc-eyJdef.eyJpayload.signature b')).toBe(
        'a [REDACTED] b',
      );
      // Empty claims, and claims with a space after the brace.
      for (const claims of ['e30', 'eyAic3ViIjoiMSJ9']) {
        expect(redact(`a eyJhbGciOiJIUzI1NiJ9.${claims}.c2ln b`)).toBe(
          'a [REDACTED] b',
        );
      }
      // After a dotted word that looks like its header.
      for (const word of ['eyJson.foo', 'x_eyJson.eyJ', 'eyJson'])
        expect(redact(`${word}.eyJhbGci.eyJzdWIi.c2ln b`)).not.toMatch(
          /zdWIi|c2ln/,
        );
      expect(redact('x_eyJhbGci.eyJzdWIi.c2ln')).toBe('x_[REDACTED]');
      expect(redact('keyJson.parse.x failed')).toBe('keyJson.parse.x failed');
      expect(redact('id eyJabc is not a token')).toBe(
        'id eyJabc is not a token',
      );
    },
  );

  it('redacts a short bearer token by default, but not the words after it', () => {
    const redact = createStringRedactor('default');
    expect(redact('sent Bearer aB3x9 ok')).toBe('sent [REDACTED] ok');
    for (const text of ['Bearer token expired', 'Bearer 401'])
      expect(redact(text)).toBe(text);
  });

  it('strict stays fast on many token-like prefixes', () => {
    const redact = createStringRedactor('strict');
    const start = performance.now();
    for (const part of [
      'eyJ',
      'eyJ-',
      'eyJ_',
      'eyJ.',
      'Bearer ',
      'Bearer eyJ-',
    ])
      redact(part.repeat(50_000));
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('strict replaces a whole API key', () => {
    const redact = createStringRedactor('strict');
    expect(redact('failed api_key=SG.abcdefgh.s1 {"apiKey":["s1"]}')).toBe(
      'failed [REDACTED] {"apiKey":[REDACTED]}',
    );
  });

  it('shares its secret-text rules with autotel, and no lookbehind', () => {
    const web = readFileSync(
      new URL('secret-text.ts', import.meta.url),
      'utf8',
    );
    const node = readFileSync(
      new URL('../../../autotel/src/secret-text.ts', import.meta.url),
      'utf8',
    );
    expect(web).toBe(node);
    expect(web).not.toMatch(/\(\?<[!=]/);
  });

  it('returns input unchanged when no match', () => {
    const redact = createStringRedactor('default');
    expect(redact('hello world')).toBe('hello world');
  });

  it.each(['default', 'strict'] as const)(
    'redacts bearer tokens and JWTs with the %s preset',
    (preset) => {
      const redact = createStringRedactor(preset);
      expect(redact('Auth: Bearer abc123.xyz')).toBe('Auth: [REDACTED]');
      expect(redact('got eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln')).toBe(
        'got [REDACTED]',
      );
    },
  );

  it.each(['default', 'strict'] as const)(
    'redacts a whole token that holds a phone-shaped part with the %s preset',
    (preset) => {
      const redact = createStringRedactor(preset);
      expect(redact('Bearer 555-123-4567-secretSuffix')).toBe('[REDACTED]');
    },
  );

  it('default leaves prose about tokens readable', () => {
    const redact = createStringRedactor('default');
    expect(redact('Bearer token expired')).toBe('Bearer token expired');
  });

  it('pci-dss preset only redacts credit cards', () => {
    const redact = createStringRedactor('pci-dss');
    // Credit card is redacted
    expect(redact('Card: 4111-1111-1111-1111')).toBe('Card: [REDACTED]');
    // Email is NOT redacted in pci-dss
    expect(redact('user@example.com')).toBe('user@example.com');
  });

  it('still redacts short bearer credentials in the strict preset', () => {
    const redact = createStringRedactor('strict');
    expect(redact('sent Bearer aB3x9')).toBe('sent [REDACTED]');
  });

  it('accepts custom config with custom patterns', () => {
    const redact = createStringRedactor({
      valuePatterns: [
        { name: 'customId', pattern: /CUST-\d+/g, replacement: 'CUST-***' },
      ],
    });
    expect(redact('User CUST-12345 logged in')).toBe('User CUST-*** logged in');
  });
});
