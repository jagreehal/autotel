import type { Span, Tracer } from 'autotel';
import {
  getTracer,
  getMeter,
  context as otelContext,
  propagation,
  SpanKind,
  SpanStatusCode,
  HTTPAttributes,
  URLAttributes,
  ServiceAttributes,
  httpRequestHeaderAttribute,
  httpResponseHeaderAttribute,
} from 'autotel';
import type { MiddlewareHandler, Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { matchedRoutes, routePath } from 'hono/route';
import { honoEndpointRoute, trackHonoRoute } from 'autotel-adapters/hono';
import {
  createRequestDurationTracker,
  createActiveRequestsTracker,
  type HttpMetricsConfig,
  type Attributes,
} from './metrics';

const INSTRUMENTATION_SCOPE_NAME = 'autotel-hono';
const ERROR_TYPE = 'error.type';

type TimeInput = number | [number, number];
type TracerProvider = { getTracer(name: string, version?: string): Tracer };
type Meter = HttpMetricsConfig['meter'];
type MeterProvider = { getMeter(name: string, version?: string): Meter };

function now(): number {
  // Workers and browsers have performance.now(); older Node targets may not.
  return globalThis.performance?.now() ?? Date.now();
}

export type OtelConfig = {
  tracer?: Tracer;
  tracerProvider?: TracerProvider;
  meter?: Meter;
  meterProvider?: MeterProvider;
  tracerName?: string;
  spanNameFactory?: (c: Context) => string;
  /**
   * The route to report in place of the matched Hono pattern, e.g. an RPC
   * operation name an adapter has put on the context. Used for `http.route`,
   * the default span name and the duration metric. Return nothing to keep the
   * pattern; a throw is ignored.
   */
  getRoute?: (c: Context) => string | undefined;
  /**
   * The `url.full` to report in place of the request URL, e.g. one with the
   * query string or path identifiers removed so tokens never reach the backend.
   * Runs when the span starts, before routing. Return `undefined` to keep the
   * request URL. A throw or `''` leaves `url.full` off, never the unredacted URL.
   */
  getUrlFull?: (c: Context) => string | undefined;
  captureRequestHeaders?: string[];
  captureResponseHeaders?: string[];
  captureActiveRequests?: boolean;
  captureRequestDuration?: boolean;
  serviceName?: string;
  serviceVersion?: string;
  disableTracing?: boolean;
  getTime?(): TimeInput;
};

type NormalizedOtelConfig = OtelConfig & {
  requestHeaderSet: Set<string>;
  responseHeaderSet: Set<string>;
  captureActiveRequests: boolean;
  captureRequestDuration: boolean;
};

function normalizeConfig(config: OtelConfig = {}): NormalizedOtelConfig {
  const reqHeadersSrc = [...(config.captureRequestHeaders ?? [])];
  const resHeadersSrc = [...(config.captureResponseHeaders ?? [])];
  const requestHeaderSet = new Set(reqHeadersSrc.map((h) => h.toLowerCase()));
  const responseHeaderSet = new Set(resHeadersSrc.map((h) => h.toLowerCase()));
  return {
    ...config,
    requestHeaderSet,
    responseHeaderSet,
    captureActiveRequests: config.captureActiveRequests ?? true,
    captureRequestDuration: config.captureRequestDuration ?? true,
  };
}

function resolveTracer(config: NormalizedOtelConfig): Tracer | undefined {
  if (config.disableTracing) return undefined;
  if (config.tracer) return config.tracer;
  if (config.tracerProvider) {
    return config.tracerProvider.getTracer(
      config.tracerName ?? INSTRUMENTATION_SCOPE_NAME,
      config.serviceVersion,
    );
  }
  return getTracer(
    config.tracerName ?? INSTRUMENTATION_SCOPE_NAME,
    config.serviceVersion,
  );
}

function resolveMeter(config: NormalizedOtelConfig): Meter {
  if (config.meter) return config.meter;
  if (config.meterProvider) {
    return config.meterProvider.getMeter(
      INSTRUMENTATION_SCOPE_NAME,
      config.serviceVersion,
    );
  }
  return getMeter();
}

/**
 * Swap in a pass-through body that calls `onEnd` once: when the body has been
 * fully sent, errors, or the client goes away. That is when the request ends
 * for a streamed body (`stream`, `streamSSE`, AI SDK UI streams) and, a moment
 * after the handler returns, for a buffered one; the headers cannot tell the
 * two apart, since Hono's `stream()` sets none.
 *
 * Returns false, changing nothing, when there is no body to wait for: a null
 * body, an error, or HEAD, whose body Hono discards unread.
 */
function onBodyEnd(c: Context, onEnd: (cause?: unknown) => void): boolean {
  if (c.error || !c.res.body || c.req.method === 'HEAD') return false;
  let ended = false;
  const end = (cause?: unknown) => {
    if (ended) return;
    ended = true;
    onEnd(cause);
  };
  const res = c.res;
  const reader = res.body!.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          end();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        controller.error(error);
        end(error);
      }
    },
    cancel(reason) {
      end();
      return reader.cancel(reason);
    },
  });
  c.res = new Response(body, res);
  return true;
}

/**
 * The matched route pattern, e.g. `/api/users/:id` for an app mounted with
 * `.route()` or a `@hono/zod-openapi` route.
 *
 * The rule is autotel-adapters' `honoEndpointRoute`, shared with its Hono
 * middleware so both name a request the same way.
 *
 * `routePath()` reads the request through a Symbol private to one copy of
 * Hono, so it throws when the app was built with another copy (a duplicate in
 * `node_modules`, or a framework bundling its own). Hono 4's deprecated
 * `c.req.routePath` getter belongs to the copy that built the request, so it
 * still answers there; Hono 5 removed it, and the route is left empty. Reading
 * the route never fails the request.
 */
function matchedRoute(c: Context): string {
  try {
    return honoEndpointRoute(c, matchedRoutes(c)) ?? routePath(c);
  } catch {
    try {
      // oxlint-disable-next-line anti-slop/no-reflect-get, anti-slop/no-runtime-typeof -- Hono 4's getter, absent from Hono 5's types; this decodes it.
      const legacy: unknown = Reflect.get(c.req, 'routePath');
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- see above.
      return typeof legacy === 'string' ? legacy : '';
    } catch {
      return '';
    }
  }
}

/**
 * `error.type` for a failed request, or undefined for one that did not fail.
 *
 * Per the HTTP conventions: the exception's class when one was thrown, else
 * the status code as text for a 5xx. Set on the span and the duration metric,
 * so error rate can be read from either.
 */
function errorType(cause: unknown, status: number): string | undefined {
  if (cause !== undefined && cause !== null) {
    return cause instanceof Error
      ? cause.constructor?.name || cause.name || 'Error'
      : '_OTHER';
  }
  return status >= 500 ? String(status) : undefined;
}

export function otel(userConfig: OtelConfig = {}): MiddlewareHandler {
  const config = normalizeConfig(userConfig);
  const tracer = resolveTracer(config);
  const meter = resolveMeter(config);

  const metricsConfig: HttpMetricsConfig = {
    meter,
    captureRequestDuration: config.captureRequestDuration,
    captureActiveRequests: config.captureActiveRequests,
  };
  const requestDuration = createRequestDurationTracker(metricsConfig);
  const activeReqs = createActiveRequestsTracker(metricsConfig);

  const routeOf = (c: Context): string => {
    try {
      const resolved = config.getRoute?.(c);
      if (resolved) return resolved;
    } catch {
      // A failing resolver still leaves a usable span: fall back to the pattern.
    }
    return matchedRoute(c);
  };
  // Fails closed: a resolver that throws or returns '' leaves `url.full` off,
  // since falling back would export the URL it was there to redact.
  const urlFull = (c: Context): string | undefined => {
    if (!config.getUrlFull) return c.req.url;
    try {
      const resolved = config.getUrlFull(c);
      return resolved === undefined ? c.req.url : resolved || undefined;
    } catch {
      return undefined;
    }
  };
  const spanName = (c: Context) =>
    config.spanNameFactory?.(c) ?? `${c.req.method} ${routeOf(c)}`;

  return createMiddleware(async (c, next) => {
    trackHonoRoute(c);
    const method = c.req.method;

    const stableAttrs = {
      [HTTPAttributes.requestMethod]: method,
      [ServiceAttributes.name]: config.serviceName,
      [ServiceAttributes.version]: config.serviceVersion,
    };

    activeReqs?.increment(stableAttrs);
    const startTime = now();

    const deferredRequestHeaderAttributes: Record<string, string> = {};
    const reqHeaders = c.req.raw.headers;
    for (const [rawName, value] of reqHeaders.entries()) {
      const name = rawName.toLowerCase();
      if (config.requestHeaderSet.has(name)) {
        deferredRequestHeaderAttributes[httpRequestHeaderAttribute(name)] =
          value;
      }
    }

    // `escaped`: the throw left the middleware, so no response was built and
    // `c.res` is still Hono's default, which says nothing about the client's.
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a thrown value can be anything; errorType decodes it.
    const finalize = (span?: Span, thrown?: unknown, escaped = false) => {
      // Hono catches a handler's throw and keeps it on `c.error`, so `next()`
      // resolves; only an error thrown past Hono arrives as `thrown`.
      const cause = thrown ?? c.error;
      // A throw Hono turned into a 4xx (an HTTPException) is the client's
      // error, which the HTTP conventions leave unmarked on a server.
      const failure = escaped
        ? (errorType(cause, c.res.status) ?? '_OTHER')
        : thrown === undefined && c.res.status < 500
          ? undefined
          : errorType(cause, c.res.status);
      try {
        const status = c.res.status;

        if (span) {
          if (!escaped) {
            for (const [name, value] of c.res.headers.entries()) {
              const lower = name.toLowerCase();
              if (config.responseHeaderSet.has(lower)) {
                span.setAttribute(httpResponseHeaderAttribute(lower), value);
              }
            }
            span.setAttribute(HTTPAttributes.responseStatusCode, status);
          }
          if (failure) span.setAttribute(ERROR_TYPE, failure);
          if (escaped || status >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }
          if (cause) {
            try {
              // SAFETY: recordException accepts an Error or a description; a
              // route can throw anything, and the catch around this call covers
              // an implementation that rejects what it is given.
              span.recordException(cause as Error);
            } catch {
              // Ignore errors when recording exception
            }
            if (failure) {
              span.setStatus({
                code: SpanStatusCode.ERROR,
                message: cause instanceof Error ? cause.message : String(cause),
              });
            }
          }
        }
      } finally {
        activeReqs?.decrement(stableAttrs);
        const route = routeOf(c);
        span?.setAttribute(HTTPAttributes.route, route);
        span?.updateName(spanName(c));
        const durationSeconds = (now() - startTime) / 1000;
        const durationAttrs: Attributes = {
          ...stableAttrs,
          [HTTPAttributes.route]: route,
        };
        if (!escaped) {
          durationAttrs[HTTPAttributes.responseStatusCode] = c.res.status;
        }
        if (failure) durationAttrs[ERROR_TYPE] = failure;
        requestDuration.record(durationSeconds, durationAttrs);
      }
    };

    if (!tracer) {
      try {
        await next();
        if (onBodyEnd(c, (cause) => finalize(undefined, cause))) return;
        finalize();
      } catch (error) {
        finalize(undefined, error, true);
        throw error;
      }
      return;
    }

    const parent = propagation.extract(otelContext.active(), c.req.header());
    const startAttributes: Attributes = {
      ...stableAttrs,
      [HTTPAttributes.route]: matchedRoute(c),
    };
    const reportedUrl = urlFull(c);
    if (reportedUrl) startAttributes[URLAttributes.full] = reportedUrl;
    return tracer.startActiveSpan(
      spanName(c),
      {
        kind: SpanKind.SERVER,
        startTime: config.getTime?.(),
        attributes: startAttributes,
      },
      parent,
      async (span) => {
        let deferred = false;
        try {
          for (const [k, v] of Object.entries(
            deferredRequestHeaderAttributes,
          )) {
            span.setAttribute(k, v);
          }
          await next();
          // The response isn't sent when the handler returns (a streamed body
          // may run for minutes): end the span when the body has been sent.
          deferred = onBodyEnd(c, (cause) => {
            finalize(span, cause);
            span.end(config.getTime?.());
          });
          if (deferred) return;
          finalize(span);
        } catch (error) {
          finalize(span, error, true);
          throw error;
        } finally {
          if (!deferred) span.end(config.getTime?.());
        }
      },
    );
  });
}
