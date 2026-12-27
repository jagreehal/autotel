import type { Attributes } from '@opentelemetry/api';
import { defineErrorCatalog } from 'autotel';
import { describe, expect, it } from 'vitest';
import { errorFingerprint } from './error-fingerprint.js';
import { knownError } from './known-error.js';
import type { SignalInput } from './signal-definition.js';

const billing = defineErrorCatalog('billing', {
  PAYMENT_DECLINED: {
    message: 'Card declined',
    why: 'The card issuer refused the charge',
  },
  INSUFFICIENT_FUNDS: {
    message: ({ available }: { available: number }) =>
      `Insufficient funds: ${available}`,
    why: 'The balance is lower than the amount charged',
  },
  RATE_LIMITED: { message: ({ after }: { after: number }) => `Wait ${after}` },
});
const auth = defineErrorCatalog('auth', {
  SESSION_EXPIRED: { code: 4401, message: 'Session expired' },
});

const failed = (fields: Attributes = {}): SignalInput => ({
  name: 'POST /checkout',
  error: true,
  durationMs: 1,
  ...fields,
});
const raw = (message: string, type = 'Error') =>
  failed({ 'error.type': type, 'error.message': message });

describe('knownError', () => {
  const signal = knownError([billing, auth]);

  it('offers each entry, described by its message and why, then new', () => {
    expect(signal.question).toMatchObject({
      type: 'choice',
      criteria: {
        'billing.PAYMENT_DECLINED':
          'Card declined. The card issuer refused the charge',
        'billing.INSUFFICIENT_FUNDS':
          'The balance is lower than the amount charged',
        'billing.RATE_LIMITED': 'billing.RATE_LIMITED',
        '4401': 'Session expired',
        new: 'None of the above: a failure none of these entries describes',
      },
    });
  });

  it('skips errors thrown through the catalog and requests without an error', () => {
    const due = signal.when!;
    expect(due(failed())).toBe(false);
    expect(
      due(
        failed({
          'error.type': 'PAYMENT_DECLINED',
          'error.code': 'billing.PAYMENT_DECLINED',
        }),
      ),
    ).toBe(false);
    expect(
      due(failed({ 'error.type': 'SESSION_EXPIRED', 'error.code': '4401' })),
    ).toBe(false);
    expect(
      due(failed({ 'exception.type': 'StripeCardError', 'error.code': 'new' })),
    ).toBe(true);
  });

  it('shares a verdict across errors with the same type and message only', () => {
    const key = signal.cacheKey!;
    expect(key(raw('status 402'))).toBe(key(raw('status 402')));
    expect(key(raw('status 402'))).not.toBe(key(raw('status 500')));
    expect(key(raw('x', 'TypeError'))).not.toBe(key(raw('x', 'RangeError')));
  });

  it('keeps a code named __proto__ as an option', () => {
    const odd = defineErrorCatalog('odd', {
      PROTO: { code: '__proto__', message: 'Odd code' },
    });
    const { question } = knownError([odd]);
    expect(Object.keys(question.criteria ?? {})).toEqual(['__proto__', 'new']);
  });

  it('refuses an empty catalog and a code named new', () => {
    expect(() => knownError([])).toThrow(/at least one catalog entry/);
    expect(() =>
      knownError([
        defineErrorCatalog('x', { A: { code: 'new', message: 'x' } }),
      ]),
    ).toThrow(/reserved/);
  });
});

describe('errorFingerprint', () => {
  it('gives messages that differ only by ids, numbers and times one key', () => {
    for (const [a, b] of [
      [
        'timeout after 3012ms for req 8c1f2e4a-1b2c-4d3e-9f00-112233445566 at 2026-11-20T10:00:01.123Z',
        'timeout after 87ms for req 0a0b0c0d-1111-4222-8333-444455556666 at 2026-11-21T22:13:59Z',
      ],
      [
        'No such charge: ch_3PqXa2LkdIwHu7ix for jane@example.com',
        'No such charge: ch_9ZzQ81pLmNbVcX0a for bob@shop.io',
      ],
      ['object 5f3a9c0e1b2d not found', 'object 77aa00bb11cc not found'],
    ] as const)
      expect(errorFingerprint(raw(a))).toBe(errorFingerprint(raw(b)));
  });

  it('keeps different errors apart, and words that only look like ids', () => {
    const start = performance.now();
    errorFingerprint(raw('a'.repeat(100_000)));
    expect(performance.now() - start).toBeLessThan(200);

    const timeout = errorFingerprint(raw('upstream timeout'));
    expect(errorFingerprint(raw('upstream timeout', 'TypeError'))).not.toBe(
      timeout,
    );
    expect(errorFingerprint(raw('upstream refused'))).not.toBe(timeout);
    expect(errorFingerprint(raw('cafebabe deadbeef'))).toBe(
      JSON.stringify(['Error', 'cafebabe deadbeef']),
    );
    expect(errorFingerprint(raw('column user_address missing'))).not.toBe(
      errorFingerprint(raw('column user_password missing')),
    );
  });

  it('skips the cache for requests without an error', () => {
    expect(errorFingerprint(failed())).toBeUndefined();
  });
});
