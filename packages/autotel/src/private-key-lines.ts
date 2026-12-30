/** Where a PEM block starts, or a private key ends. */
const PEM_MARKER =
  /-----(?:BEGIN(?: [A-Z ]{0,20}PRIVATE KEY-----)?|END(?! (?![A-Z ]{0,20}PRIVATE KEY)[A-Z0-9 ]+-----))/g;
/**
 * How the text of a private key starts: DER as `M…`, OpenSSH's own as `b3Bl…`,
 * or the headers of an encrypted one. Where a key has no end, a first line with
 * none of these after it is help text, and hides nothing more.
 */
const KEY_START = /^(?:(?:M|b3Bl)[A-Za-z0-9+/=\r\n]*$|(?:Proc-Type|DEK-Info):)/;
/** Another line of it, however short: once a key has started, better too much. */
const KEY_LINE = /^(?:[A-Za-z0-9+/=\r\n]+$|(?:Proc-Type|DEK-Info):)/;
const KEY_CHARACTERS = /^[A-Za-z0-9+/=\s]+$/;
const LONG_KEY_LINE =
  /^(?:[A-Za-z0-9+/=\r\n]{20,}$|[A-Za-z0-9+/]+={1,2}$|(?:Proc-Type|DEK-Info):)/;
const HEADER_END = 'KEY-----';

/**
 * The text of a string as one line of a key would have it: without the mark
 * autotel-genai leaves where it shortened one, and without the indents or
 * spaces a long one was wrapped with.
 */
function keyText(text: string): string {
  const line = text
    .replace('…[truncated]', '')
    .split('\n')
    .map((part) => part.trim())
    .join('\n')
    .trim();
  const isWrapped = KEY_CHARACTERS.test(line) && /\S{20}/.test(line);
  return isWrapped ? line.replaceAll(/\s/g, '') : line;
}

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
      // Between both markers everything goes, in any field: a line of a key may
      // be quoted or wrapped in ways no pattern foresees.
      const isEnded = markers[0] === '-----END';
      hide(isEnded ? [...after, string] : openKeyLines(header, after));
    }
    header = markers.at(-1)?.endsWith(HEADER_END) ? string : undefined;
    after = [];
  }
  if (header) hide(openKeyLines(header, after));
  return lines;
}

/**
 * What belongs to a key that has no end: whatever looks like a line of it in
 * its array, then the strings that carry straight on from there. Past an array
 * those run to the last long or padded one, since a word such as `processing`
 * could be a line too.
 */
function openKeyLines(header: KeyString, after: KeyString[]): KeyString[] {
  const { array, text } = header;
  const isInArray = ({ at }: KeyString) =>
    array !== undefined && at < array.end;
  const isLine = (string: KeyString) => KEY_LINE.test(keyText(string.text));
  const isStart = (line: string) => KEY_START.test(keyText(line));

  const lines = after.filter((string) => isInArray(string) && isLine(string));
  const outside = after.filter((one) => one.text !== '' && !isInArray(one));
  const next = outside.findIndex((string) => !isLine(string));
  const run = next === -1 ? outside : outside.slice(0, next);

  const begun = text.slice(text.lastIndexOf(HEADER_END) + HEADER_END.length);
  const hasStarted = isStart(begun) || lines.some((line) => isStart(line.text));
  if (!hasStarted && !(run[0] && isStart(run[0].text))) return lines;
  if (!array) return [...lines, ...run];
  const last = run.findLastIndex(({ text: line }) =>
    LONG_KEY_LINE.test(keyText(line)),
  );
  return [...lines, ...run.slice(0, Math.max(last + 1, hasStarted ? 0 : 1))];
}
