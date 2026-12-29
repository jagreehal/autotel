import { beforeAll, afterEach, describe, expect, it } from 'vitest';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { countryOf } from './request-facts';
import { traceMcpHandler } from './server';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  // Replaces the provider of test-setup.ts, which exports nothing.
  trace.disable();
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }),
  );
});

afterEach(() => exporter.reset());

describe('a request the client cancelled', () => {
  const abort = new AbortController();
  abort.abort();
  const { signal } = abort;

  it.each([
    ['2026-07-28', { mcpReq: { signal } }],
    ['2025-era', { requestId: 1, signal }],
  ])('is neither a failure nor a success (%s)', async (_era, context) => {
    const answers = [
      () => ({ content: [] }),
      () => ({ content: [], isError: true }),
      () => {
        throw signal.reason;
      },
    ];
    for (const answer of answers)
      await traceMcpHandler(
        (_args: unknown, _context: unknown): unknown => answer(),
        { type: 'tool', name: 'slow' },
      )({}, context).catch(() => {});

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(3);
    for (const span of spans) {
      expect(span.attributes['mcp.request.cancelled']).toBe(true);
      expect(span.attributes).not.toHaveProperty(['error.type']);
      expect(span.attributes).not.toHaveProperty(['operation.success']);
      expect(span.status.code).toBe(SpanStatusCode.UNSET);
      expect(span.events).toEqual([]);
    }
  });
});

it('names an error the cancellation did not cause, with status UNSET', async () => {
  const abort = new AbortController();
  abort.abort();
  await traceMcpHandler(
    (_args: unknown, _context: unknown): unknown => {
      throw new TypeError('db pool exhausted');
    },
    { type: 'tool', name: 'slow' },
  )({}, { mcpReq: { signal: abort.signal } }).catch(() => {});

  const [span] = exporter.getFinishedSpans();
  expect(span?.status.code).toBe(SpanStatusCode.UNSET);
  expect(span?.attributes['error.type']).toBe('TypeError');
});

describe('countryOf', () => {
  const from = (headers: Record<string, string>) =>
    countryOf({ header: (name) => headers[name] });

  it('reads the platform header and drops what is no country', () => {
    expect(from({ 'cf-ipcountry': 'gb' })).toBe('GB');
    expect(from({ 'cf-ipcountry': 'XX' })).toBeUndefined();
    expect(from({ 'cf-ipcountry': 'T1' })).toBeUndefined();
    expect(from({ 'x-vercel-ip-country': '<script>' })).toBeUndefined();
    expect(from({})).toBeUndefined();
  });
});
