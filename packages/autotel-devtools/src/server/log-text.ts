import { asString } from '../widget/attrs';
import type { LogData } from './types';

/**
 * A log record as one line. OpenTelemetry events (`browser.web_vital`,
 * `session.start`) usually carry a name and no body, so the name stands in:
 * an empty line says nothing about what happened. Browser-safe.
 */
export function logText(log: Pick<LogData, 'body' | 'attributes'>): string {
  if (log.body) return asString(log.body) ?? JSON.stringify(log.body);
  return String(log.attributes?.['event.name'] ?? '');
}
