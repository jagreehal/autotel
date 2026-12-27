/**
 * An identifier, however the dialect quotes one. postgres and sqlite use
 * double quotes, mysql uses backticks, and an unquoted name is legal in all of
 * them. A leading `schema.` is dropped so the same table groups under one name
 * whether or not the statement qualified it.
 */
const IDENTIFIER =
  '(?:"(?:[^"]+"\\.")?(?<dquoted>[^"]+)"|`(?:[^`]+`\\.`)?(?<backticked>[^`]+)`|(?:[A-Za-z_][\\w$]*\\.)?(?<bare>[A-Za-z_][\\w$]*))';

function tablePattern(prefix: string): RegExp {
  return new RegExp(String.raw`\b${prefix}\s+${IDENTIFIER}`, 'iu');
}

const TABLE_PATTERNS = [
  tablePattern(String.raw`insert\s+into`),
  tablePattern(String.raw`update(?:\s+only)?`),
  tablePattern(String.raw`delete\s+from(?:\s+only)?`),
  tablePattern(String.raw`from(?:\s+only)?`),
];

/**
 * The table a statement is aimed at, for `db.collection.name`. This is a
 * deliberately shallow read of the SQL: it names the first table the statement
 * touches so spans can be grouped by table, and gives up rather than guessing
 * on anything it does not recognise. A join reports the driving table, and a
 * statement it cannot parse reports nothing.
 */
export function extractTableName(queryText: string): string | undefined {
  for (const pattern of TABLE_PATTERNS) {
    const groups = pattern.exec(queryText)?.groups;
    const name = groups?.dquoted ?? groups?.backticked ?? groups?.bare;

    if (name !== undefined) {
      return name;
    }
  }

  return undefined;
}

export function sanitizeQueryText(
  queryText: string,
  maxLength: number,
): string {
  if (queryText.length <= maxLength) {
    return queryText;
  }

  return `${queryText.slice(0, Math.max(0, maxLength))}...`;
}

export function extractOperation(queryText: string): string | undefined {
  const trimmed = queryText.trimStart();
  const match = /^(?<operation>\w+)/u.exec(trimmed);
  return match?.groups?.operation?.toUpperCase();
}
