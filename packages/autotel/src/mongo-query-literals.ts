/** Value-free MongoDB query text, for the attribute redactor. */

import type { Attributes, AttributeValue } from '@opentelemetry/api';
import { asString } from './values';

const QUERY_TEXT_KEYS = new Set(['db.query.text', 'db.statement']);

export function isMongoQueryText(
  key: string,
  value: AttributeValue,
  attributes: Attributes | undefined,
): boolean {
  if (!QUERY_TEXT_KEYS.has(key) || asString(value) === undefined) return false;
  const system = attributes?.['db.system.name'] ?? attributes?.['db.system'];
  return system === 'mongodb';
}

/** A `$`-string kept as a field reference: `$name`, `$a.b`, `$$ROOT.items`. */
const FIELD_PATH = /^\$\$?[A-Za-z_][\w.]*$/;
/** The colon after a key, from where the scan stands. */
const KEY_COLON = /\s*:\s*/y;
/** A bare key, as the shell writes it. */
const BARE_KEY = /[$A-Za-z_][\w$.]*(?=\s*:)/y;
/**
 * Keys whose value MongoDB evaluates as an aggregation expression, where a
 * `$`-string is a field path. Everywhere else (a filter, an update) it is the
 * value itself. `$set` stays out: in an update it writes its operand.
 */
const EXPRESSION_KEYS = new Set([
  '$expr',
  '$project',
  '$group',
  '$addFields',
  '$replaceRoot',
  '$replaceWith',
  '$bucket',
  '$bucketAuto',
  '$sortByCount',
  '$unwind',
  '$lookup',
  '$graphLookup',
  '$redact',
  '$setWindowFields',
]);
/** `$literal` as a bare key, as the shell writes it. */
const BARE_LITERAL_KEY = /\$literal(?=\s*:)/y;
/** A number, boolean or null, ending where a value ends. */
const SCALAR =
  /(?:-?(?:0[xX][\da-fA-F]+|\d+n|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|Infinity)|NaN|true|false|null|undefined)(?=\s*[,\]})])/y;
/** A regex literal's flags, ending where a value ends. */
const REGEX_FLAGS = /[a-z]*(?=\s*[,\]})])/y;

/**
 * MongoDB shell-style query text with every literal value replaced by `?`:
 * `{ $eq: [ "$keyHmac", { $literal: "9f…" } ] }` becomes
 * `{ $eq: [ "$keyHmac", { $literal: ? } ] }`. Object keys, operators, and
 * field references inside `$expr` and expression stages stay, so the query is still readable and groups. A `$literal`
 * goes whole, whatever it holds: it is a value by definition, `$` or not.
 *
 * One pass, left to right, that steps over each string whole: whatever a
 * string contains (quotes, colons, `$literal`, digits) is that string's
 * content, never structure.
 */
export function scrubMongoQueryLiterals(text: string): string {
  let out = '';
  let index = 0;
  // The last character emitted outside whitespace: a value follows `:`, `[`,
  // `,` or `(`, and a bare key does not follow an identifier character.
  let previous = '';
  let lastKey = '';
  // Per open bracket: whether a `$`-string inside it is a field path.
  const expression = [false];
  const endOfRegex = regexLiterals(text);
  /** Whether the value starting here is read as an expression. */
  const inExpression = () =>
    expression.at(-1)! || (previous === ':' && EXPRESSION_KEYS.has(lastKey));

  /** At a `$literal` key's colon: keep the colon, replace the operand whole. */
  const replaceOperand = () => {
    KEY_COLON.lastIndex = index;
    const colon = KEY_COLON.exec(text)![0];
    out += `${colon}?`;
    index = endOfValue(text, index + colon.length);
    previous = '?';
  };

  while (index < text.length) {
    const char = text[index]!;

    if (char === '"' || char === "'") {
      const end = endOfString(text, index) + 1;
      const quoted = text.slice(index, end);
      const content = quoted.slice(1, -1);
      index = end;
      KEY_COLON.lastIndex = end;
      if (KEY_COLON.test(text)) {
        out += quoted;
        previous = char;
        lastKey = content;
        if (content === '$literal') replaceOperand();
      } else {
        out += inExpression() && FIELD_PATH.test(content) ? quoted : '?';
        previous = '?';
      }
      continue;
    }

    BARE_LITERAL_KEY.lastIndex = index;
    if (!/[\w$]/.test(previous) && BARE_LITERAL_KEY.test(text)) {
      out += '$literal';
      index += '$literal'.length;
      replaceOperand();
      continue;
    }

    BARE_KEY.lastIndex = index;
    const key = /[{,]/.test(previous) ? BARE_KEY.exec(text) : null;
    if (key) {
      out += key[0];
      index += key[0].length;
      lastKey = key[0];
      previous = key[0].at(-1)!;
      continue;
    }

    if (/[:[,(]/.test(previous)) {
      SCALAR.lastIndex = index;
      const end =
        char === '/'
          ? endOfRegex(index)
          : SCALAR.test(text)
            ? SCALAR.lastIndex
            : -1;
      if (end !== -1) {
        out += '?';
        index = end;
        previous = '?';
        continue;
      }
    }

    if (char === '{' || char === '[') expression.push(inExpression());
    else if ((char === '}' || char === ']') && expression.length > 1) {
      expression.pop();
    }
    out += char;
    if (!/\s/.test(char)) previous = char;
    index++;
  }
  return out;
}

/** Where the value starting at `start` ends: a string, a bracketed value, a call such as `ObjectId("…")`, or a bare token. */
function endOfValue(text: string, start: number): number {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    const char = text[index]!;
    if (char === '"' || char === "'") {
      index = endOfString(text, index);
      if (depth === 0) return index + 1;
    } else if (char === '{' || char === '[' || char === '(') {
      depth++;
    } else if (char === '}' || char === ']' || char === ')') {
      if (depth === 0) return trimEnd(text, start, index);
      if (--depth === 0) return index + 1;
    } else if (char === ',' && depth === 0) {
      return trimEnd(text, start, index);
    }
  }
  return text.length;
}

/**
 * Finds where the regex literal opening at an index ends, or -1. Literals whose
 * first class closes at the same `]` read the same text from there on, so that
 * part is read once and the whole query stays linear.
 */
function regexLiterals(text: string): (open: number) => number {
  const endAfterClass = new Map<number, number>();
  let classOpen = 0;
  let classClose = -1;

  return (open) => {
    const closes: number[] = [];
    let end = -1;
    for (let index = open + 1; index < text.length; index++) {
      const char = text[index];
      if (char === '\n') break;
      if (char === '\\') {
        if (text[++index] === '\n') break;
      } else if (char === '/') {
        REGEX_FLAGS.lastIndex = index + 1;
        if (index > open + 1 && REGEX_FLAGS.test(text)) {
          end = REGEX_FLAGS.lastIndex;
        }
        break;
      } else if (char === '[') {
        if (closes.length > 0) {
          index = endOfClass(text, index);
        } else {
          if (index < classOpen || index >= classClose) {
            classOpen = index;
            classClose = endOfClass(text, index);
          }
          index = classClose;
        }
        if (text[index] !== ']') break;
        const known = endAfterClass.get(index);
        if (known !== undefined) {
          end = known;
          break;
        }
        closes.push(index);
      }
    }
    for (const close of closes) endAfterClass.set(close, end);
    return end;
  };
}

/** The `]` closing a regex class, or where the line ends without one. */
function endOfClass(text: string, open: number): number {
  for (let index = open + 1; index < text.length; index++) {
    if (text[index] === '\\' && text[index + 1] !== '\n') index++;
    else if (text[index] === ']' || text[index] === '\n') return index;
  }
  return text.length;
}

function endOfString(text: string, open: number): number {
  for (let index = open + 1; index < text.length; index++) {
    if (text[index] === '\\') index++;
    else if (text[index] === text[open]) return index;
  }
  return text.length - 1;
}

/** `end`, moved back over whitespace that is not part of the value. */
function trimEnd(text: string, start: number, end: number): number {
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  return end;
}
