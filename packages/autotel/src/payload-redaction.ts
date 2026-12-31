import type { ValuePatternConfig } from './attribute-redacting-processor';
import {
  applyEdits,
  isJson,
  isNameAt,
  JSON_TOKEN,
  readJsonString,
  redactMatches,
  syntaxMatches,
  type Edit,
} from './json-edits';
import {
  privateKeyLines,
  type ArraySpan,
  type KeyString,
} from './private-key-lines';
import { PAYLOAD_KEY, type SecretKeyTest } from './secret-keys';

/** autotel-genai's default cap on each content attribute. */
const DEFAULT_MAX_BYTES = 200_000;
const utf8 = new TextEncoder();

/** Whether redacting kept a payload under its cap, or no longer than it was. */
function fitsPayload(
  redacted: string,
  original: string,
  maxBytes: number,
): boolean {
  if (redacted === original) return true;
  // UTF-8 takes at most three bytes for each unit of a string's length.
  if (redacted.length * 3 <= maxBytes) return true;
  const bytes = utf8.encode(redacted).length;
  return bytes <= maxBytes || bytes <= utf8.encode(original).length;
}

/** The start of a redacted text, as long as its cap or the original allows. */
function cutToFit(
  redacted: string,
  original: string,
  maxBytes: number,
): string {
  const room = new Uint8Array(Math.max(maxBytes, utf8.encode(original).length));
  return redacted.slice(0, utf8.encodeInto(redacted, room).read);
}

const PAYLOAD_START = /^\s*[[{"]/;
/** `{"nextToken":null}` and `{"token":true}` hold no secret. */
const NOT_SECRET = new Set(['null', 'true', 'false', '""']);

export interface PayloadRules {
  isSecret: SecretKeyTest;
  /** The value patterns, for a name or number. */
  redactValue: (text: string) => string;
  /** The value patterns, and secrets written out as `password=…`. */
  redactProse: (text: string, key?: string) => string;
  /** The app's own patterns, which may read the JSON syntax itself. */
  appPatterns: ValuePatternConfig[];
  /** Whether to follow a PEM key held as one string per line. */
  hidesPrivateKeys: boolean;
  replacement: string;
}

interface ScanRules extends PayloadRules {
  /** Whether what is written may be longer than what it replaces. */
  mayGrow: boolean;
}

/** Redacts the text of an attribute that `PAYLOAD_KEY` matches, within its cap. */
export type PayloadRedactor = (
  key: string,
  text: string,
  cap?: number,
) => string;

export function createPayloadRedactor(rules: PayloadRules): PayloadRedactor {
  const hidden = JSON.stringify(rules.replacement);
  return (key, text, cap = DEFAULT_MAX_BYTES) => {
    // autotel-genai reads 0 or less as no cap.
    const maxBytes = cap > 0 ? cap : Infinity;
    // A bare number is JSON too, but only as the whole payload: under a longer
    // key it is a log value, which is not encoded.
    const isNumber =
      PAYLOAD_KEY.exec(key)?.[0] === key &&
      !PAYLOAD_START.test(text) &&
      isJson(text);
    const redact = (mayGrow: boolean): string => {
      const redacted = redactPayloadText(text, { ...rules, mayGrow }, key);
      return isNumber && !isJson(redacted)
        ? JSON.stringify(redacted)
        : redacted;
    };
    const full = redact(true);
    if (fitsPayload(full, text, maxBytes)) return full;
    // Text that is not JSON, or was cut, can lose its end and still be read.
    if (!isJson(text)) return cutToFit(full, text, maxBytes);
    const compact = redact(false);
    if (fitsPayload(compact, text, maxBytes)) return compact;
    if (fitsPayload(hidden, text, maxBytes)) return hidden;
    return maxBytes < 2 ? '0' : '""';
  };
}

/**
 * Redact a JSON payload, at any depth and in JSON held as a string. Every rule
 * reads a decoded value, and what it returns is encoded again, so the payload
 * still parses. A truncated payload is scanned the same way, then read as
 * prose, as is text that is not JSON.
 */
function redactPayloadText(
  text: string,
  rules: ScanRules,
  path: string,
): string {
  if (!PAYLOAD_START.test(text)) return rules.redactProse(text, path);
  const valid = isJson(text);
  const values = payloadEdits(text, rules, path);
  const matches = rules.appPatterns.flatMap((rule) =>
    syntaxMatches(rule, text, rules.replacement),
  );
  const scanned =
    matches.length === 0
      ? applyEdits(text, values)
      : redactMatches(text, valid, matches, values, rules.replacement);
  return valid ? scanned : rules.redactProse(scanned);
}

/** The edits that key and value rules make to each name and value. */
function payloadEdits(text: string, rules: ScanRules, root: string): Edit[] {
  const edits: Edit[] = [];
  const replace = (start: number, end: number, value: string) => {
    const written = JSON.stringify(value);
    const isTooLong = !rules.mayGrow && written.length > end - start;
    // A single digit has no room for `""`.
    const blank = end - start > 1 ? '""' : '0';
    edits.push({ start, end, text: isTooLong ? blank : written });
  };
  const keyLines = rules.hidesPrivateKeys ? findKeyLines(text) : NO_LINES;
  /** The path of the value being read, and of each object or array around it. */
  let path = root;
  const parents: string[] = [];
  /** Whether the next value is under a secret name. */
  let secret = false;
  /** Where the secret object or array being skipped opened, and its depth. */
  let opened = 0;
  let depth = 0;
  for (const { 0: token, index } of text.matchAll(JSON_TOKEN)) {
    const end = index + token.length;
    const opens = token === '{' || token === '[';
    const closes = token === '}' || token === ']';
    if (depth > 0) {
      if (opens) depth++;
      else if (closes && --depth === 0) replace(opened, end, rules.replacement);
      continue;
    }
    const value = token.startsWith('"') ? readJsonString(token) : undefined;
    const isName = value !== undefined && isNameAt(text, end);
    if (secret && !isName) {
      secret = false;
      if (opens) {
        opened = index;
        depth = 1;
      } else if (!NOT_SECRET.has(token)) replace(index, end, rules.replacement);
      continue;
    }
    if (opens) parents.push(path);
    if (closes) path = parents.pop() ?? root;
    if (opens || closes) continue;
    if (isName) {
      path = `${parents.at(-1) ?? root}.${value}`;
      // Only the levels this name adds: the objects around it were checked.
      secret = rules.isSecret(path, value.split('.').length - 1);
    }
    if (keyLines.has(index)) {
      replace(index, end, rules.replacement);
      continue;
    }
    const written = value ?? token;
    const redacted =
      value === undefined || isName
        ? rules.redactValue(written)
        : redactPayloadText(value, rules, path);
    if (redacted !== written) replace(index, end, redacted);
  }
  // Cut short inside a secret object: the rest of the text is that secret.
  if (depth > 0) replace(opened, text.length, rules.replacement);
  return edits;
}

const NO_LINES: ReadonlySet<number> = new Set();

/** Where the string values are that hold the lines of a private key. */
function findKeyLines(text: string): ReadonlySet<number> {
  // An escape may spell any letter of the header.
  if (!/PRIVATE KEY|\\u/.test(text)) return NO_LINES;
  const strings: KeyString[] = [];
  const arrays: ArraySpan[] = [];
  for (const { 0: token, index } of text.matchAll(JSON_TOKEN)) {
    if (token === '[') arrays.push({ end: Infinity });
    if (token === ']') {
      const array = arrays.pop();
      if (array) array.end = index;
    }
    const value = token.startsWith('"') ? readJsonString(token) : undefined;
    if (value !== undefined && !isNameAt(text, index + token.length))
      strings.push({ at: index, text: value, array: arrays.at(-1) });
  }
  return privateKeyLines(strings);
}
