/**
 * Attribute Redacting Processor
 *
 * Automatically redacts PII and sensitive data from span attributes before export.
 * This is critical for compliance (GDPR, PCI-DSS, HIPAA) and data security.
 *
 * @example Basic usage with preset
 * ```typescript
 * init({
 *   service: 'my-app',
 *   attributeRedactor: 'default'
 * })
 * ```
 *
 * @example Custom patterns
 * ```typescript
 * init({
 *   service: 'my-app',
 *   attributeRedactor: {
 *     keyPatterns: [/password/i, /secret/i],
 *     valuePatterns: [
 *       { name: 'customerId', pattern: /CUST-\d{8}/g, replacement: 'CUST-***' }
 *     ]
 *   }
 * })
 * ```
 */

import type {
  SpanProcessor,
  ReadableSpan,
  Span,
} from '@opentelemetry/sdk-trace';
import type { Context, AttributeValue, Attributes } from '@opentelemetry/api';
import {
  asBoolean,
  asNumber,
  asRecord,
  asString,
  isFunction,
  readProperty,
} from './values';
import {
  isMongoQueryText,
  scrubMongoQueryLiterals,
} from './mongo-query-literals';
import { createPayloadRedactor } from './payload-redaction';
import { privateKeyLines } from './private-key-lines';
import { createSecretKeyTest, PAYLOAD_KEY } from './secret-keys';
import {
  passesLuhn,
  redactSecretPairs,
  redactSecretParams,
} from './secret-text';

/**
 * Custom redactor function type. `attributes` is the whole attribute set of
 * the span being redacted, when there is one, for rules that depend on what
 * else the span says (which database a query ran against).
 */
export type AttributeRedactorFn = (
  key: string,
  value: AttributeValue,
  attributes?: Attributes,
) => AttributeValue;

/**
 * Built-in redactor preset names
 */
export type AttributeRedactorPreset = 'default' | 'strict' | 'pci-dss';

/**
 * Masker function type - receives the matched string and returns a masked version
 */
export type MaskFn = (match: string) => string;

/**
 * Value pattern configuration
 */
export interface ValuePatternConfig {
  /** Name for debugging/logging */
  name: string;
  /** Regex pattern to match in values */
  pattern: RegExp;
  /** Custom replacement (default: uses global replacement) */
  replacement?: string;
  /** Mask function for smart partial masking (overrides replacement) */
  mask?: MaskFn;
}

/**
 * Built-in PII pattern names
 */
export type BuiltinPatternName = keyof typeof builtinPatterns;

/**
 * Attribute redactor configuration
 */
export interface AttributeRedactorConfig {
  /**
   * Patterns to match against attribute keys (redacts entire value if key matches).
   * Each is tested against the full key and against its last dot segment, so
   * `/^password$/i` matches `password` and `user.password`.
   */
  keyPatterns?: RegExp[];

  /** Patterns to match against attribute values (redacts matched portion) */
  valuePatterns?: ValuePatternConfig[];

  /** Dot-notation paths to redact (e.g. 'user.password', 'payment.card') */
  paths?: string[];

  /** Built-in PII patterns to enable. `true` enables all, `false` disables all, array selects specific ones. */
  builtins?: boolean | BuiltinPatternName[];

  /** Custom RegExp patterns for string-level redaction */
  patterns?: RegExp[];

  /** Default replacement string (default: '[REDACTED]') */
  replacement?: string;

  /** Custom redactor function for full control */
  redactor?: AttributeRedactorFn;

  /**
   * Replace the literal values in MongoDB query text (`db.query.text`,
   * `db.statement` on a span whose `db.system` is `mongodb`) with `?`,
   * keeping its shape and field names. Prisma's MongoDB engine inlines every
   * value, so a lookup exports what it looked up and a write what it wrote;
   * no value pattern recognises a key hash or an amount. On in every preset.
   */
  mongoQueryLiterals?: boolean;

  /**
   * Replace every query parameter value in `url.full`, `url.query`,
   * `http.url` and `http.target` with `REDACTED`, keeping the names, as the
   * HTTP conventions recommend. Query strings carry account ids, emails and
   * signed tokens that no value pattern recognises. On in every preset.
   */
  urlQueryValues?: boolean;
}

/**
 * Processor options
 */
export interface AttributeRedactingProcessorOptions {
  redactor: AttributeRedactorConfig | AttributeRedactorPreset;
}

/**
 * A JWT. Joined to a word (`session_eyJ…`), its claims must start with `eyJ`
 * too. The header stops where another match could start, so no start position
 * rescans it. Any further parts are taken, since what comes first may be a word
 * that looks like a header.
 */
const JWT =
  /(?:\beyJ(?:(?!-eyJ)[\w-])*\.[\w-]*|eyJ(?:(?!eyJ)[\w-])*\.eyJ[\w-]*)\.[\w-]*(?:\.[\w-]+)*/g;

/**
 * Built-in patterns for detecting sensitive data
 */
export const REDACTOR_PATTERNS = {
  // Value patterns (match content in attribute values)
  email: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi,
  phone: /\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g,
  ssn: /\b\d{3}[-]?\d{2}[-]?\d{4}\b/g,
  creditCard: /(?<![\w-])\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}(?!\w|-\w)/g,
  bearerToken: /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // A value in brackets or escaped quotes is left to redactSecretPairs, which finds its end.
  apiKeyInValue:
    /(?:api[_-]?key|api_secret)[=:]\s*(?:"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|(?![[{\\])[^\s"'&]+)/gi,
  jwt: JWT,

  // Key patterns (match attribute names - redacts entire value)
  // Any key ending in a credential word: `newPassword`, `client_secret`,
  // `accessToken`, `x-api-key`. `auth` only whole, so `oauth.provider` stays.
  // Counters such as `totalTokens` and `input_tokens` end in `tokens` and are kept.
  sensitiveKey:
    /(?:password|passwd|pwd|secret|token|api[_-]?key|credentials?|private[_-]?key|authorization)$|^auth$/i,
  /** Bank details and date of birth: `iban`, `account_number`, `accountNumber`, `dob`. */
  personalKey:
    /^(iban|bic(_?swift)?|swift(_?(code|bic))?|sort_?code|routing_?number|(bank_?)?acc(oun)?t_?(number|no)|date_?of_?birth|birth_?date|dob)$/i,
} as const;

/** Masked first, in this order: another pattern may match only part of one. */
const MASK_FIRST = [
  'privateKey',
  'urlPassword',
  'bearer',
  'jwt',
  'apiKeys',
  'iban',
];
const maskRank = ({ name }: ValuePatternConfig): number => {
  const rank = MASK_FIRST.indexOf(name);
  return rank === -1 ? MASK_FIRST.length : rank;
};

/** Vendor token prefixes `apiKeys` recognises, longest first so `sk-ant-` wins over `sk-`. */
const API_KEY_PREFIX =
  /^(?:github_pat_|gh[pousr]_|npm_|sk-ant-|sk-proj-|[sr]k_(?:live|test)_|sk-|xox[abposr]-|AKIA|ASIA)/;

/**
 * Built-in PII detection patterns with smart masking.
 * Each builtin preserves just enough signal for debugging while scrubbing PII.
 * They run on every string attribute, so each must stay linear in the input length.
 */
export const builtinPatterns = {
  /** Credit card numbers → ****1111 (PCI DSS: last 4 allowed) */
  creditCard: {
    // Not inside a longer run of digits and hyphens, so a UUID's digit groups
    // (`00000000-0000-4000-8000-…`) are not read as a card.
    pattern: /(?<![\w-])\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\w|-\w)/g,
    // An order number or an all-digit id fails the checksum and stays readable.
    mask: (m: string) =>
      passesLuhn(m) ? `****${m.replaceAll(/[\s-]/g, '').slice(-4)}` : m,
  },
  /** Email addresses → a***@***.com */
  email: {
    // A match starts only where a run of local-part characters starts, so no
    // run is rescanned and an overlong local part masks whole. Letters-only
    // TLD, so pnpm store segments like `name@1.2.3` are not addresses.
    pattern:
      /(?<![\w.+-])[\w.+-]+@[\w-]{1,63}(?:\.[\w-]{1,63})*\.[a-zA-Z]{2,63}(?![a-zA-Z])/g,
    mask: (m: string) => {
      const at = m.indexOf('@');
      if (at < 1) return '***@***';
      const tld = m.slice(m.lastIndexOf('.'));
      return `${m[0]}***@***${tld}`;
    },
  },
  /** IPv4 addresses → ***.***.***.100 (last octet only) */
  ipv4: {
    pattern:
      /\b(?!0\.0\.0\.0\b)(?!127\.0\.0\.1\b)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g,
    mask: (m: string) => `***.***.***.${m.split('.').pop()}`,
  },
  /**
   * International / formatted phone numbers.
   *
   * Matches:
   * - `+33 1 23 45 67 89` -> `+33******89`
   * - `(415) 555-1234` -> `********34`
   * - `555-123-4567` / `555.123.4567` / `5551234567` -> `********67`
   *
   * Bare short digit runs like `12345678` are intentionally not matched.
   */
  phone: {
    pattern:
      /(?:\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}|\(\d{1,4}\)(?:[\s.-]?\d{2,4}){2,4}|\b\d{3}[-.]?\d{3}[-.]?\d{4}\b)/g,
    mask: (m: string) => {
      const digits = m.replaceAll(/[^\d]/g, '');
      const hasPlus = m.startsWith('+');
      if (hasPlus && digits.length > 4) {
        const ccMatch = m.match(/^\+\d{1,3}/);
        const cc = ccMatch ? ccMatch[0] : '+';
        return `${cc}******${digits.slice(-2)}`;
      }
      if (digits.length > 2) {
        return `${'*'.repeat(digits.length - 2)}${digits.slice(-2)}`;
      }
      return '***';
    },
  },
  /** JWT tokens → eyJ***.*** */
  jwt: {
    pattern: JWT,
    mask: () => 'eyJ***.***',
  },
  /** Bearer tokens → Bearer *** */
  bearer: {
    // A short one has letters and digits, so `Bearer token` stays readable.
    pattern:
      /\bBearer\s+(?:[\w\-.~+/]{8,}|(?=[\w\-.~+/]*\d)(?=[\w\-.~+/]*[a-z])[\w\-.~+/]+)=*/gi,
    mask: () => 'Bearer ***',
  },
  /**
   * Vendor API tokens under any key → their prefix: `ghp_***`, `sk-ant-***`,
   * `sk_live_***`, `xoxb-***`, `AKIA***`. GitHub, npm, Anthropic, OpenAI,
   * Stripe, Slack and AWS access key ids.
   */
  apiKeys: {
    pattern:
      /(?<![\w-])(?:(?:github_pat_|gh[pousr]_|sk-ant-|sk-proj-|[sr]k_(?:live|test)_|sk-|xox[abposr]-)[\w-]{16,}|npm_[A-Za-z0-9]{36}|(?:AKIA|ASIA)[A-Z0-9]{16})(?![\w-])/g,
    mask: (m: string) => `${API_KEY_PREFIX.exec(m)?.[0] ?? ''}***`,
  },
  /** A PEM private key block → its header, then `***`, to the END line or the end of a truncated value. */
  privateKey: {
    pattern:
      /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----(?:(?!-----END)[\s\S])*(?:-----END [A-Z ]{0,20}PRIVATE KEY-----)?/g,
    mask: (m: string) => `${m.slice(0, m.indexOf('-----', 5) + 5)}***`,
  },
  /** The password in a URL → `postgres://app:***@db`. */
  urlPassword: {
    // Starts only where a scheme run starts, so no run is rescanned.
    pattern: /(?<![\w+.-])[a-zA-Z][\w+.-]*:\/\/[^\s:/@]+:[^\s@/]+@/g,
    mask: (m: string) => {
      const colon = m.indexOf(':', m.indexOf('://') + 3);
      return `${m.slice(0, colon + 1)}***@`;
    },
  },
  /** IBAN → FR76****189 (country + check digits + last 3) */
  iban: {
    pattern:
      /\b[A-Z]{2}\d{2}[\s-]?[\dA-Z]{4}[\s-]?[\dA-Z]{4}[\s-]?[\dA-Z]{4}[\s-]?[\dA-Z]{0,4}[\s-]?[\dA-Z]{0,4}[\s-]?[\dA-Z]{0,4}\b/g,
    mask: (m: string) => {
      const clean = m.replaceAll(/[\s-]/g, '');
      return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
    },
  },
} as const;

function cloneRegex(re: RegExp): RegExp {
  return new RegExp(re.source, re.flags);
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- decodes a field of a redactor config that may have come from JSON (normalizeAttributeRedactorConfig's raw input)
function toRegExp(value: unknown): RegExp | undefined {
  if (value instanceof RegExp) return value;
  const literal = asString(value);
  if (literal !== undefined) return new RegExp(literal, 'g');
  // A regex that has been through JSON keeps its source and flags as fields.
  const source = asString(readProperty(value, 'source'));
  return source === undefined
    ? undefined
    : new RegExp(source, asString(readProperty(value, 'flags')) ?? 'g');
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- decodes a field of a redactor config that may have come from JSON (normalizeAttributeRedactorConfig's raw input)
function toRegExpArray(value: unknown): RegExp[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: RegExp[] = [];
  for (const item of value) {
    const re = toRegExp(item);
    if (re) out.push(re);
  }
  return out.length > 0 ? out : [];
}

/** By its pattern: an app may give a rule of its own a built-in name. */
function isBuiltin({ pattern }: ValuePatternConfig): boolean {
  return [
    ...Object.values(builtinPatterns).map((builtin) => builtin.pattern),
    REDACTOR_PATTERNS.ssn,
    REDACTOR_PATTERNS.apiKeyInValue,
  ].some(({ source }) => source === pattern.source);
}

function builtinToValuePattern(name: BuiltinPatternName): ValuePatternConfig {
  const b = builtinPatterns[name];
  return { name, pattern: cloneRegex(b.pattern), mask: b.mask };
}

/**
 * Default value patterns for the 'default' preset
 */
const DEFAULT_VALUE_PATTERNS: ValuePatternConfig[] = [
  builtinToValuePattern('apiKeys'),
  builtinToValuePattern('privateKey'),
  builtinToValuePattern('urlPassword'),
  builtinToValuePattern('bearer'),
  builtinToValuePattern('jwt'),
  builtinToValuePattern('email'),
  builtinToValuePattern('phone'),
  { name: 'ssn', pattern: REDACTOR_PATTERNS.ssn },
  builtinToValuePattern('creditCard'),
];

/**
 * Built-in redactor presets
 */
export const REDACTOR_PRESETS = {
  /**
   * Default preset - covers common PII patterns with smart masking
   * Detects: emails (a***@***.com), phone numbers, SSNs, credit cards (****1111),
   * Bearer tokens, JWTs, vendor tokens (ghp_***, sk-ant-***, AKIA***), PEM private keys, URL passwords
   * Redacts keys ending in password, secret, token, apiKey, credential(s) or
   * authorization (newPassword, client_secret, accessToken), `auth`, plus
   * bank details (iban, bic, account number, sort code) and date of birth
   */
  default: {
    keyPatterns: [
      REDACTOR_PATTERNS.sensitiveKey,
      REDACTOR_PATTERNS.personalKey,
    ],
    valuePatterns: DEFAULT_VALUE_PATTERNS,
    builtins: true,
    replacement: '[REDACTED]',
    mongoQueryLiterals: true,
    urlQueryValues: true,
  },

  /**
   * Strict preset - more aggressive redaction for high-security environments
   * Includes everything in default plus: IBANs, API keys in values
   */
  strict: {
    keyPatterns: [
      REDACTOR_PATTERNS.sensitiveKey,
      REDACTOR_PATTERNS.personalKey,
      /bearer/i,
      /jwt/i,
    ],
    valuePatterns: [
      ...DEFAULT_VALUE_PATTERNS,
      builtinToValuePattern('iban'),
      { name: 'apiKeyInValue', pattern: REDACTOR_PATTERNS.apiKeyInValue },
    ],
    builtins: true,
    replacement: '[REDACTED]',
    mongoQueryLiterals: true,
    urlQueryValues: true,
  },

  /**
   * PCI-DSS preset - focused on payment card industry compliance
   * Redacts: credit card numbers (****1111), CVV-like patterns, card-related keys
   */
  'pci-dss': {
    keyPatterns: [/card/i, /cvv/i, /cvc/i, /pan/i, /expir/i, /ccn/i],
    valuePatterns: [builtinToValuePattern('creditCard')],
    builtins: ['creditCard'],
    replacement: '[REDACTED]',
    mongoQueryLiterals: true,
    urlQueryValues: true,
  },
} satisfies Record<AttributeRedactorPreset, AttributeRedactorConfig>;

/**
 * Normalize redactor config that may have been deserialized from JSON/YAML.
 * Converts regex-like values back to RegExp instances.
 */
export function normalizeAttributeRedactorConfig(
  raw: AttributeRedactorConfig | AttributeRedactorPreset | unknown,
): AttributeRedactorConfig | AttributeRedactorPreset | undefined {
  if (raw === undefined || raw === null) return undefined;
  const presetName = asString(raw);
  if (presetName !== undefined) {
    // SAFETY: a string config names one of the built-in presets; resolving it
    // below returns undefined when the name is not one of them.
    return presetName as AttributeRedactorPreset;
  }
  const record = asRecord(raw);
  if (!record) return undefined;

  const config: AttributeRedactorConfig = {};

  if (Array.isArray(record.paths)) {
    config.paths = record.paths.filter(
      (value): value is string => asString(value) !== undefined,
    );
  }

  const replacement = asString(record.replacement);
  if (replacement !== undefined) config.replacement = replacement;

  const builtins = asBoolean(record.builtins);
  if (builtins !== undefined) {
    config.builtins = builtins;
  } else if (Array.isArray(record.builtins)) {
    config.builtins = record.builtins.filter(
      (name): name is BuiltinPatternName => asString(name) !== undefined,
    );
  }

  const urlQueryValues = asBoolean(record.urlQueryValues);
  if (urlQueryValues !== undefined) config.urlQueryValues = urlQueryValues;

  const mongoQueryLiterals = asBoolean(record.mongoQueryLiterals);
  if (mongoQueryLiterals !== undefined) {
    config.mongoQueryLiterals = mongoQueryLiterals;
  }

  if (isFunction(record.redactor)) {
    // SAFETY: the guard above established `redactor` is callable.
    config.redactor = record.redactor as AttributeRedactorFn;
  }

  const keyPatterns = toRegExpArray(record.keyPatterns);
  if (keyPatterns) config.keyPatterns = keyPatterns;

  const patterns = toRegExpArray(record.patterns);
  if (patterns) config.patterns = patterns;

  if (Array.isArray(record.valuePatterns)) {
    const valuePatterns: ValuePatternConfig[] = [];
    for (const entry of record.valuePatterns) {
      const item = asRecord(entry);
      const name = asString(item?.name);
      const pattern = toRegExp(item?.pattern);
      if (!item || name === undefined || !pattern) continue;
      valuePatterns.push({
        name,
        pattern,
        replacement: asString(item.replacement),
        // SAFETY: the probe on this line is what establishes the mask is callable.
        mask: isFunction(item.mask) ? (item.mask as MaskFn) : undefined,
      });
    }
    config.valuePatterns = valuePatterns;
  }

  return config;
}

/** A preset name rather than a config object: the only string the union holds. */
function isPresetName(
  config: AttributeRedactorConfig | AttributeRedactorPreset,
): config is AttributeRedactorPreset {
  return asString(config) !== undefined;
}

/**
 * Resolve config to a normalized form
 */
function resolveConfig(
  config: AttributeRedactorConfig | AttributeRedactorPreset,
): AttributeRedactorConfig {
  const normalized = normalizeAttributeRedactorConfig(config);
  if (!normalized) {
    throw new Error('Invalid attribute redactor config');
  }

  if (isPresetName(normalized)) {
    const preset = REDACTOR_PRESETS[normalized];
    if (!preset) {
      throw new Error(
        `Unknown attribute redactor preset: "${normalized}". ` +
          `Available presets: ${Object.keys(REDACTOR_PRESETS).join(', ')}`,
      );
    }
    return preset;
  }

  const resolvedConfig: AttributeRedactorConfig = {
    ...normalized,
    keyPatterns: normalized.keyPatterns
      ? [...normalized.keyPatterns]
      : undefined,
    valuePatterns: normalized.valuePatterns
      ? [...normalized.valuePatterns]
      : undefined,
    paths: normalized.paths ? [...normalized.paths] : undefined,
    patterns: normalized.patterns ? [...normalized.patterns] : undefined,
  };

  // Merge built-in patterns if enabled
  if (resolvedConfig.builtins !== false) {
    // SAFETY: the keys of the builtin table are its own pattern names.
    const builtinNames = Array.isArray(resolvedConfig.builtins)
      ? resolvedConfig.builtins
      : (Object.keys(builtinPatterns) as BuiltinPatternName[]);
    const builtinValuePatterns = builtinNames
      .filter((name) => name in builtinPatterns)
      .map((name) => builtinToValuePattern(name));

    resolvedConfig.valuePatterns = [
      ...(resolvedConfig.valuePatterns ?? []),
      ...builtinValuePatterns,
    ];
  }

  return resolvedConfig;
}

/**
 * Create a redactor function from config
 */
function createRedactorFromConfig(
  config: AttributeRedactorConfig,
): AttributeRedactorFn {
  // If custom redactor provided, use it directly
  if (config.redactor) {
    return config.redactor;
  }

  const valuePatterns = config.valuePatterns ?? [];
  const isSecretKey = createSecretKeyTest(config);
  const customPatterns = config.patterns ?? [];
  const defaultReplacement = config.replacement ?? '[REDACTED]';

  // Build masker list from valuePatterns that have mask functions. The sort is
  // stable, so those without a rank keep their order.
  const maskers: [RegExp, MaskFn][] = valuePatterns
    .filter((vp) => vp.mask)
    .toSorted((a, b) => maskRank(a) - maskRank(b))
    .map((vp) => [cloneRegex(vp.pattern), vp.mask!]);

  const redactValues = (key: string, text: string): string => {
    const masked = redactStringValue(
      text,
      valuePatterns,
      isTraceId(key, text) ? [] : maskers,
      customPatterns,
      defaultReplacement,
    );
    // After the patterns, so each of them sees a whole credential.
    return config.urlQueryValues && URL_KEYS.has(key)
      ? masked
      : redactSecretParams(masked, isSecretKey, defaultReplacement);
  };
  const redactProse = (text: string, key = ''): string =>
    redactSecretPairs(redactValues(key, text), isSecretKey, defaultReplacement);

  const hidesPrivateKeys = valuePatterns.some(
    ({ pattern }) =>
      pattern.source === builtinPatterns.privateKey.pattern.source,
  );
  const redactPayload = createPayloadRedactor({
    isSecret: isSecretKey,
    redactValue: (text) => redactValues('', text),
    redactProse,
    appPatterns: [
      ...valuePatterns.filter((rule) => !isBuiltin(rule)),
      ...customPatterns.map((pattern) => ({ name: 'custom', pattern })),
    ],
    hidesPrivateKeys,
    replacement: defaultReplacement,
  });

  const redactText = (key: string, text: string, maxBytes?: number): string => {
    if (PAYLOAD_KEY.test(key)) return redactPayload(key, text, maxBytes);
    return FREE_TEXT_KEY.test(key)
      ? redactProse(text, key)
      : redactValues(key, text);
  };

  return (
    key: string,
    original: AttributeValue,
    attributes?: Attributes,
  ): AttributeValue => {
    let value =
      config.mongoQueryLiterals && isMongoQueryText(key, original, attributes)
        ? scrubMongoQueryLiterals(String(original))
        : original;
    const urlText = asString(value);
    if (config.urlQueryValues && urlText !== undefined && URL_KEYS.has(key)) {
      value = redactQueryValues(urlText, key === 'url.query');
    }

    // Key-pattern and path-based redaction only applies to string values.
    // Numbers, booleans and other non-string attributes are not credentials;
    // replacing them with the string '[REDACTED]' silently changes their
    // type and corrupts downstream consumers (LLM token counters etc.).
    // String arrays count too: semconv headers (`http.request.header.*`) are
    // string[], and each element is replaced so the type survives.
    const text = asString(value);
    const isStringArray =
      Array.isArray(value) &&
      value.every((item) => asString(item) !== undefined);
    if ((text !== undefined || isStringArray) && isSecretKey(key)) {
      return Array.isArray(value)
        ? value.map(() => defaultReplacement)
        : defaultReplacement;
    }

    // Inside a captured payload a number under a secret name is one too, as it
    // is when the payload is JSON.
    if (PAYLOAD_KEY.test(key) && isSecretKey(key)) {
      if (asNumber(value) !== undefined) return defaultReplacement;
      if (Array.isArray(value)) return value.map(() => defaultReplacement);
    }

    if (text !== undefined) {
      // autotel-genai records the cap an app sets for its content.
      return redactText(key, text, asNumber(attributes?.[`${key}.max_size`]));
    }
    if (!Array.isArray(value)) return value;
    const array = { end: Infinity };
    const strings = value.flatMap((item, at) => {
      const itemText = asString(item);
      return itemText === undefined ? [] : [{ at, text: itemText, array }];
    });
    const keyLines = hidesPrivateKeys ? privateKeyLines(strings) : new Set();
    // SAFETY: redacting each element of an attribute array yields an array of
    // the same kind; redactText returns a string for a string.
    return value.map((item, at) => {
      const itemText = asString(item);
      if (itemText === undefined) return item;
      return keyLines.has(at) ? defaultReplacement : redactText(key, itemText);
    }) as AttributeValue;
  };
}

const URL_KEYS = new Set(['url.full', 'url.query', 'http.url', 'http.target']);

/**
 * Where a secret is written as `password=…` inside prose: an error's message
 * and stack, a span's status message, and a string with no key (a log body).
 * Not every attribute: `token = $1` in a query is the query's own shape.
 */
const FREE_TEXT_KEY = /^$|(?:message|stack(?:_?trace)?)$/i;

/** A trace or span id: an all-digit one can pass for a card number. */
function isTraceId(key: string, value: string): boolean {
  return (
    /(?:^|\.)(?:trace|span|parent_?span)_?id$/i.test(key) &&
    /^(?:[\da-f]{16}|[\da-f]{32})$/i.test(value)
  );
}

/**
 * `text` with each query (and fragment) parameter's value replaced by
 * `REDACTED`. `text` is a URL or target unless `queryOnly`, when it is the
 * query string itself.
 */
function redactQueryValues(text: string, queryOnly: boolean): string {
  if (queryOnly) return redactPairs(text);
  const hash = text.indexOf('#');
  const path = hash === -1 ? text : text.slice(0, hash);
  const fragment = hash === -1 ? '' : `#${redactPairs(text.slice(hash + 1))}`;
  const query = path.indexOf('?');
  return (
    (query === -1
      ? path
      : path.slice(0, query + 1) + redactPairs(path.slice(query + 1))) +
    fragment
  );
}

/** `a=1&b` as `a=REDACTED&b`: a name without `=` has no value to replace. */
function redactPairs(pairs: string): string {
  return pairs
    .split('&')
    .map((pair) => {
      const equals = pair.indexOf('=');
      return equals === -1 ? pair : `${pair.slice(0, equals + 1)}REDACTED`;
    })
    .join('&');
}

/**
 * Apply three-tier redaction strategy to a string
 * 1. Masker-based: built-in patterns with smart partial masking
 * 2. Pattern-based: custom RegExp patterns replaced with replacement
 */
function redactStringValue(
  value: string,
  patterns: ValuePatternConfig[],
  maskers: [RegExp, MaskFn][],
  customPatterns: RegExp[],
  defaultReplacement: string,
): string {
  let result = value;

  // Tier 1: Apply maskers (smart partial masking)
  for (const [pattern, mask] of maskers) {
    pattern.lastIndex = 0;
    result = result.replace(pattern, mask);
  }

  // Tier 2: Apply value patterns without mask (full replacement)
  for (const { pattern, replacement, mask } of patterns) {
    if (mask) continue; // Already handled by maskers
    pattern.lastIndex = 0;
    result = result.replaceAll(pattern, replacement ?? defaultReplacement);
  }

  // Tier 3: Apply custom patterns
  for (const pattern of customPatterns) {
    pattern.lastIndex = 0;
    result = result.replaceAll(pattern, defaultReplacement);
  }

  return result;
}

/**
 * Create a proxy wrapper around ReadableSpan with redacted attributes
 *
 * Since ReadableSpan.attributes is readonly, we use a Proxy to intercept
 * attribute access and return the redacted version.
 */
function createRedactedSpan(
  span: ReadableSpan,
  redactor: AttributeRedactorFn,
): ReadableSpan {
  // A value the redactor cannot read is hidden, as it is for log records.
  const redactValue: AttributeRedactorFn = (key, value, attributes) => {
    try {
      return redactor(key, value, attributes);
    } catch {
      return '[REDACTED]';
    }
  };
  const redact = (
    attributes: Attributes | undefined,
  ): Attributes | undefined => {
    if (!attributes) return attributes;
    const redacted: Attributes = {};
    for (const [key, value] of Object.entries(attributes)) {
      if (value !== undefined) {
        redacted[key] = redactValue(key, value, attributes);
      }
    }
    return redacted;
  };

  // Pre-compute (cached for efficiency). Events and links carry attributes
  // too, such as the fields the request logger copies onto `log.emit.manual`.
  const redactedAttributes = redact(span.attributes);
  const redactedEvents = span.events.map((event) => ({
    ...event,
    attributes: redact(event.attributes),
  }));
  const redactedLinks = span.links.map((link) => ({
    ...link,
    attributes: redact(link.attributes),
  }));

  // A failed span's status message is the error's message.
  const status =
    span.status.message === undefined
      ? span.status
      : {
          ...span.status,
          message: String(redactValue('status.message', span.status.message)),
        };

  // Return a proxy that intercepts attribute access
  return new Proxy(span, {
    get(target, prop) {
      if (prop === 'attributes') return redactedAttributes;
      if (prop === 'events') return redactedEvents;
      if (prop === 'links') return redactedLinks;
      if (prop === 'status') return status;
      // For all other properties, delegate to the original span
      // A proxy get trap forwards whatever key it was asked for, which is what
      // Reflect.get exists for; the value is never read as a particular type.
      // oxlint-disable-next-line anti-slop/no-reflect-get -- proxy get trap forwarding an arbitrary property key to its target
      const value = Reflect.get(target, prop);
      // Bind methods to the original target
      return isFunction(value) ? value.bind(target) : value;
    },
  });
}

/**
 * Create an attribute redactor function from a config or preset.
 *
 * This is useful when you need to apply the same redaction logic
 * outside of the span processor pipeline (e.g., for canonical log lines).
 *
 * @example
 * ```typescript
 * const redactor = createAttributeRedactor('default');
 * const redactedValue = redactor('user.password', 'secret123');
 * // redactedValue === '[REDACTED]'
 * ```
 */
export function createAttributeRedactor(
  config: AttributeRedactorConfig | AttributeRedactorPreset,
): AttributeRedactorFn {
  return createRedactorFromConfig(resolveConfig(config));
}

/**
 * Whether a config's explicit rules (key patterns and paths) mark a key as
 * sensitive, for redacting a whole object under it. Only explicit rules: what
 * a custom `redactor` returns cannot say whether it singled a key out (it may
 * echo the key, prefix every value, or anything else). Alongside a custom
 * `redactor`, declare `keyPatterns` or `paths` for the keys whose whole value
 * must be redacted; otherwise each leaf reaches it under its dotted key.
 */
export function createSensitiveKeyTest(
  config: AttributeRedactorConfig | AttributeRedactorPreset,
): (key: string) => boolean {
  const resolved = resolveConfig(config);
  const isSecretKey = createSecretKeyTest(resolved);
  return (key) => key !== '' && isSecretKey(key);
}

/**
 * Span processor that redacts sensitive data from span attributes.
 *
 * Redaction happens in onEnd() when all attributes are finalized.
 * Uses a Proxy wrapper to intercept attribute access since ReadableSpan
 * attributes are readonly.
 *
 * Common use cases:
 * - PII compliance (GDPR, CCPA)
 * - PCI-DSS compliance for payment data
 * - Preventing secrets from leaking to observability backends
 */
export class AttributeRedactingProcessor implements SpanProcessor {
  private readonly wrappedProcessor: SpanProcessor;
  private readonly redactor: AttributeRedactorFn;

  constructor(
    wrappedProcessor: SpanProcessor,
    options: AttributeRedactingProcessorOptions,
  ) {
    this.wrappedProcessor = wrappedProcessor;
    const config = resolveConfig(options.redactor);
    this.redactor = createRedactorFromConfig(config);
  }

  /**
   * Pass through onStart unchanged - attributes aren't finalized yet
   */
  onStart(span: Span, parentContext: Context): void {
    this.wrappedProcessor.onStart(span, parentContext);
  }

  /** Forwarded, so a wrapped processor can write to the span as it ends. */
  onEnding(span: Span): void {
    this.wrappedProcessor.onEnding?.(span);
  }

  /**
   * Redact attributes and forward to wrapped processor
   */
  onEnd(span: ReadableSpan): void {
    this.wrappedProcessor.onEnd(createRedactedSpan(span, this.redactor));
  }

  forceFlush(): Promise<void> {
    return this.wrappedProcessor.forceFlush();
  }

  shutdown(): Promise<void> {
    return this.wrappedProcessor.shutdown();
  }
}

/**
 * Export createRedactedSpan for advanced users who want to use it directly
 */
export { createRedactedSpan };
