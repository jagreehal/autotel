/** Finds the lines of a PEM private key that is held as one string per line. */

/** Where a PEM block starts or ends. */
const PEM_MARKER = /-----(?:BEGIN(?: [A-Z ]{0,20}PRIVATE KEY-----)?|END)/g;
/**
 * How the text of a private key starts: DER as `M…`, OpenSSH's own as `b3Bl…`,
 * or the headers of an encrypted one. Where a key has no end, a first line with
 * none of these after it is help text, and hides nothing more.
 */
const KEY_START = /^(?:(?:M|b3Bl)[A-Za-z0-9+/=\r\n]*$|(?:Proc-Type|DEK-Info):)/;
/** Another line of it, however short: once a key has started, better too much. */
const KEY_LINE = /^(?:[A-Za-z0-9+/=\r\n]+$|(?:Proc-Type|DEK-Info):)/;
const HEADER_END = 'KEY-----';

/** The array a string is in, and where in the text that array ends. */
export interface ArraySpan {
  end: number;
}

export interface KeyString {
  at: number;
  text: string;
  array?: ArraySpan;
}

/** Where the strings are that hold a private key started in an earlier one. */
export function privateKeyLines(strings: KeyString[]): Set<number> {
  const lines = new Set<number>();
  const hide = (found: KeyString[]) => {
    for (const { at, text } of found) if (text !== '') lines.add(at);
  };
  let header: KeyString | undefined;
  let after: KeyString[] = [];
  for (const string of strings) {
    const markers = string.text.match(PEM_MARKER);
    if (!markers) {
      after.push(string);
      continue;
    }
    if (header) {
      const isEnded = markers[0] === '-----END';
      hide(isEnded ? [...after, string] : openKeyLines(header, after));
    }
    header = markers.at(-1)?.endsWith(HEADER_END) ? string : undefined;
    after = [];
  }
  if (header) hide(openKeyLines(header, after));
  return lines;
}

/** What belongs to a key that has no end: whatever looks like a line of it. */
function openKeyLines(header: KeyString, after: KeyString[]): KeyString[] {
  const { array, text } = header;
  if (array)
    return after.filter(
      (string) => string.at < array.end && KEY_LINE.test(string.text.trim()),
    );
  const begun = text.slice(text.lastIndexOf(HEADER_END) + HEADER_END.length);
  let expected = KEY_START.test(begun.trim()) ? KEY_LINE : KEY_START;
  const lines: KeyString[] = [];
  for (const string of after) {
    if (string.text === '') continue;
    if (!expected.test(string.text.trim())) break;
    lines.push(string);
    expected = KEY_LINE;
  }
  return lines;
}
