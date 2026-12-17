/**
 * Query strings and fragments are where URLs carry tokens: reset links, signed
 * URLs, OAuth codes, session ids. Telemetry keeps origin and path, which name
 * the endpoint, and drops the rest unless an app opts in with
 * `captureUrlQuery`.
 */
import type { Attributes } from '@opentelemetry/api';
import type { ReadableSpan, SpanProcessor } from '@opentelemetry/sdk-trace';

const REDACTED = '[REDACTED]';
// A fixed base parses relative and protocol-relative URLs without depending
// on the current page.
const BASE = 'https://autotel.invalid';

export interface UrlPrivacyConfig {
  /**
   * Keep query strings and fragments in URL attributes (`url.full`,
   * `http.url`, `http.target`, `http.referrer`) and, in full mode, in URLs
   * inside exception messages and stack traces. Off by default: those are
   * where URLs carry tokens, so spans keep origin and path, `url.query` and
   * `url.fragment` are dropped, and credentials never leave.
   * @default false
   */
  captureUrlQuery?: boolean;
}

/** Attributes whose whole value is a URL. */
const URL_KEYS = new Set([
  'url.full',
  'http.url',
  'http.target',
  'http.referrer',
  'browser.document.url.full',
]);
/** Attributes that hold nothing but the parts being removed. */
const QUERY_KEYS = ['url.query', 'url.fragment'];

/**
 * Origin and path of `value`, without credentials, query or fragment. A
 * relative URL stays relative. Anything but http(s) is redacted whole: a
 * `data:` URL is its content.
 */
export function stripUrl(value: string): string {
  let url: URL;
  let absolute = true;
  try {
    url = new URL(value);
  } catch {
    absolute = false;
    try {
      url = new URL(value, BASE);
    } catch {
      return REDACTED;
    }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return REDACTED;
  const origin = absolute || url.origin !== BASE ? url.origin : '';
  return origin + url.pathname;
}

// Runs to whitespace or a quote: a query string can hold parentheses.
const URL_IN_TEXT = /https?:\/\/[^\s"'<>`]+/gi;
// A stack frame appends `:line:column` to the script URL, and Chromium wraps
// the location in parentheses.
const FRAME_LOCATION = /:\d+:\d+\)?$/;
const TRAILING_PUNCTUATION = /[).,;]*$/;

/** Every http(s) URL in `text` reduced to origin and path, frame locations kept. */
export function stripUrlsInText(text: string): string {
  return text.replaceAll(URL_IN_TEXT, (match) => {
    const suffix =
      FRAME_LOCATION.exec(match)?.[0] ??
      TRAILING_PUNCTUATION.exec(match)?.[0] ??
      '';
    return stripUrl(match.slice(0, match.length - suffix.length)) + suffix;
  });
}

/** Applies the rules to one attribute map, in place. */
export function stripUrlAttributes(attributes: Attributes): void {
  for (const key of QUERY_KEYS) delete attributes[key];
  for (const [key, value] of Object.entries(attributes)) {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- discriminating an already-typed OTel attribute value; only strings hold URLs
    if (typeof value !== 'string') continue;
    if (URL_KEYS.has(key)) attributes[key] = stripUrl(value);
    else if (key.startsWith('exception.')) {
      attributes[key] = stripUrlsInText(value);
    }
  }
}

/**
 * Strips span and span-event attributes as each span ends. Placed ahead of
 * the enrichers and exporters, because `onEnd` runs in processor order.
 */
export function urlPrivacySpanProcessor(): SpanProcessor {
  return {
    onStart() {},
    onEnd(span: ReadableSpan) {
      // SAFETY: a span's attributes, events and status are plain mutable
      // objects until an exporter serializes them, which happens after
      // every processor's onEnd.
      stripUrlAttributes(span.attributes as Attributes);
      for (const event of span.events) {
        if (!event.attributes) continue;
        // SAFETY: as above, event attributes are mutable until exported.
        stripUrlAttributes(event.attributes as Attributes);
      }
      // SAFETY: as above; `message` is the one field rewritten.
      const status = span.status as { message?: string };
      if (status.message) status.message = stripUrlsInText(status.message);
    },
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
}
