import { describe, expect, it } from 'vitest';
import { privateKeyLines } from './private-key-lines';

const BEGIN = '-----BEGIN PRIVATE KEY-----';
const END = '-----END PRIVATE KEY-----';
const CERTIFICATE_END = '-----END CERTIFICATE-----';

const hidden = (texts: string[], array?: { end: number }) => {
  const lines = privateKeyLines(texts.map((text, at) => ({ at, text, array })));
  return texts.filter((_, at) => lines.has(at));
};

describe('privateKeyLines', () => {
  it('hides everything up to the end of the key, in any field', () => {
    for (const end of [END, '-----END RSA PRIVATE KEY-----', '-----END PRIV'])
      for (const array of [undefined, { end: 1 }, { end: 9 }])
        expect(hidden([BEGIN, '> MIIEvQ', end, 'after'], array)).toEqual([
          '> MIIEvQ',
          end,
        ]);
  });

  it('hides a line that was shortened', () => {
    const cut = 'MIIEvQ…[truncated]';
    expect(hidden([BEGIN, cut], { end: Infinity })).toEqual([cut]);
    expect(hidden([BEGIN, cut])).toEqual([cut]);
    expect(hidden([BEGIN, 'Order…[truncated] 7'], { end: 9 })).toEqual([]);
  });

  it('hides lines of a key that were wrapped into one string', () => {
    const line = 'QkFTRTY0QkFTRTY0QkFTRTY0';
    for (const wrapped of [
      'MIIEvQ\n  c2Vj\n\tcmV0',
      `MII${line}\r\n  ${line}`,
      `MII${line} ${line} c2Vj`,
    ]) {
      expect(hidden([BEGIN, wrapped, END])).toEqual([wrapped, END]);
      expect(hidden([BEGIN, wrapped])).toEqual([wrapped]);
      expect(hidden([BEGIN, wrapped], { end: 9 })).toEqual([wrapped]);
    }
  });

  it('follows a key with no end out of the array it starts in', () => {
    const line = 'QkFTRTY0QkFTRTY0QkFTRTY0';
    const texts = [BEGIN, 'MIIEvQ', line, 'YQ==', 'processing', 'c2Vj'];
    expect(hidden(texts, { end: 1 })).toEqual(['MIIEvQ', line, 'YQ==']);
    expect(hidden([BEGIN, 'ok', 'done'], { end: 1 })).toEqual([]);
    expect(hidden([BEGIN, 'ok', line], { end: 2 })).toEqual(['ok']);
    expect(hidden([BEGIN, 'MIIEvQ', 'Missing'], { end: 2 })).toEqual([
      'MIIEvQ',
    ]);
    const broken = ['MIIEvQ', 'QkFT', line, 'cmV0', 'YQ=='];
    expect(hidden([BEGIN, ...broken, 'sent'], { end: 1 })).toEqual(broken);
    const encrypted = ['Proc-Type: 4,ENCRYPTED', 'DEK-Info: AES', line];
    expect(hidden([BEGIN, ...encrypted], { end: 1 })).toEqual(encrypted);
  });

  it('stays fast on a long run of spaces', () => {
    const start = process.cpuUsage();
    hidden([BEGIN, `a${' '.repeat(200_000)}b`, END]);
    expect(process.cpuUsage(start).user / 1000).toBeLessThan(1000);
  });

  it('reads past the end of another kind of block', () => {
    const help = [`Paste it after ${BEGIN}`, 'status: ok', CERTIFICATE_END];
    expect(hidden(help)).toEqual([]);
    expect(hidden(help, { end: Infinity })).toEqual([]);
    expect(hidden([BEGIN, 'MIIEvQ', CERTIFICATE_END])).toEqual(['MIIEvQ']);
    expect(hidden([BEGIN, CERTIFICATE_END, 'MIIEvQ', END])).toEqual([
      CERTIFICATE_END,
      'MIIEvQ',
      END,
    ]);
    expect(hidden([`${CERTIFICATE_END}\n${BEGIN}`, 'MIIEvQ', END])).toEqual([
      'MIIEvQ',
      END,
    ]);
  });
});
