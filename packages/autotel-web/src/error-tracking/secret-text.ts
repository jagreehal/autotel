/**
 * Secrets written into text rather than stored under a key of their own:
 * `password=…` in an error message, `?access_token=…` in a URL.
 *
 * The same file in `autotel` and `autotel-web`, which cannot import each
 * other; a test in autotel-web keeps the copies equal. So nothing here may use
 * a Node.js API or a regex lookbehind, which Safari before 16.4 cannot parse.
 */

/** Whether a name (`password`, `client_secret`) marks its value as a secret. */
export type SecretNameTest = (name: string) => boolean;

/**
 * The start of a pair in free text, up to its value: `key=`, `"key":`, `'key' =>`,
 * `user[key]=`, `--key=`, and `\"key\":` as in JSON inside a JSON string. Groups:
 * what comes before the name, the quote's backslashes, the quote, the quoted
 * name, the bare name and the separator.
 */
const PAIR_HEAD =
  /((?:^|[^\w-])-{0,2})(?:(\\{0,7})(["'])([A-Za-z_][\w.-]{0,127})\2\3|([A-Za-z_][\w.-]{0,127}))\]{0,2}\s{0,4}(=>|={1,3}|:)\s{0,4}/gm;

const OPENING_QUOTE = /(\\{0,7})(["'])/y;
const SCHEME = /(?:bearer|basic)\s{1,4}/iy;
const UNTIL_QUOTE = /[^\s"']*/y;
const UNTIL_COMMA = /[^\s,}\]]*/y;
const NEXT_MEMBER = /,(?:\s|\\{0,7}["']|$)/y;
const REST_OF_LINE = /[^\n]*/y;
const AUTHORIZATION = /(?:^|[._-])(?:proxy-?)?authorization$/i;
/** What tells a credential from a word: a digit, `=`, inner capitals or length. */
const CREDENTIAL = /(?=\S{0,200}[\d=]|\S{0,200}[a-z][A-Z]|\S{32})\S/y;
/** One or two words that end the line, or a credential in either place. */
const AUTHORIZATION_VALUE =
  /\S{1,200}(?:[ \t]{1,4}\S{1,200})?[ \t]{0,4}$|(?:\S{1,200}[ \t]{1,4})?(?=\S{0,200}[\d=]|\S{0,200}[a-z][A-Z]|\S{32})\S{6}/my;

function endOfMatch(pattern: RegExp, text: string, start: number): number {
  pattern.lastIndex = start;
  return start + (pattern.exec(text)?.[0].length ?? 0);
}

function startsWith(pattern: RegExp, text: string, start: number): boolean {
  pattern.lastIndex = start;
  return pattern.test(text);
}

/** The content of a quoted value, and where the text goes on after it. */
interface QuotedSpan {
  start: number;
  end: number;
  next: number;
}

/**
 * The quoted value at `start`, or `undefined` when none opens there. One that
 * is not closed runs to the end of its line.
 *
 * Each level of escaping doubles the backslashes before a quote and adds one,
 * so a quote opened with `n` of them closes at a run of `n` modulo `2(n + 1)`.
 */
function quotedAt(text: string, start: number): QuotedSpan | undefined {
  OPENING_QUOTE.lastIndex = start;
  const [opening, escapes = '', quote] = OPENING_QUOTE.exec(text) ?? [];
  if (opening === undefined) return undefined;
  const level = escapes.length;
  const contentStart = start + opening.length;
  let backslashes = 0;
  for (let index = contentStart; index < text.length; index++) {
    const char = text[index];
    if (char === '\\') {
      backslashes++;
      continue;
    }
    if (char === quote && backslashes % (2 * (level + 1)) === level)
      return { start: contentStart, end: index - level, next: index + 1 };
    if (char === '\n') return { start: contentStart, end: index, next: index };
    backslashes = 0;
  }
  return { start: contentStart, end: text.length, next: text.length };
}

/**
 * Where the object or array opened at `start` closes. One that does not runs to
 * the stack trace below it, or to the end of `text`.
 */
function endOfBrackets(text: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    const quoted = quotedAt(text, index);
    if (quoted) {
      index = quoted.next;
      continue;
    }
    const char = text[index++];
    if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) return index;
  }
  const stack = text.slice(start).search(/\n {4}at /);
  return stack === -1 ? text.length : start + stack;
}

/**
 * Where the bare value at `start` ends: `password=a=b,c` is taken whole, an auth
 * scheme with its token. A quote belongs to the value unless it closes the text
 * around the pair, as in `data="token=abc"`.
 */
function endOfBare(text: string, start: number, enclosing: string): number {
  let index = endOfMatch(UNTIL_QUOTE, text, endOfMatch(SCHEME, text, start));
  while (
    /["']/.test(text[index] ?? '') &&
    text[index] !== enclosing &&
    !/^(?:[\s,;:)}\]>|]|[.!?](?:\s|$)|$)/.test(text.slice(index + 1, index + 3))
  )
    index = endOfMatch(UNTIL_QUOTE, text, index + 1);
  return index;
}

/** Where an unquoted value in an object ends: before the next member. */
function endOfMember(text: string, start: number): number {
  let index = endOfMatch(UNTIL_COMMA, text, endOfMatch(SCHEME, text, start));
  while (text[index] === ',' && !startsWith(NEXT_MEMBER, text, index))
    index = endOfMatch(UNTIL_COMMA, text, index + 1);
  return index;
}

/** A pair as `PAIR_HEAD` found it. */
interface Pair {
  name: string;
  quotedName: boolean;
  nameStart: number;
  valueStart: number;
  separator: string;
}

/** Where the unquoted value of `pair` ends. */
function endOfUnquoted(text: string, pair: Pair): number {
  const { name, valueStart: start } = pair;
  // The next member of an object follows, not more of the value.
  const inObject = pair.quotedName && !/^=+$/.test(pair.separator);
  const enclosing = text[pair.nameStart - 1] ?? '';
  if (/[[{]/.test(text[start] ?? '')) {
    const end = endOfBrackets(text, start);
    return text[start - 1] === '=' ? endOfBare(text, end, enclosing) : end;
  }
  // A scheme this scan does not know (`Token`, `Digest`) may have any syntax.
  if (
    AUTHORIZATION.test(name) &&
    !startsWith(SCHEME, text, start) &&
    !(
      inObject &&
      /^(?:null|true|false|undefined)\b/.test(text.slice(start, start + 10))
    )
  )
    return endOfMatch(REST_OF_LINE, text, start);
  return inObject
    ? endOfMember(text, start)
    : endOfBare(text, start, enclosing);
}

/**
 * Whether the bare name before a `:` or `=>` opens a pair. Prose has colons
 * (`Unexpected token: found }`) and code has arrows, so it takes a quoted value in
 * an object or at a line start (`{ password: 'x' }`), or a header.
 */
function opensPair(text: string, pair: Pair): boolean {
  const { name, nameStart, valueStart, separator } = pair;
  const quotedValue = startsWith(OPENING_QUOTE, text, valueStart);
  if (separator === '=>') return quotedValue;
  let before = nameStart - 1;
  while (/[ \t]/.test(text[before] ?? '')) before--;
  const inObject = /[{,"']/.test(text[before] ?? '');
  if (AUTHORIZATION.test(name))
    return (
      inObject ||
      quotedValue ||
      name.endsWith('Authorization') ||
      startsWith(AUTHORIZATION_VALUE, text, valueStart)
    );
  if (name.includes('-'))
    return (
      quotedValue ||
      /^(?:x-|[A-Z])/.test(name) ||
      startsWith(CREDENTIAL, text, valueStart)
    );
  return quotedValue && (inObject || before < 0 || text[before] === '\n');
}

/** Whether `redactSecretParams` already replaced the value at `start`. */
function isReplaced(text: string, start: number, replacement: string): boolean {
  return (
    replacement !== '' &&
    text.startsWith(replacement, start) &&
    /^(?:[\s&#"']|$)/.test(text.charAt(start + replacement.length))
  );
}

/**
 * Replace the value of every pair in `text` whose name `isSecret` accepts, in
 * full or by its last dot segment. The scan resumes inside the value of any
 * other pair, so `data="token=abc"` still reaches `token`. A quoted `?` is the
 * placeholder of a value-free query and stays.
 */
export function redactSecretPairs(
  text: string,
  isSecret: SecretNameTest,
  replacement: string,
): string {
  if (!text.includes('=') && !text.includes(':')) return text;
  let out = '';
  let copied = 0;
  PAIR_HEAD.lastIndex = 0;
  for (
    let match = PAIR_HEAD.exec(text);
    match !== null;
    match = PAIR_HEAD.exec(text)
  ) {
    const [head, before = ''] = match;
    const [quotedName, bareName, separator = ''] = match.slice(4);
    const valueStart = match.index + head.length;
    const name = quotedName ?? bareName ?? '';
    const pair: Pair = {
      name,
      quotedName: quotedName !== undefined,
      nameStart: match.index + before.length,
      valueStart,
      separator,
    };
    const secret =
      (isSecret(name) || isSecret(name.slice(name.lastIndexOf('.') + 1))) &&
      !isReplaced(text, valueStart, replacement) &&
      (pair.quotedName || /^=+$/.test(separator) || opensPair(text, pair));
    const quoted = secret ? quotedAt(text, valueStart) : undefined;
    const start = quoted?.start ?? valueStart;
    const end = secret ? (quoted?.end ?? endOfUnquoted(text, pair)) : start;
    if (end === start || (quoted && text.slice(start, end) === '?')) {
      // One character back: a pair may only start after a separator.
      PAIR_HEAD.lastIndex = valueStart - 1;
      continue;
    }
    out += text.slice(copied, start) + replacement;
    copied = end;
    PAIR_HEAD.lastIndex = end;
  }
  return out + text.slice(copied);
}

/** A non-empty `name=value` opened by the `?`, `&` or `#` of a URL. */
const URL_PARAM = /([?&#])([^\s=&#?]+)=([^\s&#"']+)/g;

/** A percent escape of an ASCII character; no secret name holds any other. */
const ASCII_ESCAPE = /%([0-7][\da-f])/gi;

/** The name a parameter is read by: `user%5Bpassword%5D` is `password`. */
function paramName(written: string): string {
  const decoded = written.replaceAll(ASCII_ESCAPE, (_, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  );
  return /([^[\]]+)[[\]]*$/.exec(decoded)?.[1] ?? decoded;
}

/**
 * Replace the value of every query or fragment parameter in `text` whose name
 * `isSecret` accepts, keeping the name as written.
 */
export function redactSecretParams(
  text: string,
  isSecret: SecretNameTest,
  replacement: string,
): string {
  if (!text.includes('=')) return text;
  return text.replaceAll(
    URL_PARAM,
    (param: string, separator: string, name: string) =>
      isSecret(paramName(name)) ? `${separator}${name}=${replacement}` : param,
  );
}

/** The checksum every payment card number satisfies; most other digit runs do not. */
export function passesLuhn(text: string): boolean {
  let sum = 0;
  const digits = text.replaceAll(/\D/g, '');
  for (let index = 0; index < digits.length; index++) {
    const digit = Number(digits.at(-1 - index));
    const doubled = index % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}
