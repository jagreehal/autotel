import {
  type CurrentRegistration,
  type LiveRegistration,
  type RegisteredType,
  servedRegistration,
  unlessItThrows,
} from './registration.js';
import {
  handlerOwner,
  LOW_LEVEL,
  patchRequestHandlers,
  type RequestHandler,
} from './request-handlers';
import { type ResolvedConfig, wrapHandler } from './traced-handler';
import { asRecord, readProperty } from './values.js';

/**
 * The low-level `Server` API (`setRequestHandler(CallToolRequestSchema, …)`)
 * has no `registerTool` to wrap, so its request handlers are traced instead,
 * with the same spans as a registered tool. The name comes from the request,
 * as in `traceMcpHandler`.
 */
export function traceLowLevelHandlers(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a low-level Server of either SDK era; patchRequestHandlers decodes its private handler map.
  server: unknown,
  config: ResolvedConfig,
): void {
  patchRequestHandlers(
    server,
    LOW_LEVEL,
    [...LOW_LEVEL.keys()],
    (method, raw) => (request, extra) => {
      const facts = LOW_LEVEL.get(method)!(
        asRecord(readProperty(request, 'params')),
      );
      const traced = wrapHandler(
        facts.type,
        facts.name,
        (..._args: Parameters<RequestHandler>) => raw(request, extra),
        config,
        facts.type === 'resource' ? facts.name : undefined,
        undefined,
        true,
      );
      return traced(facts.payload, extra);
    },
  );
}

const WHOLE_REQUEST = {};

/** v1 answers an unknown tool with a result; v2 throws this code. */
const unknownName = () =>
  Object.assign(new Error('Not registered'), { code: -32_602 });

/** Gives one registered callback its span. */
export type TraceCallback = (
  type: RegisteredType,
  live: LiveRegistration,
  current: CurrentRegistration,
  callback: any,
) => (...args: any[]) => any;

/**
 * Trace an McpServer's requests from before the SDK checks them
 * (`traceWholeRequest`). The span belongs to the request, so a callback
 * passes it what it threw: the SDK turns that into a result.
 */
export function traceWholeRequests(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- an McpServer of either SDK era; patchRequestHandlers decodes its private handler map.
  server: unknown,
  config: ResolvedConfig,
): TraceCallback {
  const registrations = new Map<LiveRegistration, CurrentRegistration>();
  /** By the request's context, which the SDK hands the callback. */
  const thrown = new WeakMap<object, { error: unknown }>();

  patchRequestHandlers(
    handlerOwner(server),
    WHOLE_REQUEST,
    [...LOW_LEVEL.keys()],
    (method, raw) => async (request, extra) => {
      const { type, name, payload } = LOW_LEVEL.get(method)!(
        asRecord(readProperty(request, 'params')),
      );
      const served = unlessItThrows(() =>
        servedRegistration(server, type, name),
      );
      const current =
        served &&
        [...registrations].find(([live]) => live.registered === served)?.[1];
      const context = asRecord(extra);
      let answered: { result: unknown } | undefined;
      const traced = wrapHandler(
        type,
        name,
        async (..._args: unknown[]) => {
          const result = await raw(request, extra);
          if (readProperty(result, 'isError') !== true) return result;
          const failure = context && thrown.get(context);
          if (!failure && served) return result;
          answered = { result };
          throw failure ? failure.error : unknownName();
        },
        config,
        type === 'resource' ? name : undefined,
        current,
        current === undefined,
      );
      try {
        return await traced(payload, extra);
      } catch (error) {
        if (answered) return answered.result;
        throw error;
      }
    },
  );

  return (_type, live, current, callback) => {
    registrations.set(live, current);
    return async function (this: any, ...args: any[]) {
      const context = asRecord(args.at(-1));
      // A paused callback runs again in one request: only its last run counts.
      if (context) thrown.delete(context);
      try {
        // oxlint-disable-next-line anti-slop/no-reflect-apply -- the handler is the application's: it may have no `apply` of its own.
        return await Reflect.apply(callback, this, args);
      } catch (error) {
        if (context) thrown.set(context, { error });
        throw error;
      }
    };
  };
}
