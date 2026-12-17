// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { trace as otelTrace } from '@opentelemetry/api';
import type { ReadableSpan, SpanProcessor } from '@opentelemetry/sdk-trace';
import {
  configureExporter,
  flushSpans,
  recordEvent,
  recordSpan,
  resetForTesting,
  setRawFetch,
} from './span-exporter';
import { initFull, resetFullForTesting } from './full';
import { setRouteName } from './route';
import { resetSessionForTesting } from './session';

afterEach(() => {
  resetForTesting();
  resetFullForTesting();
  resetSessionForTesting();
  setRouteName(undefined);
});

it('stamps app.screen.name on lean spans and events', async () => {
  const bodies: string[] = [];
  // SAFETY: the exporter calls fetch with a URL string and an init; nothing
  // else of fetch's signature is used.
  setRawFetch(((_url: string, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ''));
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as typeof fetch);
  configureExporter('web', 'https://c.example.com');
  setRouteName(() => '/projects/:id');

  recordSpan('a'.repeat(32), 'b'.repeat(16), 'GET', 1, 2);
  recordEvent('app.click', {});
  flushSpans();
  await vi.waitFor(() => expect(bodies.length).toBe(2));

  for (const body of bodies) {
    expect(body).toContain(
      '{"key":"app.screen.name","value":{"stringValue":"/projects/:id"}}',
    );
  }
});

it('stamps it on full-mode spans when they start', () => {
  const seen: ReadableSpan[] = [];
  const exporterSide: SpanProcessor = {
    onStart() {},
    onEnd: (span) => void seen.push(span),
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
  let route = '/projects/:id';
  initFull({ service: 'web', spanProcessor: exporterSide, route: () => route });

  const span = otelTrace.getTracer('app').startSpan('load');
  route = '/settings';
  span.end();

  // The span belongs to the screen it started on.
  expect(seen[0]!.attributes['app.screen.name']).toBe('/projects/:id');
});
