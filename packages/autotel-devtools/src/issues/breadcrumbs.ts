// The steps before an error, as `autotel-web` records them on the span that
// failed: a JSON array in `exception.breadcrumbs`.

import type { AttributeValue } from '../widget/types';
import {
  asObject,
  numberField,
  stringField,
} from '../widget/utils/json-fields';

export interface Breadcrumb {
  /** Epoch ms. */
  timestamp: number;
  message: string;
  category?: string;
}

/** Oldest first. Anything that is not a breadcrumb array reads as no trail. */
export function parseBreadcrumbs(
  raw: AttributeValue | undefined,
): Breadcrumb[] {
  let entries;
  try {
    entries = JSON.parse(String(raw));
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  const trail: Breadcrumb[] = [];
  for (const entry of entries) {
    const fields = asObject(entry) ?? {};
    const timestamp = numberField(fields, 'timestamp');
    const message = stringField(fields, 'message');
    if (timestamp === undefined || message === undefined) continue;
    trail.push({
      timestamp,
      message,
      category: stringField(fields, 'category'),
    });
  }
  return trail;
}
