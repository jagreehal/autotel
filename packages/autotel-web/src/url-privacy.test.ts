import { expect, it } from 'vitest';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import {
  stripUrl,
  stripUrlAttributes,
  stripUrlsInText,
  urlPrivacySpanProcessor,
} from './url-privacy';

it('keeps origin and path, never credentials, query or fragment', () => {
  expect(stripUrl('https://user:pw@api.example.com/reset?token=abc#top')).toBe(
    'https://api.example.com/reset',
  );
  expect(stripUrl('/api/orders?id=1')).toBe('/api/orders');
  expect(stripUrl('//cdn.example.com/a.js?v=2')).toBe(
    'https://cdn.example.com/a.js',
  );
  expect(stripUrl('data:image/png;base64,AAAA')).toBe('[REDACTED]');
});

it('strips URLs inside text, keeping stack frame locations', () => {
  expect(
    stripUrlsInText('at load (https://app.example.com/main.js?v=9:12:5)'),
  ).toBe('at load (https://app.example.com/main.js:12:5)');
  expect(stripUrlsInText('load@https://app.example.com/main.js?v=9:12:5')).toBe(
    'load@https://app.example.com/main.js:12:5',
  );
  expect(
    stripUrlsInText('GET https://api.example.com/me?token=s3cret failed.'),
  ).toBe('GET https://api.example.com/me failed.');
});

it('rewrites URL attributes and drops query attributes', () => {
  const attributes = {
    'url.full': 'https://api.example.com/me?token=s3cret',
    'url.query': 'token=s3cret',
    'url.fragment': 'x',
    'exception.list': '[{"filename":"https://app.example.com/a.js?t=1"}]',
    'http.request.method': 'GET',
  };
  stripUrlAttributes(attributes);
  expect(attributes).toEqual({
    'url.full': 'https://api.example.com/me',
    'exception.list': '[{"filename":"https://app.example.com/a.js"}]',
    'http.request.method': 'GET',
  });
});

it('covers span events and the status message', () => {
  // SAFETY: the processor reads attributes, events and status alone.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a fake span with just the fields onEnd reads
  const span = {
    attributes: { 'url.full': 'https://a.example.com/x?k=1' },
    events: [
      {
        name: 'exception',
        attributes: {
          'exception.stacktrace': 'at f (https://a.example.com/x.js?k=1:1:2)',
        },
      },
    ],
    status: { code: 2, message: 'GET https://a.example.com/x?k=1 failed' },
  } as unknown as ReadableSpan;
  urlPrivacySpanProcessor().onEnd(span);
  expect(span.attributes['url.full']).toBe('https://a.example.com/x');
  expect(span.events[0]!.attributes!['exception.stacktrace']).toBe(
    'at f (https://a.example.com/x.js:1:2)',
  );
  expect(span.status.message).toBe('GET https://a.example.com/x failed');
});
