import type { Attributes } from '@opentelemetry/api';
import {
  SEMATTRS_DB_QUERY_TEXT,
  SEMATTRS_GCP_BIGQUERY_QUERY_HASH,
} from '../common/constants';
import type { BigQueryInstrumentationConfig } from './config';

/**
 * Creates a simple hash of a string for query identification without exposing text.
 */
function hashQuery(query: string): string {
  let hash = 0;
  for (let i = 0; i < query.length; i++) {
    const char = query.codePointAt(i) ?? 0;
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36);
}

/**
 * What a table name or a literal is not looked for in: comments, and strings in
 * every form BigQuery has. A quoted name is matched too, so that a quote in it
 * starts no string. One that is never closed goes on to the end.
 */
const COMMENT_OR_QUOTED =
  /(?<comment>--[^\r\n]*|#[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<name>`(?:[^`\\]|\\[\s\S])*(?:`|\\?$))|(?<quote>'''|"""|'|")(?:\\[\s\S]|(?!\k<quote>)[^\\])*(?:\k<quote>|\\?$)/gu;

const PLAIN_NAME = /^`(?!.*(?:--|\/\*))[^`'"#\\\n]*`$/u;

/** Numbers (but not `table_123`), booleans and NULL. */
const BARE_LITERALS =
  /\b(?:0x[\da-f]+|\d+\.?\d*(?:e[+-]?\d+)?|true|false|null)\b/giu;

/** A quoted name, or a FROM that names no table: `EXTRACT(DAY FROM a)`, `a IS DISTINCT FROM b`. */
const OTHER_FROM =
  /`[^`]*`|\bEXTRACT\s*\(\s*\w+(?:\s*\(\s*\w+\s*\))?\s+FROM\b|(?<!\.\s*)\bDISTINCT\s+FROM\b/giu;

/** A query without its comments and what its strings say. */
function withoutStrings(query: string): string {
  return query.replaceAll(COMMENT_OR_QUOTED, (text) => {
    // A name with anything else in it may be a stray backtick before a string.
    if (text.startsWith('`')) return PLAIN_NAME.test(text) ? text : '`?`';
    const quote = text[0];
    return quote === "'" || quote === '"' ? `${quote}?${quote}` : ' ';
  });
}

/**
 * Extracts the operation type (SELECT, INSERT, etc.) from SQL query.
 */
export function extractOperationType(query: string): string | undefined {
  const trimmed = withoutStrings(query).trimStart();
  const match = /^(?<op>\w+)/iu.exec(trimmed);
  return match?.groups?.op?.toUpperCase();
}

/**
 * Creates a low-cardinality summary of a query.
 * Example: "SELECT FROM users WHERE..." or "INSERT INTO orders"
 */
export function createQuerySummary(queryText: string): string {
  const query = withoutStrings(queryText).replaceAll(OTHER_FROM, (text) =>
    // A quoted name is a table's, unless a FROM can be part of it.
    /^`\S*`$/u.test(text) ? text : text.startsWith('`') ? '`?`' : '',
  );
  const operation = extractOperationType(query);
  if (!operation) {
    return 'UNKNOWN';
  }

  // For SELECT/INSERT/UPDATE/DELETE, try to extract table name
  const patterns = new Map([
    ['SELECT', /(?<![\w@.])FROM\s+(?<table>[\w.]+)/iu],
    ['INSERT', /(?<![\w@.])INTO\s+(?<table>[\w.]+)/iu],
    ['UPDATE', /UPDATE\s+(?<table>[\w.]+)/iu],
    ['DELETE', /(?<![\w@.])FROM\s+(?<table>[\w.]+)/iu],
  ]);

  const pattern = patterns.get(operation);
  if (pattern) {
    const match = pattern.exec(query);
    const table = match?.groups?.table;
    if (table) {
      return `${operation} ${table}`;
    }
  }

  return operation;
}

/**
 * Sanitizes a query by replacing literal values with ? placeholders.
 * Handles strings, numbers, and dates.
 */
function sanitizeQuery(query: string): string {
  // A quoted name stays, unless a space in it says that it may be a stray
  // backtick before something else.
  return withoutStrings(query).replaceAll(/`[^`]*`|[^`]+/gu, (part) =>
    /^`\S*`$/u.test(part) ? part : part.replaceAll(BARE_LITERALS, '?'),
  );
}

/**
 * Truncates text to max length with ellipsis.
 */
function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
}

/** What a span says of its query, as much as the config allows. */
export function queryAttributes(
  queryText: string,
  config: BigQueryInstrumentationConfig,
): Attributes {
  const attributes: Attributes = {};
  const limit = config.maxQueryTextLength || 1000;
  if (config.captureQueryText === 'raw')
    attributes[SEMATTRS_DB_QUERY_TEXT] = truncateText(queryText, limit);
  if (config.captureQueryText === 'sanitized')
    attributes[SEMATTRS_DB_QUERY_TEXT] = truncateText(
      sanitizeQuery(queryText),
      limit,
    );
  if (config.includeQueryHash !== false)
    attributes[SEMATTRS_GCP_BIGQUERY_QUERY_HASH] = hashQuery(queryText);
  return attributes;
}
