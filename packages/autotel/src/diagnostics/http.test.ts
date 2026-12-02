import { channel } from 'node:diagnostics_channel';
import {
  context as otelContext,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Context,
  type TextMapPropagator,
} from '@opentelemetry/api';
import {
  TracerProvider,
  InMemorySpanExporter,
  type ReadableSpan,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { instrumentHttp } from './http.js';

// Minimal W3C traceparent propagator so extract/inject have something to do
// (the real one lives in @opentelemetry/core, which isn't a direct dep here).
const w3c: TextMapPropagator = {
  fields: () => ['traceparent'],
  inject(ctx, carrier, setter) {
    const sc = trace.getSpanContext(ctx);
    if (!sc) return;
    setter.set(
      carrier,
      'traceparent',
      `00-${sc.traceId}-${sc.spanId}-0${sc.traceFlags}`,
    );
  },
  extract(ctx, carrier, getter): Context {
    const raw = getter.get(carrier, 'traceparent');
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!value) return ctx;
    const [, traceId, spanId, flags] = value.split('-');
    return trace.setSpanContext(ctx, {
      traceId: traceId!,
      spanId: spanId!,
      traceFlags: Number.parseInt(flags!, 16),
      isRemote: true,
    });
  },
};
propagation.setGlobalPropagator(w3c);

const exporter = new InMemorySpanExporter();
/** The context each span started under, as a BaggageSpanProcessor sees it. */
const parentContexts: Context[] = [];
const provider = new TracerProvider({
  spanProcessors: [
    new SimpleSpanProcessor({ exporter }),
    {
      onStart: (_span, parentContext) => {
        parentContexts.push(parentContext);
      },
      onEnd: () => {},
      forceFlush: () => Promise.resolve(),
      shutdown: () => Promise.resolve(),
    },
  ],
});
const tracer = provider.getTracer('http-test');

let dispose: () => void = () => {};

beforeEach(() => {
  exporter.reset();
  parentContexts.length = 0;
  dispose();
  dispose = () => {};
});

afterAll(async () => {
  dispose();
  await provider.shutdown();
});

const span = (kind: SpanKind): ReadableSpan =>
  exporter.getFinishedSpans().find((s) => s.kind === kind)!;

describe('instrumentHttp — server', () => {
  it('creates a SERVER span parented to the incoming traceparent with HTTP attrs', () => {
    dispose = instrumentHttp({ tracer, client: false });

    const request = {
      method: 'GET',
      url: '/orders?id=7',
      httpVersion: '1.1',
      headers: {
        host: 'api.example.com:8080',
        'user-agent': 'curl/8',
        traceparent: '00-11111111111111111111111111111111-2222222222222222-01',
      },
    };
    channel('http.server.request.start').publish({ request });
    channel('http.server.response.finish').publish({
      request,
      response: { statusCode: 200 },
    });

    const s = span(SpanKind.SERVER);
    expect(s.name).toBe('GET');
    expect(s.spanContext().traceId).toBe('11111111111111111111111111111111');
    expect(s.attributes['http.request.method']).toBe('GET');
    expect(s.attributes['url.path']).toBe('/orders');
    expect(s.attributes['server.address']).toBe('api.example.com');
    expect(s.attributes['server.port']).toBe(8080);
    expect(s.attributes['http.response.status_code']).toBe(200);
  });

  it('starts a new trace when trustIncomingTraceContext is false', () => {
    dispose = instrumentHttp({
      tracer,
      client: false,
      trustIncomingTraceContext: false,
    });

    const request = {
      method: 'GET',
      url: '/',
      httpVersion: '1.1',
      headers: {
        traceparent: '00-11111111111111111111111111111111-2222222222222222-01',
      },
    };
    channel('http.server.request.start').publish({ request });
    channel('http.server.response.finish').publish({
      request,
      response: { statusCode: 200 },
    });

    const s = span(SpanKind.SERVER);
    expect(s.spanContext().traceId).not.toBe(
      '11111111111111111111111111111111',
    );
    expect(s.parentSpanContext).toBeUndefined();
  });

  it('ignores a caller context another instrumentation already made active', () => {
    // Arrange: a real context manager, so context.with() makes a context active.
    const manager = new AsyncLocalStorageContextManager().enable();
    otelContext.setGlobalContextManager(manager);
    dispose = instrumentHttp({
      tracer,
      client: false,
      trustIncomingTraceContext: false,
    });
    const remote = trace.setSpanContext(
      propagation.setBaggage(
        ROOT_CONTEXT,
        propagation.createBaggage({ 'user.id': { value: 'forged' } }),
      ),
      {
        traceId: '11111111111111111111111111111111',
        spanId: '2222222222222222',
        traceFlags: 1,
        isRemote: true,
      },
    );
    const request = {
      method: 'GET',
      url: '/',
      httpVersion: '1.1',
      headers: {},
    };

    try {
      otelContext.with(remote, () => {
        channel('http.server.request.start').publish({ request });
      });
      channel('http.server.response.finish').publish({
        request,
        response: { statusCode: 200 },
      });
    } finally {
      otelContext.disable();
    }

    const s = span(SpanKind.SERVER);
    expect(s.spanContext().traceId).not.toBe(
      '11111111111111111111111111111111',
    );
    expect(s.parentSpanContext).toBeUndefined();
    expect(propagation.getBaggage(parentContexts.at(-1)!)).toBeUndefined();
  });

  it('marks 5xx server responses as errors', () => {
    dispose = instrumentHttp({ tracer, client: false });
    const request = {
      method: 'POST',
      url: '/x',
      httpVersion: '1.1',
      headers: {},
    };
    channel('http.server.request.start').publish({ request });
    channel('http.server.response.finish').publish({
      request,
      response: { statusCode: 503 },
    });
    expect(span(SpanKind.SERVER).status.code).toBe(SpanStatusCode.ERROR);
  });
});

describe('instrumentHttp — client', () => {
  it('creates a CLIENT span and injects traceparent into outbound headers', () => {
    dispose = instrumentHttp({ tracer, server: false });

    const setHeaders: Record<string, string> = {};
    const request = {
      method: 'GET',
      host: 'downstream:9000',
      protocol: 'http:',
      path: '/v1/ping',
      headersSent: false,
      setHeader: (k: string, v: string) => {
        setHeaders[k] = v;
      },
    };
    channel('http.client.request.start').publish({ request });
    channel('http.client.response.finish').publish({
      request,
      response: { statusCode: 200 },
    });

    const s = span(SpanKind.CLIENT);
    expect(s.name).toBe('GET');
    expect(s.attributes['server.address']).toBe('downstream');
    expect(s.attributes['server.port']).toBe(9000);
    expect(s.attributes['url.full']).toBe('http://downstream:9000/v1/ping');
    // Injected its own span context for downstream propagation.
    expect(setHeaders.traceparent).toContain(s.spanContext().traceId);
  });

  it('records an error on client request error', () => {
    dispose = instrumentHttp({ tracer, server: false });
    const request = {
      method: 'GET',
      host: 'down:1',
      protocol: 'http:',
      path: '/',
      headersSent: true,
      setHeader: () => {},
    };
    channel('http.client.request.start').publish({ request });
    channel('http.client.request.error').publish({
      request,
      error: new Error('ECONNREFUSED'),
    });
    const s = span(SpanKind.CLIENT);
    expect(s.status.code).toBe(SpanStatusCode.ERROR);
    expect(s.status.message).toBe('ECONNREFUSED');
  });
});
