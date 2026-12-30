/**
 * Browser-safe string redaction. Duplicate of autotel's redact-values.ts.
 * Must NOT import from `autotel` (Node.js package).
 */

import {
  passesLuhn,
  redactSecretPairs,
  redactSecretParams,
} from './secret-text';

export type StringRedactor = (value: string) => string;

export type RedactorPreset = 'default' | 'strict' | 'pci-dss';

export interface ValuePatternConfig {
  name: string;
  pattern: RegExp;
  replacement?: string;
  /** Whether a match is what the pattern looks for (default: every match). */
  matches?: (match: string) => boolean;
}

export interface RedactorConfig {
  valuePatterns?: ValuePatternConfig[];
  /**
   * Names whose value is replaced where text writes them out:
   * `password=…`, `"apiKey": "…"`, `?access_token=…`.
   */
  keyPatterns?: RegExp[];
  replacement?: string;
}
const REDACTOR_PATTERNS = {
  // Bounded, so a long run without an address is not rescanned from every character.
  email:
    /\b[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,63}\b/gi,
  phone: /\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g,
  ssn: /\b\d{3}[-]?\d{2}[-]?\d{4}\b/g,
  // Not followed by another digit group, so a UUID's digit groups are not a card.
  // No lookbehind: Safari before 16.4 cannot parse one.
  creditCard: /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}(?!\w|-\w)/g,
  bearerToken: /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // A short one has letters and digits, so `Bearer token expired` stays readable.
  likelyBearerToken:
    /\bBearer\s+(?:[A-Za-z0-9._~+/=-]{8,}|(?=[A-Za-z0-9._~+/=-]*\d)(?=[A-Za-z0-9._~+/=-]*[a-z])[A-Za-z0-9._~+/=-]+)/gi,
  // A value in brackets or escaped quotes is left to redactSecretPairs, which finds its end.
  apiKeyInValue:
    /(?:api[_-]?key|api_secret)[=:]\s*(?:"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|(?![[{\\])[^\s"'&]+)/gi,
  // Inside a word (`keyJson.a.b`) the claims must start with `eyJ` too. Any
  // further parts are taken, since what comes first may be a word that looks
  // like a header. A header alone also matches, so a long run of them is not
  // rescanned from each `eyJ`; `hasTokenBody` leaves it as it is.
  jwt: /\beyJ[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*){2}(?:\.[A-Za-z0-9_-]+)*|eyJ[A-Za-z0-9_-]*(?:\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*)?/g,
  sensitiveKey:
    /(?:password|passwd|pwd|secret|token|api[_-]?key|credentials?|private[_-]?key|authorization)$|^auth$/i,
} as const;

const CREDIT_CARD: ValuePatternConfig = {
  name: 'creditCard',
  pattern: REDACTOR_PATTERNS.creditCard,
  matches: passesLuhn,
};

const hasTokenBody = (match: string): boolean => match.includes('.');

const DEFAULT_VALUE_PATTERNS: ValuePatternConfig[] = [
  // Tokens first: another pattern may match only part of one.
  { name: 'bearerToken', pattern: REDACTOR_PATTERNS.likelyBearerToken },
  {
    name: 'jwt',
    pattern: REDACTOR_PATTERNS.jwt,
    matches: hasTokenBody,
  },
  { name: 'email', pattern: REDACTOR_PATTERNS.email },
  { name: 'phone', pattern: REDACTOR_PATTERNS.phone },
  { name: 'ssn', pattern: REDACTOR_PATTERNS.ssn },
  CREDIT_CARD,
];

const REDACTOR_PRESETS = {
  default: {
    valuePatterns: DEFAULT_VALUE_PATTERNS,
    keyPatterns: [REDACTOR_PATTERNS.sensitiveKey],
    replacement: '[REDACTED]',
  },
  strict: {
    valuePatterns: [
      ...DEFAULT_VALUE_PATTERNS,
      { name: 'bearerToken', pattern: REDACTOR_PATTERNS.bearerToken },
      { name: 'apiKeyInValue', pattern: REDACTOR_PATTERNS.apiKeyInValue },
    ],
    keyPatterns: [REDACTOR_PATTERNS.sensitiveKey],
    replacement: '[REDACTED]',
  },
  'pci-dss': {
    valuePatterns: [CREDIT_CARD],
    replacement: '[REDACTED]',
  },
} satisfies Record<RedactorPreset, RedactorConfig>;

export function createStringRedactor(
  config: RedactorConfig | RedactorPreset,
): StringRedactor {
  const resolved: RedactorConfig =
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- discriminating the public `RedactorConfig | RedactorPreset` union the app passed: a preset name or a config
    typeof config === 'string' ? REDACTOR_PRESETS[config] : config;
  const valuePatterns: ValuePatternConfig[] = resolved.valuePatterns ?? [];
  const keyPatterns = resolved.keyPatterns ?? [];
  const defaultReplacement = resolved.replacement ?? '[REDACTED]';
  const isSecretName = (name: string): boolean =>
    keyPatterns.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(name);
    });

  return (value: string): string => {
    let result = value;
    for (const { pattern, replacement, matches } of valuePatterns) {
      pattern.lastIndex = 0;
      const replaceWith = replacement ?? defaultReplacement;
      result = matches
        ? result.replace(pattern, (match) =>
            matches(match) ? replaceWith : match,
          )
        : result.replace(pattern, replaceWith);
    }
    // After the patterns, so each of them sees a whole credential.
    return redactSecretPairs(
      redactSecretParams(result, isSecretName, defaultReplacement),
      isSecretName,
      defaultReplacement,
    );
  };
}
