/**
 * Changing JSON as text. An edit replaces one stretch and leaves the rest as
 * written: parsing and serialising it would round a 64-bit id.
 */
import type { ValuePatternConfig } from './attribute-redacting-processor';

/**
 * A JSON string (its closing quote missing when the text was cut short),
 * bracket, or number/`true`/`false`/`null`.
 */
export const JSON_TOKEN =
  /"[^"\\]*(?:\\[\s\S][^"\\]*)*(?:"|\\?$)|[[\]{}]|[^\s"[\]{},:]+/g;
/** A JSON string up to its last whole escape. */
const STRING_CONTENT = /^"[^"\\]*(?:\\(?:u[\da-f]{4}|[^u])[^"\\]*)*/i;
const COLON_NEXT = /\s*:/y;

/** Whether the string that ends at `end` is a name: a colon follows it. */
export function isNameAt(json: string, end: number): boolean {
  COLON_NEXT.lastIndex = end;
  return COLON_NEXT.test(json);
}

/** Where each match of a pattern starts and ends. */
function matchRanges({ source, flags }: RegExp, text: string) {
  const everyMatch = new RegExp(source, `${flags.replace('g', '')}g`);
  return [...text.matchAll(everyMatch)]
    .filter(([match]) => match !== '')
    .map(({ 0: match, index }) => ({
      start: index,
      end: index + match.length,
    }));
}

/** Text to put in place of `json.slice(start, end)`. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

export function applyEdits(text: string, edits: Edit[]): string {
  let out = '';
  let copied = 0;
  for (const edit of edits) {
    out += text.slice(copied, edit.start) + edit.text;
    copied = edit.end;
  }
  return out + text.slice(copied);
}

/**
 * What an app's rule matches in `json` but not, at the same place and with the
 * same result, in a decoded name, string or number, where the value rules will
 * find it.
 */
export function syntaxMatches(
  rule: ValuePatternConfig,
  json: string,
  defaultReplacement: string,
): Edit[] {
  const { pattern } = rule;
  const ranges = matchRanges(pattern, json);
  const writesGroups =
    !rule.mask && (rule.replacement ?? defaultReplacement).includes('$');
  const unseen: { start: number; end: number }[] = [];
  const writtenFor = createWriter(rule, defaultReplacement);
  let next = 0;
  for (const { 0: token, index } of json.matchAll(JSON_TOKEN)) {
    if (next === ranges.length) break;
    // No value rule reads a bracket.
    if (/^[[\]{}]/.test(token)) continue;
    const quote = token.startsWith('"') ? 1 : 0;
    const start = index + quote;
    const end = index + token.length - quote;
    for (let at = ranges[next]; at && at.start < start; at = ranges[++next])
      unseen.push(at);
    if (!ranges[next] || ranges[next]!.start >= end) continue;
    const value = quote ? readJsonString(token) : token;
    // Each escape is longer than the one character it decodes to.
    const escapes = [
      ...json.slice(start, end).matchAll(/\\(?:u[\da-f]{4}|.)/gi),
    ].map(({ 0: escape, index: at }) => ({
      end: start + at + escape.length,
      extra: escape.length - 1,
    }));
    let passed = 0;
    let removed = 0;
    const decodedAt = (position: number): number => {
      for (; (escapes[passed]?.end ?? Infinity) <= position; passed++)
        removed += escapes[passed]?.extra ?? 0;
      return position - start - removed;
    };
    const seen = new Set(
      matchRanges(pattern, value ?? '').map(
        (match) => `${match.start}:${match.end}`,
      ),
    );
    for (let at = ranges[next]; at && at.start < end; at = ranges[++next]) {
      const from = decodedAt(at.start);
      const to = decodedAt(at.end);
      const isSeen =
        at.end <= end &&
        seen.has(`${from}:${to}`) &&
        // The same match may fill other groups where it can see less.
        (!writesGroups ||
          writtenFor(json, at.start, at.end) ===
            writtenFor(value ?? '', from, to));
      if (!isSeen) unseen.push(at);
    }
  }
  return [...unseen, ...ranges.slice(next)].map(({ start, end }) => ({
    start,
    end,
    text: writtenFor(json, start, end),
  }));
}

/** What a rule writes for its match from `start` to `end`. */
function createWriter(
  { pattern, mask, replacement }: ValuePatternConfig,
  defaultReplacement: string,
): (text: string, start: number, end: number) => string {
  if (mask) return (text, start, end) => mask(text.slice(start, end));
  const written = replacement ?? defaultReplacement;
  if (!written.includes('$')) return () => written;
  // `$1` and the like read the match in its place.
  const here = new RegExp(
    pattern.source,
    `${pattern.flags.replaceAll(/[gy]/g, '')}y`,
  );
  return (text, start) => {
    here.lastIndex = start;
    const match = here.exec(text);
    if (!match) return defaultReplacement;
    // Only what the rule takes out: a lookaround can capture, as `$'` can copy,
    // a secret beside the match that another rule hides.
    const captured = (group = ''): string =>
      match[0].includes(group) ? group : '';
    return written.replaceAll(
      /\$(?:([$&`'])|(\d\d?)|<([^>]*)>)/g,
      (token, sign?: string, digits?: string, name?: string) => {
        if (sign === '$') return '$';
        if (sign === '&') return match[0];
        if (sign) return '';
        if (name !== undefined)
          return match.groups ? captured(match.groups[name]) : token;
        // `$12` is group 1 and a `2` when there are fewer than 12.
        for (const group of [digits!, digits!.slice(0, 1)]) {
          if (Number(group) > 0 && Number(group) < match.length)
            return captured(match[Number(group)]) + digits!.slice(group.length);
        }
        return token;
      },
    );
  };
}

/**
 * Apply an app's `matches` to a payload, with the edits the other rules make to
 * its `values`. Both are found in the original text, so neither hides the names
 * and context the other reads. Where they overlap, all of it is replaced: a
 * match may take the part a token is known by, and a mask may show part of a
 * secret. What a rule writes goes in as it is, in a string, as a string or as a
 * member, whichever keeps the JSON valid.
 */
export function redactMatches(
  json: string,
  valid: boolean,
  matches: Edit[],
  values: Edit[],
  replacement: string,
): string {
  const quoted = (text: string) => JSON.stringify(text);
  const written = new Set(matches);
  const edits: Edit[] = [];
  for (const edit of [...matches, ...values].toSorted(
    (a, b) => a.start - b.start || b.end - a.end,
  )) {
    const last = edits.at(-1);
    if (!last || edit.start >= last.end) {
      edits.push(edit);
      continue;
    }
    const { start } = last;
    const end = Math.max(last.end, edit.end);
    // A whole name or value stays one.
    const isToken = [last, edit].some(
      (one) => !written.has(one) && one.start === start && one.end === end,
    );
    const merged = {
      start,
      end,
      text: isToken ? quoted(replacement) : replacement,
    };
    if (!isToken) written.add(merged);
    edits[edits.length - 1] = merged;
  }
  const plain = applyEdits(json, edits);
  if (!valid || isJson(plain)) return plain;
  const inString = (text: string) => quoted(text).slice(1, -1);
  const asMember = (text: string) => `${quoted(text)}:${quoted(text)}`;
  const encodings = encodingsAt(json, edits);
  for (const elsewhere of [String, inString, quoted, asMember]) {
    const encoded = applyEdits(
      json,
      edits.map((edit, at) => {
        if (!written.has(edit)) return edit;
        const { text } = edit;
        switch (encodings[at]) {
          case 'in string': {
            return {
              ...edit,
              text: isJson(`"${text}"`) ? text : inString(text),
            };
          }
          case 'name': {
            return { ...edit, text: quoted(text) };
          }
          case 'value': {
            return { ...edit, text: isJson(text) ? text : quoted(text) };
          }
          case 'member': {
            return {
              ...edit,
              text: text && isJson(`{${text}}`) ? text : asMember(text),
            };
          }
          default: {
            return { ...edit, text: elsewhere(text) };
          }
        }
      }),
    );
    if (isJson(encoded)) return encoded;
  }
  // It took part of the syntax, such as a comma: hide the payload.
  return quoted(replacement);
}

/** What each edit, in order, replaces: `undefined` when it is no whole part. */
function encodingsAt(json: string, edits: Edit[]) {
  const strings = json.matchAll(JSON_TOKEN);
  let start = 0;
  let end = 0;
  return edits.map((edit) => {
    while (end <= edit.start) {
      const next = strings.next().value;
      if (!next) break;
      start = next.index;
      end = start + next[0].length;
    }
    if (json[start] === '"' && start < edit.start && edit.end < end)
      return 'in string';
    const text = json.slice(edit.start, edit.end);
    if (isJson(text)) return isNameAt(json, edit.end) ? 'name' : 'value';
    return isJson(`{${text}}`) ? 'member' : undefined;
  });
}

/** What a JSON string token says, or `undefined` when it is not one. */
export function readJsonString(token: string): string | undefined {
  try {
    return String(JSON.parse(`${STRING_CONTENT.exec(token)?.[0] ?? '"'}"`));
  } catch {
    return undefined;
  }
}

export function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
