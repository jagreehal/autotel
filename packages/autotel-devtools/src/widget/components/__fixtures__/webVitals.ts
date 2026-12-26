import type { LogData, SpanAttributes } from '../../types';

/** One `browser.web_vital` log record, as `autotel-web` sends it. */
export function makeVital(
  name: string,
  value: number,
  overrides: { id?: string; at?: number; attributes?: SpanAttributes } = {},
): LogData {
  const id = overrides.id ?? `${name}-${value}`;
  const timestamp = overrides.at ?? 1_760_000_000_000;
  return {
    id: `${id}:${timestamp}`,
    body: '',
    severityText: 'INFO',
    timestamp,
    attributes: {
      'event.name': 'browser.web_vital',
      'app.screen.name': '/checkout',
      'browser.web_vital.name': name,
      'browser.web_vital.value': value,
      'browser.web_vital.id': id,
      ...overrides.attributes,
    },
  };
}
