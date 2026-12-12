/* oxlint-disable anti-slop/no-chained-type-assertions, anti-slop/require-safety-comment-for-type-assertion, anti-slop/no-unknown-parameters -- Partial fakes of OTel's Tracer, Span and Meter and of a Hono context from another copy: each implements only the members the middleware reaches, as the SAFETY notes beside them say, so they are cast to the full interface. */
import { describe, it, expect, vi } from 'vitest';
import { Hono, type Context } from 'hono';
import { stream, streamSSE } from 'hono/streaming';
import { HTTPException } from 'hono/http-exception';
import { otel } from './index';
import type {
  Attributes,
  Context as OtelContext,
  Span,
  SpanOptions,
  Tracer,
} from 'autotel';
import { SpanKind, propagation, context, otelTrace } from 'autotel';
import type { HttpMetricsConfig } from './metrics';

/** The span methods the middleware calls. */
type MockSpan = ReturnType<typeof createMockSpan>;

/** What the fake tracer recorded about the span it was asked to start. */
interface SpanCollector {
  span: MockSpan;
  options: SpanOptions | undefined;
  parentContext?: OtelContext;
}

/** What the fake meter recorded. */
interface RecordCollector {
  durationRecords: Array<{ duration: number; attrs: Attributes }>;
  activeAdds: Array<{ delta: number; attrs: Attributes }>;
}

function createMockSpan() {
  return {
    setAttribute: vi.fn(),
    setStatus: vi.fn(),
    recordException: vi.fn(),
    updateName: vi.fn(),
    end: vi.fn(),
  };
}

/** A fresh pair of collectors, one per test. */
function createCollectors() {
  const spanCollector: SpanCollector = {
    span: createMockSpan(),
    options: undefined,
  };
  const recordCollector: RecordCollector = {
    durationRecords: [],
    activeAdds: [],
  };
  return { spanCollector, recordCollector };
}

function createMockTracer(spanCollector: SpanCollector): Tracer {
  // SAFETY: the middleware calls startActiveSpan and nothing else on a tracer,
  // and on the span it is handed only the five methods createMockSpan provides.
  return {
    startActiveSpan: vi.fn(
      (
        _name: string,
        options: SpanOptions,
        parentContext: OtelContext,
        callback: (span: Span) => Promise<Response>,
      ) => {
        const span = createMockSpan();
        spanCollector.span = span;
        spanCollector.options = options;
        spanCollector.parentContext = parentContext;
        return callback(span as unknown as Span);
      },
    ),
  } as unknown as Tracer;
}

function createMockMeter(
  recordCollector: RecordCollector,
): HttpMetricsConfig['meter'] {
  // SAFETY: the middleware creates one histogram and one up-down counter, and
  // calls record/add on them; nothing else of a Meter is reached.
  return {
    createHistogram: vi.fn(() => ({
      record: vi.fn((duration: number, attrs: Attributes) => {
        recordCollector.durationRecords.push({ duration, attrs });
      }),
    })),
    createUpDownCounter: vi.fn(() => ({
      add: vi.fn((delta: number, attrs: Attributes) => {
        recordCollector.activeAdds.push({ delta, attrs });
      }),
    })),
  } as unknown as HttpMetricsConfig['meter'];
}

/**
 * `app.request`, then drain the body the way a server does: the span ends once
 * the response has been sent. Reads a clone, so the caller can still read `res`.
 */
async function send(
  app: Hono,
  ...args: Parameters<Hono['request']>
): Promise<Response> {
  const res = await app.request(...args);
  await res.clone().arrayBuffer();
  return res;
}

describe('otel middleware', () => {
  it('creates a span and sets method, url, route, status', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ tracer, meter }))
      .get('/hello', (c) => c.text('ok'));

    const res = await send(app, 'http://localhost/hello', { method: 'GET' });
    expect(res.status).toBe(200);

    expect(spanCollector.options).toMatchObject({
      kind: SpanKind.SERVER,
      attributes: expect.objectContaining({
        'http.request.method': 'GET',
        'url.full': 'http://localhost/hello',
      }),
    });
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.response.status_code',
      200,
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/hello',
    );
    expect(spanCollector.span.updateName).toHaveBeenCalledWith('GET /hello');
    expect(spanCollector.span.end).toHaveBeenCalled();

    expect(
      recordCollector.activeAdds.filter((a) => a.delta === 1),
    ).toHaveLength(1);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === -1),
    ).toHaveLength(1);
    expect(recordCollector.durationRecords).toHaveLength(1);
    expect(recordCollector.durationRecords[0]!.duration).toBeGreaterThanOrEqual(
      0,
    );
    expect(
      recordCollector.durationRecords[0]!.attrs['http.response.status_code'],
    ).toBe(200);
  });

  it('sets serviceName and serviceVersion on span and metrics', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(
        otel({ tracer, meter, serviceName: 'my-api', serviceVersion: '1.2.3' }),
      )
      .get('/v1/foo', (c) => c.json({}));

    await send(app, 'http://localhost/v1/foo', { method: 'GET' });

    expect(spanCollector.options).toMatchObject({
      attributes: expect.objectContaining({
        'service.name': 'my-api',
        'service.version': '1.2.3',
      }),
    });
    expect(recordCollector.durationRecords).toHaveLength(1);
    expect(recordCollector.durationRecords[0]!.attrs['service.name']).toBe(
      'my-api',
    );
    expect(recordCollector.durationRecords[0]!.attrs['service.version']).toBe(
      '1.2.3',
    );
  });

  it('captures request and response headers when configured', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(
        otel({
          tracer,
          meter,
          captureRequestHeaders: ['x-request-id', 'content-type'],
          captureResponseHeaders: ['content-type'],
        }),
      )
      .get('/r', (c) => {
        c.header('Content-Type', 'application/json');
        return c.json({});
      });

    await send(app, 'http://localhost/r', {
      method: 'GET',
      headers: {
        'x-request-id': 'req-123',
        'content-type': 'application/json',
      },
    });

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.request.header.x-request-id',
      'req-123',
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.request.header.content-type',
      'application/json',
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.response.header.content-type',
      'application/json',
    );
  });

  it('sets ERROR status and records exception when handler throws', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono().use(otel({ tracer, meter })).get('/err', () => {
      throw new Error('boom');
    });

    // Hono logs unhandled errors to console.error by default. The test
    // intentionally throws to verify span behavior — silence the framework
    // log so the test output stays clean.
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await send(app, 'http://localhost/err', { method: 'GET' });
    expect(res.status).toBe(500);
    errSpy.mockRestore();

    expect(spanCollector.span.setStatus).toHaveBeenCalledWith({ code: 2 }); // SpanStatusCode.ERROR
    expect(spanCollector.span.recordException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'boom' }),
    );
    expect(spanCollector.span.end).toHaveBeenCalled();
  });

  it('does not throw when recordException receives non-Error (robustness)', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const baseSpan = createMockSpan();
    baseSpan.recordException = vi.fn((_e: unknown) => {
      throw new Error('recordException fails on non-Error');
    });
    // SAFETY: as in createMockTracer - only startActiveSpan is reached on the
    // tracer, and only the five methods createMockSpan provides on the span.
    const tracerWithFragileSpan = {
      startActiveSpan: vi.fn(
        (
          _name: string,
          options: SpanOptions,
          _context: OtelContext,
          callback: (span: Span) => Promise<Response>,
        ) => {
          spanCollector.span = baseSpan;
          spanCollector.options = options;
          return callback(baseSpan as unknown as Span);
        },
      ),
    } as unknown as Tracer;
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ tracer: tracerWithFragileSpan, meter }))
      .get('/bad', () => {
        // A route can throw anything; the middleware must survive a non-Error.

        throw 'string throw';
      });

    // Hono 5 wraps a non-Error throw in an Error and answers 500 through
    // onError, which logs it; silence that for the test.
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await send(app, 'http://localhost/bad', { method: 'GET' });
    expect(res.status).toBe(500);
    expect(baseSpan.recordException).toHaveBeenCalled();
    expect(baseSpan.end).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('when disableTracing is true, does not create span but still records metrics', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ disableTracing: true, meter }))
      .get('/no-span', (c) => c.text('ok'));

    const res = await send(app, 'http://localhost/no-span', {
      method: 'GET',
    });
    expect(res.status).toBe(200);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === 1),
    ).toHaveLength(1);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === -1),
    ).toHaveLength(1);
    expect(recordCollector.durationRecords).toHaveLength(1);
  });

  it('when disableTracing is true, should not call propagation.extract', async () => {
    const extractSpy = vi
      .spyOn(propagation, 'extract')
      .mockImplementation(() => {
        throw new Error('extract should not run when tracing is disabled');
      });

    try {
      const { recordCollector } = createCollectors();
      const meter = createMockMeter(recordCollector);

      const app = new Hono()
        .use(otel({ disableTracing: true, meter }))
        .get('/disable-tracing', (c) => c.text('ok'));

      const res = await send(app, 'http://localhost/disable-tracing', {
        method: 'GET',
      });
      expect(res.status).toBe(200);
      expect(extractSpy).not.toHaveBeenCalled();
    } finally {
      extractSpy.mockRestore();
    }
  });

  it('uses spanNameFactory when provided', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(
        otel({
          tracer,
          meter,
          spanNameFactory: (c) => `HTTP ${c.req.method} ${c.req.path}`,
        }),
      )
      .get('/custom-name', (c) => c.text('ok'));

    await send(app, 'http://localhost/custom-name', { method: 'GET' });

    expect(spanCollector.options).toMatchObject({
      attributes: expect.any(Object),
    });
    expect(spanCollector.span.updateName).toHaveBeenCalledWith(
      'HTTP GET /custom-name',
    );
  });

  it('sets correct span name and route for subapp route', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const subapp = new Hono().get('/hello', (c) => c.text('from subapp'));
    const app = new Hono()
      .use(otel({ tracer, meter }))
      .route('/subapp', subapp);

    await send(app, 'http://localhost/subapp/hello', { method: 'GET' });

    expect(spanCollector.span.updateName).toHaveBeenCalledWith(
      'GET /subapp/hello',
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/subapp/hello',
    );
  });

  it('reports the full template for a sub-app mounted under a basePath', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const users = new Hono().get('/:id', (c) => c.text(c.req.param('id')));
    const app = new Hono().basePath('/api');
    app.use(otel({ tracer, meter }));
    app.route('/users', users);

    await send(app, 'http://localhost/api/users/42');

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/api/users/:id',
    );
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/api/users/:id',
    );
  });

  // An auth middleware that answers 401 is the last thing to run, so the pattern
  // Hono reports is the middleware's own `/*`: every refused request would share
  // one route. The router already matched the route the request was for.
  it('reports the route a request matched when a middleware answers it first', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono().basePath('/api');
    app.use(otel({ tracer, meter }));
    app.use(async (c, next) => {
      if (!c.req.header('authorization')) return c.text('no', 401);
      await next();
    });
    app.get('/users/:id', (c) => c.text(c.req.param('id')));

    const res = await send(app, 'http://localhost/api/users/42');

    expect(res.status).toBe(401);
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/api/users/:id',
    );
    expect(spanCollector.span.updateName).toHaveBeenCalledWith(
      'GET /api/users/:id',
    );
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/api/users/:id',
    );
  });

  // Middleware declares `next`; an endpoint takes only `c`. Route-scoped auth
  // that answers names the endpoint the request was for, not its own path.
  it('names the endpoint when route-scoped auth answers first', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const app = new Hono();
    app.use(
      otel({
        tracer: createMockTracer(spanCollector),
        meter: createMockMeter(recordCollector),
      }),
    );
    app.use('/users/:id', async (c, next) => {
      if (!c.req.header('authorization')) return c.text('unauthorized', 401);
      await next();
    });
    app.get('/users/me', (c) => c.text('profile'));

    const response = await send(app, 'http://localhost/users/me');

    expect(response.status).toBe(401);
    expect(spanCollector.span.updateName).toHaveBeenCalledWith('GET /users/me');
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/users/me',
    );
  });

  // A sub-app with its own onError has its handlers wrapped as `(c, next)`;
  // the endpoint behind the wrapper still reads as one.
  it('names a sub-app endpoint behind auth when the sub-app has onError', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const api = new Hono()
      .onError((_error, c) => c.text('api error', 500))
      .get('/users/:id', (c) => c.text(c.req.param('id')));
    const app = new Hono();
    app.use(
      otel({
        tracer: createMockTracer(spanCollector),
        meter: createMockMeter(recordCollector),
      }),
    );
    app.use(async (c, next) => {
      if (!c.req.header('authorization')) return c.text('no', 401);
      await next();
    });
    app.route('/api', api);

    const response = await send(app, 'http://localhost/api/users/42');

    expect(response.status).toBe(401);
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/api/users/:id',
    );
  });

  // Each mount into a sub-app with its own onError wraps the handler again.
  it('names the endpoint that answered through nested sub-apps with onError', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const users = new Hono()
      .onError((_error, c) => c.text('users error', 500))
      .get('/me', (c) => c.text('me'))
      .get('/:id', (c) => c.text(c.req.param('id')));
    const api = new Hono()
      .onError((_error, c) => c.text('api error', 500))
      .route('/users', users);
    const app = new Hono();
    app.use(
      otel({
        tracer: createMockTracer(spanCollector),
        meter: createMockMeter(recordCollector),
      }),
    );
    app.route('/api', api);
    // Registered on the app itself, so not wrapped: an endpoint that never runs.
    app.get('/api/users/:id', (c) => c.text('outer'));

    const response = await send(app, 'http://localhost/api/users/me');

    expect(await response.text()).toBe('me');
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/api/users/me',
    );
  });

  it('does not name a wildcard fallback that never ran', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const app = new Hono();
    app.use(
      otel({
        tracer: createMockTracer(spanCollector),
        meter: createMockMeter(recordCollector),
      }),
    );
    app.get('/users/:id', (c) => c.text(c.req.param('id')));
    app.get('*', (c) => c.text('fallback', 404));

    await send(app, 'http://localhost/users/42');

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/users/:id',
    );
  });

  it('names an all-method wildcard endpoint that actually answers', async () => {
    const { spanCollector } = createCollectors();
    const app = new Hono()
      .use(otel({ tracer: createMockTracer(spanCollector) }))
      .all('/assets/*', (c) => c.text('asset'))
      .get('/assets/:name', (c) => c.text('named asset'));

    const response = await send(app, 'http://localhost/assets/logo');

    expect(await response.text()).toBe('asset');
    expect(spanCollector.span.updateName).toHaveBeenCalledWith('GET /assets/*');
  });

  it('names a wildcard endpoint that answers before a concrete match', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const app = new Hono();
    app.use(
      otel({
        tracer: createMockTracer(spanCollector),
        meter: createMockMeter(recordCollector),
      }),
    );
    app.get('/assets/*', (c) => c.text('asset'));
    app.get('/assets/:name', (c) => c.text('named asset'));

    const response = await send(app, 'http://localhost/assets/logo');

    expect(await response.text()).toBe('asset');
    expect(spanCollector.span.updateName).toHaveBeenCalledWith('GET /assets/*');
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/assets/*',
    );
  });

  it('names the handler that answered when another concrete route also matches', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const app = new Hono();
    app.use(
      otel({
        tracer: createMockTracer(spanCollector),
        meter: createMockMeter(recordCollector),
      }),
    );
    app.get('/users/me', (c) => c.text('profile'));
    app.get('/users/:id', (c) => c.text('user'));

    const response = await send(app, 'http://localhost/users/me');

    expect(await response.text()).toBe('profile');
    expect(spanCollector.span.updateName).toHaveBeenCalledWith('GET /users/me');
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      '/users/me',
    );
  });

  it('uses getRoute for the route, span name and metric, ignoring a throw', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono<{ Variables: { operation: string } }>();
    app.use(otel({ tracer, meter, getRoute: (c) => c.get('operation') }));
    app.post('/rpc', (c) => {
      c.set('operation', 'users.create');
      return c.text('ok');
    });
    const rpc = await app.request('http://localhost/rpc', { method: 'POST' });
    await rpc.arrayBuffer();

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      'users.create',
    );
    expect(spanCollector.span.updateName).toHaveBeenCalledWith(
      'POST users.create',
    );
    expect(recordCollector.durationRecords[0]!.attrs['http.route']).toBe(
      'users.create',
    );

    const throwing = createCollectors();
    const fallback = new Hono()
      .use(
        otel({
          tracer: createMockTracer(throwing.spanCollector),
          meter: createMockMeter(throwing.recordCollector),
          getRoute: () => {
            throw new Error('resolver failed');
          },
        }),
      )
      .get('/hello', (c) => c.text('ok'));
    const res = await send(fallback, 'http://localhost/hello');
    expect(res.status).toBe(200);
    expect(throwing.spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/hello',
    );
  });

  it('does not fail the request when the app was built by another copy of Hono', async () => {
    // `routePath()` reads a Symbol private to its own copy of Hono. A request
    // from another copy lacks it; the deprecated getter on that request is
    // what still answers.
    const { spanCollector, recordCollector } = createCollectors();
    const middleware = otel({
      tracer: createMockTracer(spanCollector),
      meter: createMockMeter(recordCollector),
    });
    const c = {
      req: {
        method: 'GET',
        url: 'http://localhost/users/1',
        routePath: '/users/:id',
        header: () => ({}),
        raw: new Request('http://localhost/users/1'),
      },
      res: new Response(null, { status: 204 }),
      error: undefined,
    };

    // SAFETY: the middleware reads only the fields above from a context.
    await middleware(c as unknown as Context, async () => {});

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.route',
      '/users/:id',
    );
  });

  it('sets error.type on span and metric: exception class, or 5xx status', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const app = new Hono()
      .use(
        otel({
          tracer: createMockTracer(spanCollector),
          meter: createMockMeter(recordCollector),
        }),
      )
      .get('/throws', () => {
        throw new TypeError('boom');
      })
      .get('/unavailable', (c) => c.text('down', 503))
      .get('/ok', (c) => c.text('ok'));

    await send(app, 'http://localhost/throws');
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'error.type',
      'TypeError',
    );
    expect(spanCollector.span.setStatus).toHaveBeenCalledWith({
      code: 2,
      message: 'boom',
    });

    await send(app, 'http://localhost/unavailable');
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'error.type',
      '503',
    );

    await send(app, 'http://localhost/ok');
    expect(spanCollector.span.setAttribute).not.toHaveBeenCalledWith(
      'error.type',
      expect.anything(),
    );

    expect(
      recordCollector.durationRecords.map((r) => r.attrs['error.type']),
    ).toEqual(['TypeError', '503', undefined]);
  });

  it('leaves error.type off a handled 4xx', async () => {
    const { recordCollector } = createCollectors();
    const app = new Hono()
      .use(
        otel({ disableTracing: true, meter: createMockMeter(recordCollector) }),
      )
      .get('/denied', () => {
        throw new HTTPException(401);
      });

    await send(app, 'http://localhost/denied');
    expect(
      recordCollector.durationRecords[0]!.attrs['error.type'],
    ).toBeUndefined();
  });

  it('sets error.type on the metric when tracing is disabled', async () => {
    const { recordCollector } = createCollectors();
    const app = new Hono()
      .use(
        otel({ disableTracing: true, meter: createMockMeter(recordCollector) }),
      )
      .get('/throws', () => {
        throw new RangeError('bad');
      });

    await send(app, 'http://localhost/throws');
    expect(recordCollector.durationRecords[0]!.attrs['error.type']).toBe(
      'RangeError',
    );
  });

  /* Deno's built-in meter accepts DOUBLE only. */
  it('creates both instruments as DOUBLE', () => {
    const meter = createMockMeter(createCollectors().recordCollector);
    otel({ meter });
    expect(meter.createHistogram).toHaveBeenCalledWith(
      'http.server.request.duration',
      expect.objectContaining({ valueType: 1 }),
    );
    expect(meter.createUpDownCounter).toHaveBeenCalledWith(
      'http.server.active_requests',
      expect.objectContaining({ valueType: 1 }),
    );
  });

  it('handles header names case-insensitively (request and response)', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(
        otel({
          tracer,
          meter,
          captureRequestHeaders: ['Accept-Language', 'x-custom-header'],
          captureResponseHeaders: ['Cache-Control', 'x-response-header'],
        }),
      )
      .get('/case', (c) => {
        c.header('Cache-Control', 'no-cache');
        c.header('X-Response-Header', 'response-value');
        return c.text('ok');
      });

    await send(app, 'http://localhost/case', {
      method: 'GET',
      headers: {
        'Accept-Language': 'en-US',
        'X-Custom-Header': 'custom-value',
      },
    });

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.request.header.accept-language',
      'en-US',
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.request.header.x-custom-header',
      'custom-value',
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.response.header.cache-control',
      'no-cache',
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.response.header.x-response-header',
      'response-value',
    );
  });

  it('does not capture headers not in the allow list', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(
        otel({
          tracer,
          meter,
          captureRequestHeaders: ['Content-Type'],
          captureResponseHeaders: ['Content-Type'],
        }),
      )
      .get('/foo', (c) => {
        c.header('X-Secret', 'must-not-appear');
        return c.text('ok');
      });

    await send(app, 'http://localhost/foo', {
      headers: { Authorization: 'Bearer secret', 'Content-Type': 'text/plain' },
    });

    const setAttributeCalls = spanCollector.span.setAttribute.mock.calls;
    const attrKeys = setAttributeCalls.map(([k]) => k);
    expect(attrKeys).not.toContain('http.request.header.authorization');
    expect(attrKeys).not.toContain('http.response.header.x-secret');
  });

  it('uses getTime for span startTime and end when provided', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    const customTime = 12_345;

    const app = new Hono()
      .use(otel({ tracer, meter, getTime: () => customTime }))
      .get('/time', (c) => c.text('ok'));

    await send(app, 'http://localhost/time', { method: 'GET' });

    expect(spanCollector.options).toMatchObject({ startTime: customTime });
    expect(spanCollector.span.end).toHaveBeenCalledWith(customTime);
  });

  it('marks span error for 5xx response without thrown exception', async () => {
    const { spanCollector } = createCollectors();
    const { recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ tracer, meter }))
      .get('/boom', () => new Response('fail', { status: 503 }));

    await send(app, 'http://localhost/boom', { method: 'GET' });

    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.response.status_code',
      503,
    );
    expect(spanCollector.span.setStatus).toHaveBeenCalledWith({ code: 2 });
  });

  it('does not crash without meter or tracer (uses global providers)', async () => {
    const app = new Hono().use(otel({})).get('/no-config', (c) => c.text('ok'));
    const res = await send(app, 'http://localhost/no-config', {
      method: 'GET',
    });
    expect(res.status).toBe(200);
  });

  it('records duration metrics for subapp routes', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);

    const subapp = new Hono().get('/nested', (c) => c.text('nested'));
    const app = new Hono().use(otel({ meter })).route('/api', subapp);

    await send(app, 'http://localhost/api/nested', { method: 'GET' });

    const durationForRoute = recordCollector.durationRecords.find(
      (r) => r.attrs['http.route'] === '/api/nested',
    );
    expect(durationForRoute).toBeDefined();
    expect(durationForRoute!.attrs['http.request.method']).toBe('GET');
  });

  it('records metrics for different HTTP methods and status codes', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ meter }))
      .get('/success', (c) => c.text('ok'))
      .post('/created', (c) => c.text('created', 201))
      .get('/not-found', (c) => c.text('not found', 404));

    await send(app, 'http://localhost/success');
    await send(app, 'http://localhost/success');
    await send(app, 'http://localhost/created', { method: 'POST' });
    await send(app, 'http://localhost/not-found');

    const routes = recordCollector.durationRecords.map(
      (r) => r.attrs['http.route'],
    );
    expect(routes).toContain('/success');
    expect(routes).toContain('/created');
    expect(routes).toContain('/not-found');
    const methods = recordCollector.durationRecords.map(
      (r) => r.attrs['http.request.method'],
    );
    expect(methods).toContain('GET');
    expect(methods).toContain('POST');
  });

  it('active requests increment and decrement use identical attributes', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ meter }))
      .get('/attrs', (c) => c.text('ok'));
    await send(app, 'http://localhost/attrs', { method: 'GET' });

    expect(recordCollector.activeAdds).toHaveLength(2);
    expect(recordCollector.activeAdds[0]!.delta).toBe(1);
    expect(recordCollector.activeAdds[1]!.delta).toBe(-1);
    expect(recordCollector.activeAdds[0]!.attrs).toEqual(
      recordCollector.activeAdds[1]!.attrs,
    );
    expect(recordCollector.activeAdds[0]!.attrs['http.request.method']).toBe(
      'GET',
    );
  });

  it('does not track active requests when captureActiveRequests is false', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ meter, captureActiveRequests: false }))
      .get('/no-active', (c) => c.text('ok'));

    await send(app, 'http://localhost/no-active', { method: 'GET' });

    expect(recordCollector.activeAdds).toHaveLength(0);
    expect(recordCollector.durationRecords).toHaveLength(1);
  });

  it('uses getUrlFull for url.full, leaving it off when the resolver fails', async () => {
    const reduced = createCollectors();
    const app = new Hono()
      .use(
        otel({
          tracer: createMockTracer(reduced.spanCollector),
          getUrlFull: (c) => c.req.url.split('?')[0],
        }),
      )
      .get('/hello', (c) => c.text('ok'));
    await send(app, 'http://localhost/hello?token=secret');
    expect(reduced.spanCollector.options).toMatchObject({
      attributes: expect.objectContaining({
        'url.full': 'http://localhost/hello',
      }),
    });

    // Falling back to the request URL would export the token it was redacting.
    for (const getUrlFull of [
      () => '',
      () => {
        throw new Error('resolver failed');
      },
    ]) {
      const failed = createCollectors();
      const failedApp = new Hono()
        .use(
          otel({ tracer: createMockTracer(failed.spanCollector), getUrlFull }),
        )
        .get('/hello', (c) => c.text('ok'));
      await send(failedApp, 'http://localhost/hello?token=secret');
      expect(failed.spanCollector.options?.attributes).not.toHaveProperty(
        'url.full',
      );
    }

    const kept = createCollectors();
    const keptApp = new Hono()
      .use(
        otel({
          tracer: createMockTracer(kept.spanCollector),
          // No `redact` query parameter: the resolver returns undefined.
          getUrlFull: (c) => c.req.query('redact'),
        }),
      )
      .get('/hello', (c) => c.text('ok'));
    await send(keptApp, 'http://localhost/hello?q=1');
    expect(kept.spanCollector.options).toMatchObject({
      attributes: expect.objectContaining({
        'url.full': 'http://localhost/hello?q=1',
      }),
    });
  });

  // No response was built when the error left the middleware, so `c.res` is
  // Hono's default 200: reporting it would say the client got a success.
  it('reports no status code when an error escapes the middleware', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const app = new Hono()
      .use(
        otel({
          tracer: createMockTracer(spanCollector),
          meter: createMockMeter(recordCollector),
        }),
      )
      .get('/escape', () => {
        throw new TypeError('boom');
      })
      .onError((error) => {
        throw error;
      });

    await expect(app.request('http://localhost/escape')).rejects.toThrow(
      'boom',
    );

    expect(spanCollector.span.setAttribute).not.toHaveBeenCalledWith(
      'http.response.status_code',
      expect.anything(),
    );
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'error.type',
      'TypeError',
    );
    expect(spanCollector.span.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ code: 2 }), // SpanStatusCode.ERROR
    );
    const record = recordCollector.durationRecords[0]!;
    expect(record.attrs).not.toHaveProperty('http.response.status_code');
    expect(record.attrs['error.type']).toBe('TypeError');
  });

  it('records duration metric when handler throws', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);

    const app = new Hono().use(otel({ meter })).get('/err-metric', () => {
      throw new Error('fail');
    });

    await Promise.resolve(
      send(app, 'http://localhost/err-metric', { method: 'GET' }),
    ).catch(() => {});

    const errRecord = recordCollector.durationRecords.find(
      (r) => r.attrs['http.route'] === '/err-metric',
    );
    expect(errRecord).toBeDefined();
    expect(errRecord!.attrs['http.response.status_code']).toBe(500);
  });

  it('honors parent context when request runs inside active span', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);

    const app = new Hono()
      .use(otel({ tracer, meter }))
      .get('/child', (c) => c.text('ok'));

    // SAFETY: only the span context is read from a parent span, and setSpan
    // stores it without touching anything else.
    const parentSpan = createMockSpan() as unknown as Span;
    const ctxWithParent = otelTrace.setSpan(context.active(), parentSpan);
    await context.with(ctxWithParent, async () => {
      await send(app, 'http://localhost/child', { method: 'GET' });
    });

    expect(spanCollector.parentContext).toBeDefined();
  });
});

describe('otel middleware: streamed responses', () => {
  /** An SSE route that sends one event after `release` resolves, then closes. */
  function sseApp(opts: Parameters<typeof otel>[0], release: Promise<void>) {
    return new Hono().use(otel(opts)).get('/sse', (c) =>
      streamSSE(c, async (stream) => {
        await release;
        await stream.writeSSE({ data: 'done' });
      }),
    );
  }

  it('ends the span when the stream finishes, not when the handler returns', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    let release!: () => void;
    const app = sseApp(
      { tracer, meter },
      new Promise<void>((r) => (release = r)),
    );

    const res = await app.request('http://localhost/sse');
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    // Handler returned, stream still open: nothing finalized yet.
    expect(spanCollector.span.end).not.toHaveBeenCalled();
    expect(recordCollector.durationRecords).toHaveLength(0);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === -1),
    ).toHaveLength(0);

    release();
    expect(await res.text()).toContain('data: done');

    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
    expect(spanCollector.span.setAttribute).toHaveBeenCalledWith(
      'http.response.status_code',
      200,
    );
    expect(recordCollector.durationRecords).toHaveLength(1);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === -1),
    ).toHaveLength(1);
  });

  it('ends the span once when the client cancels the stream', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    const app = sseApp({ tracer, meter }, new Promise<void>(() => {}));

    const res = await app.request('http://localhost/sse');
    await res.body!.cancel();

    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
    expect(spanCollector.span.setStatus).not.toHaveBeenCalled();
    expect(recordCollector.durationRecords).toHaveLength(1);
  });

  it('records the error when the stream fails part-way', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    // Hono's stream helpers swallow errors, so fail a raw SSE body directly.
    const app = new Hono().use(otel({ tracer, meter })).get(
      '/sse',
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new Error('model call failed'));
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );

    const res = await app.request('http://localhost/sse');
    await expect(res.text()).rejects.toThrow('model call failed');

    expect(spanCollector.span.recordException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'model call failed' }),
    );
    expect(spanCollector.span.setStatus).toHaveBeenCalledWith({
      code: 2,
      message: 'model call failed',
    });
    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
  });

  it('records duration at stream end when tracing is disabled', async () => {
    const { recordCollector } = createCollectors();
    const meter = createMockMeter(recordCollector);
    let release!: () => void;
    const app = sseApp(
      { disableTracing: true, meter },
      new Promise<void>((r) => (release = r)),
    );

    const res = await app.request('http://localhost/sse');
    expect(recordCollector.durationRecords).toHaveLength(0);
    release();
    await res.text();
    expect(recordCollector.durationRecords).toHaveLength(1);
  });

  it('waits for stream() bodies, which carry no streaming headers', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const app = new Hono().use(otel({ tracer, meter })).get('/raw', (c) =>
      stream(c, async (s) => {
        await released;
        await s.write('done');
      }),
    );

    const res = await app.request('http://localhost/raw');
    expect(res.headers.get('content-type')).toBeNull();
    expect(res.headers.get('transfer-encoding')).toBeNull();
    expect(spanCollector.span.end).not.toHaveBeenCalled();
    expect(recordCollector.durationRecords).toHaveLength(0);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === -1),
    ).toHaveLength(0);

    release();
    expect(await res.text()).toBe('done');
    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
    expect(recordCollector.durationRecords).toHaveLength(1);
    expect(
      recordCollector.activeAdds.filter((a) => a.delta === -1),
    ).toHaveLength(1);
  });

  it('ends a buffered response once its body is sent', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    const app = new Hono()
      .use(otel({ tracer, meter }))
      .get('/json', (c) => c.json({ ok: true }));

    const res = await app.request('http://localhost/json');
    expect(await res.json()).toEqual({ ok: true });
    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
  });

  it('ends at once for a body-less response', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    const app = new Hono()
      .use(otel({ tracer, meter }))
      .get('/empty', (c) => c.body(null, 204));

    await app.request('http://localhost/empty');
    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
  });

  it('ends HEAD requests at once: Hono discards their body unread', async () => {
    const { spanCollector, recordCollector } = createCollectors();
    const tracer = createMockTracer(spanCollector);
    const meter = createMockMeter(recordCollector);
    const app = new Hono()
      .use(otel({ tracer, meter }))
      .get('/page', (c) => c.text('hello'));

    const res = await app.request('http://localhost/page', { method: 'HEAD' });
    expect(res.body).toBeNull();
    expect(spanCollector.span.end).toHaveBeenCalledTimes(1);
    expect(recordCollector.durationRecords).toHaveLength(1);
  });
});
