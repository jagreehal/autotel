import type { AnyValue } from '@opentelemetry/api';
import { describe, expect, it } from 'vitest';
import { createAttributeRedactor } from './attribute-redacting-processor';

describe('the size of a redacted payload', () => {
  const redact = createAttributeRedactor('default');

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

  it('keeps system instructions and tool definitions within their cap', () => {
    const json = '[{"password":"x","about":"a@b.co"}]';
    for (const key of ['gen_ai.system_instructions', 'gen_ai.tool.definitions'])
      expect(redact(key, json, { [`${key}.max_size`]: json.length })).toBe(
        '[{"password":"","about":""}]',
      );
  });

  it('trims text at its cap, and keeps the rest of it', () => {
    const key = 'gen_ai.output.messages';
    const capped = (text: string) =>
      String(
        redact(key, text, {
          [`${key}.max_size`]: new TextEncoder().encode(text).length,
        }),
      );
    expect(capped('Answer to your question: password=x')).toBe(
      'Answer to your question: password=[',
    );
    expect(capped('password=x 😀😀😀😀')).toBe('password=[REDACTED] 😀');
    // A payload that was cut is no longer JSON.
    expect(capped('[{"note":"password=x"},{"text":"see the')).toBe(
      '[{"note":"password=[REDACTED]"},{"text"',
    );
  });
});
