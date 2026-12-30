import type { AttributeRedactorConfig } from './attribute-redacting-processor';

/**
 * GenAI content: tool arguments, results and definitions, chat messages and
 * system instructions. JSON as text, or on a log record nested values under a
 * longer key.
 */
export const PAYLOAD_KEY =
  /^gen_ai\.(?:tool\.(?:call\.(?:arguments|result)|definitions)|(?:input|output)\.messages|system_instructions)(?:\.|$)/;

const DEFINITIONS = 'gen_ai.tool.definitions.';
/** Where a JSON Schema holds a value, unless it is an input of that name. */
const SCHEMA_VALUE =
  /(?<!\.properties)\.(?:default|const|enum|examples?)(?=\.|$)/;
/** The words around an input's name, and the name itself, which may be one. */
const SCHEMA_WORD =
  /\.properties(\.[^.]+)|\.(?:items|anyOf|oneOf|allOf)(?:\.\d+)?(?=\.|$)/g;

/**
 * The key to check for one in a tool definition. Under `properties` a name
 * describes an input, so `password.type` holds no secret. A value there, such
 * as `password.default`, reads as that input: `password`.
 */
function definitionKey(key: string): string | undefined {
  const start = key.indexOf('.properties.');
  if (start === -1) return key;
  const schema = key.slice(start);
  const value = SCHEMA_VALUE.exec(schema);
  if (!value) return undefined;
  const input = schema
    .slice(0, value.index)
    .replaceAll(SCHEMA_WORD, (_, name = '') => name);
  const rest = schema.slice(value.index + value[0].length);
  return `${DEFINITIONS.slice(0, -1)}${input}${rest}`;
}

/**
 * A key pattern matches the full attribute key or its last dot segment, so an
 * anchored name pattern (`^password$`) also catches `user.password` and
 * `http.request.header.authorization`. Only the last segment: `auth.method`
 * names metadata about auth, not a credential.
 */
function keyIsSensitive(key: string, keyPatterns: RegExp[]): boolean {
  const lastSegment = key.slice(key.lastIndexOf('.') + 1);
  return keyPatterns.some((pattern) => {
    pattern.lastIndex = 0;
    if (pattern.test(key)) return true;
    pattern.lastIndex = 0;
    return lastSegment !== key && pattern.test(lastSegment);
  });
}

/**
 * The longest path in a payload that key rules read. What lies deeper is
 * redacted unread, so deep JSON stays cheap and hides no secret.
 */
const MAX_PATH = 2000;

/** How many levels above a key in a payload are checked, so a long key stays cheap. */
const MAX_PARENTS = 32;

/**
 * Whether a key is secret, or on a payload one of the `parents` above it.
 * All of them count unless the caller has checked them on the way down.
 */
export type SecretKeyTest = (key: string, parents?: number) => boolean;

/**
 * A test for the keys that `keyPatterns` and `paths` mark as secret. Inside a
 * captured payload they match from any level: a rule for `customer.pin` cannot
 * know how deep in a message the customer is. `password.value` is secret there
 * too, being what `{"password":{"value":…}}` is once flattened.
 */
export function createSecretKeyTest({
  keyPatterns = [],
  paths: pathList = [],
}: Pick<AttributeRedactorConfig, 'keyPatterns' | 'paths'>): SecretKeyTest {
  if (keyPatterns.length === 0 && pathList.length === 0) return () => false;

  const paths = new Set(pathList);
  const matches = (key: string, patterns: RegExp[]): boolean =>
    paths.has(key) || keyIsSensitive(key, patterns);

  // These read from where a key starts, so each level is a new start.
  const anchored = keyPatterns.filter(({ source }) => /\^|\(\?</.test(source));
  // With a quantifier, one may name any number of levels.
  const isOpenEnded = anchored.some(({ source }) => /[*+{]/.test(source));
  const named = [...pathList, ...keyPatterns.map(({ source }) => source)];
  const levels = Math.max(
    isOpenEnded ? 100 : 32,
    ...named.map((rule) => rule.split('.').length),
  );

  /** Whether a rule names the field that ends at `end`, from any level above. */
  const isNamedField = (key: string, start: number, end: number): boolean => {
    let dot = end;
    for (let level = 0; level < levels; level++) {
      dot = key.lastIndexOf('.', dot - 1);
      if (dot < start) return false;
      if (matches(key.slice(dot + 1, end), anchored)) return true;
    }
    return isOpenEnded && key.lastIndexOf('.', dot - 1) >= start;
  };

  const isSecret: SecretKeyTest = (key, parents = Infinity) => {
    if (matches(key, keyPatterns)) return true;
    const payload = PAYLOAD_KEY.exec(key)?.[0].replace(/\.$/, '');
    if (payload === undefined) return false;
    if (key.length > MAX_PATH) return true;
    let end = key.length;
    for (let up = 0; up <= Math.min(parents, MAX_PARENTS); up++) {
      if (up > 0 && matches(key.slice(0, end), keyPatterns)) return true;
      if (isNamedField(key, payload.length, end)) return true;
      end = key.lastIndexOf('.', end - 1);
      if (end <= payload.length) return false;
    }
    return parents > MAX_PARENTS;
  };
  // A rule written for the attribute itself applies to its keys as they are.
  const fullKeyPatterns = keyPatterns.filter(({ source }) =>
    source.includes('gen_ai'),
  );
  return (key, parents) => {
    if (!key.startsWith(DEFINITIONS)) return isSecret(key, parents);
    if (matches(key, fullKeyPatterns)) return true;
    const described = definitionKey(key);
    if (described === undefined) return false;
    return isSecret(described, described === key ? parents : undefined);
  };
}
