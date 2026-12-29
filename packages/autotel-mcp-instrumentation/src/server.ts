import { trackRequest, trackRequests } from './analytics';
import { currentCall } from './call-event';
import { carryClientIdentity } from './client-identity.js';
import { traceEventsHandlers } from './events';
import { timeToolLists } from './list-timing.js';
import { DEFINITION_FIELDS } from './manifest-digest.js';
import {
  type CurrentRegistration,
  type LiveRegistration,
  definitionNow,
  followUpdates,
  hasGetter,
  manifestAssessmentOf,
  outputCheckOf,
  ownDefinition,
  registryKey,
  wrapOnce,
} from './registration.js';
import { readCallPayload, readRequestFacts } from './request-facts';
import { noteRequestedNames } from './request-handlers';
import {
  type TraceCallback,
  traceLowLevelHandlers,
  traceWholeRequests,
} from './request-tracing';
import type { McpToolAnnotations } from './security.js';
import { GET_MORE_TOOLS, installTaskHandles } from './task-handles';
import { traceExtensionHandlers } from './tasks-skills';
import {
  getMethodName,
  type ResolvedConfig,
  wrapHandler,
} from './traced-handler';
import { type McpInstrumentationConfig, resolveConfig } from './types';
import {
  asRecord,
  asString,
  callIfPresent,
  callMethod,
  isFunction,
  member,
  readProperty,
} from './values.js';

/** The SDK's getClientVersion on an McpServer (`.server`) or a low-level Server. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns -- an McpServer or low-level Server of either SDK era, and getClientVersion's SDK-owned result; both shapes vary by SDK version.
function connectionClientOf(server: unknown): () => unknown {
  return () => {
    for (const s of [readProperty(server, 'server'), server]) {
      const owner = asRecord(s);
      const get = readProperty(owner, 'getClientVersion');
      if (owner && isFunction(get)) return callMethod(get, owner, []);
    }
    return;
  };
}

/**
 * A span per callback, starting when the SDK calls it. The SDK checks a tool's
 * result after the callback, so the check runs here, inside the span.
 */
function traceCallbacks(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- an McpServer of either SDK era; outputCheckOf decodes the part it uses.
  server: unknown,
  config: ResolvedConfig,
): TraceCallback {
  const checkOutput = outputCheckOf(server);
  return (type, live, current, callback) =>
    wrapHandler(
      type,
      live.name,
      type === 'tool' && checkOutput
        ? async function (this: any, ...args: any[]) {
            // oxlint-disable-next-line anti-slop/no-reflect-apply -- the handler is the application's: it may have no `apply` of its own.
            const result = await Reflect.apply(callback, this, args);
            await checkOutput(live, result);
            return result;
          }
        : callback,
      config,
      live.resourceUri,
      current,
    );
}

/** What {@link traceMcpHandler} is tracing. */
export interface TraceMcpHandlerOptions {
  type: 'tool' | 'resource' | 'prompt';
  /**
   * Tool or prompt name, or the resource URI. A tool or prompt name also
   * labels the duration metric, so keep it low-cardinality.
   */
  name: string;
  /**
   * Resource URI (`mcp.resource.uri`) on the span; defaults to `name`. The
   * duration metric leaves it out, since it may expand a template.
   */
  resourceUri?: string;
  annotations?: McpToolAnnotations;
  config?: McpInstrumentationConfig;
}

/**
 * Trace one MCP handler with the same spans, attributes and metrics as
 * {@link instrumentMcpServer}, for frameworks that expose a request hook
 * instead of the SDK's `registerTool` / `registerResource` / `registerPrompt`
 * (Skybridge middleware, for example).
 *
 * The handler is called with the arguments the wrapper receives. Pass the
 * request context (v2 `ServerContext` or v1 `RequestHandlerExtra`) as the last
 * argument so the span is parented to the caller's `_meta` trace context.
 */
export function traceMcpHandler<A extends unknown[], R>(
  handler: (...args: A) => R,
  options: TraceMcpHandlerOptions,
): (...args: A) => Promise<Awaited<R>> {
  // A request hook sees no tool description, so no manifest assessment.
  const config = resolveConfig(options.config);
  const traced = wrapHandler(
    options.type,
    options.name,
    handler,
    config,
    options.resourceUri,
    { annotations: () => options.annotations },
    true,
  );
  return async (...args: A): Promise<Awaited<R>> => {
    // Inside an instrumented server, that request's own event covers this.
    if (!config.trackCalls || currentCall()) return await traced(...args);
    const facts = readRequestFacts(args);
    return await trackRequest(
      {
        method: getMethodName(options.type),
        request: {
          params: {
            name: options.name,
            uri: options.resourceUri ?? options.name,
            arguments: readCallPayload(args, facts),
          },
        },
        extra: args[facts.contextIndex ?? -1],
        config: { ...config, identify: options.config?.identify },
        connection: { listed: new Map() },
      },
      () => traced(...args),
    );
  };
}

/**
 * Instrument an MCP server with automatic OpenTelemetry tracing
 *
 * Creates spans following the OTel MCP semantic conventions:
 * - Span names: `tools/call get_weather`, `resources/read config://app`
 * - Span kind: SERVER
 * - Attributes: `mcp.method.name`, `gen_ai.tool.name`, `error.type`, etc.
 *
 * @param server - The MCP server instance to instrument
 * @param config - Instrumentation configuration options
 * @returns Instrumented server (proxy)
 *
 * @example
 * ```typescript
 * import { McpServer } from '@modelcontextprotocol/server';
 * import { instrumentMcpServer } from 'autotel-mcp-instrumentation/server';
 * import { init } from 'autotel';
 *
 * init({ service: 'mcp-server', endpoint: 'http://localhost:4318' });
 *
 * // MCP 2026-07-28 builds a server per request, so instrument inside the
 * // factory you hand to `createMcpHandler` / `serveStdio`.
 * const createServer = () => {
 *   const server = new McpServer({ name: 'weather', version: '1.0.0' });
 *   const instrumented = instrumentMcpServer(server, {
 *     networkTransport: 'tcp',
 *     captureToolArgs: true,
 *   });
 *
 *   instrumented.registerTool('get_weather', { ... }, async (args, ctx) => {
 *     // Automatically traced, parented to the client's span via ctx.mcpReq._meta
 *   });
 *
 *   return instrumented;
 * };
 * ```
 */
// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- public generic constraint: narrowing it would reject SDK instances typed without an index signature and change what ReturnType<typeof instrumentMcpServer> gives callers.
export function instrumentMcpServer<T extends Record<string, any>>(
  server: T,
  config?: McpInstrumentationConfig,
): T {
  const mergedConfig: ResolvedConfig = {
    ...resolveConfig(config),
    connectionClient: connectionClientOf(server),
  };
  // Tracing first, so request-level task handles wrap the traced handler and
  // their facts are in context when its span starts.
  const lowLevel = !isFunction(member(server, 'registerTool'));
  const traceCallback: TraceCallback =
    !lowLevel && config?.traceWholeRequest
      ? traceWholeRequests(server, mergedConfig)
      : traceCallbacks(server, mergedConfig);
  if (lowLevel) traceLowLevelHandlers(server, mergedConfig);
  else noteRequestedNames(server);
  timeToolLists(server);
  traceEventsHandlers(server, mergedConfig);
  traceExtensionHandlers(server, mergedConfig);
  if (config)
    installTaskHandles(server, config, (handler) =>
      wrapHandler('tool', GET_MORE_TOOLS, handler, mergedConfig),
    );
  // Last, so it sees each request as it arrived and each answer as it leaves.
  trackRequests(server, { ...mergedConfig, identify: config?.identify });

  return new Proxy(server, {
    get(target, prop) {
      const value = member(target, prop);

      // Stateless Streamable HTTP: keep the client's identity across requests.
      if (
        prop === 'connect' &&
        isFunction(value) &&
        mergedConfig.statelessClientIdentity
      ) {
        return function wrappedConnect(this: any, ...args: unknown[]) {
          carryClientIdentity(args[0]);
          return callMethod(value, target, args);
        };
      }

      // Wrap registerTool (McpServer API: name, config, handler)
      if (prop === 'registerTool' && isFunction(value)) {
        return function wrappedRegisterTool(
          this: any,
          name: string,
          toolConfig: any,
          handler: any,
        ) {
          const live: LiveRegistration = { name };
          const definition = (fields?: string[]) =>
            definitionNow(toolConfig, live.registered, fields);
          const current: CurrentRegistration = {
            live,
            // SAFETY: applyToolAnnotations reads each hint through asBoolean, so
            // an annotations value of any other shape sets nothing.
            annotations: () =>
              definitionNow(toolConfig, live.registered, ['annotations'])
                .annotations as McpToolAnnotations | undefined,
            manifestAssessment: manifestAssessmentOf(
              'tool',
              live,
              definition,
              mergedConfig,
            ),
          };
          const wrap = wrapOnce((callback) =>
            traceCallback('tool', live, current, callback),
          );

          const registered = callMethod(value, target, [
            name,
            toolConfig,
            wrap(handler),
          ]);
          followUpdates(live, registered, wrap, (expected) =>
            registryKey(target, '_registeredTools', live, expected),
          );
          return registered;
        };
      }

      // Wrap registerResource (McpServer API: name, uriOrTemplate, config, readCallback)
      if (prop === 'registerResource' && isFunction(value)) {
        return function wrappedRegisterResource(
          this: any,
          name: string,
          uriOrTemplate: any,
          resourceConfig: any,
          readCallback: any,
        ) {
          const uri = asString(uriOrTemplate) ?? name;
          const live: LiveRegistration = {
            name,
            resourceUri: uri,
          };
          const metadata = () =>
            'metadata' in (asRecord(live.registered) ?? {})
              ? readProperty(live.registered, 'metadata')
              : resourceConfig;
          const manifestAssessment = manifestAssessmentOf(
            'resource',
            live,
            // A listing spreads a resource's `metadata`, which `update()`
            // replaces whole, over its name and URI.
            (fields = DEFINITION_FIELDS, uriAlias) => {
              const own = metadata();
              const listed = ownDefinition(own, [...fields, 'name']);
              const others = Object.keys(asRecord(own) ?? {}).filter(
                (key) => !(key in listed),
              );
              if (fields.includes('metadata') && others.length > 0)
                listed.metadata = ownDefinition(own, others);
              const template =
                readProperty(live.registered, 'resourceTemplate') ??
                uriOrTemplate;
              if (asString(uriOrTemplate) === undefined)
                listed.uriTemplate ??= callIfPresent(
                  readProperty(template, 'uriTemplate'),
                  'toString',
                );
              else listed.uri ??= uriAlias ?? live.resourceUri;
              return listed;
            },
            mergedConfig,
            // The SDK reads none of it before a listing does.
            () => !hasGetter(metadata()),
          );
          const current = { live, manifestAssessment };
          const wrap = wrapOnce((callback) =>
            traceCallback('resource', live, current, callback),
          );

          const registered = callMethod(value, target, [
            name,
            uriOrTemplate,
            resourceConfig,
            wrap(readCallback),
          ]);
          followUpdates(
            live,
            registered,
            wrap,
            (expected) =>
              registryKey(target, '_registeredResources', live, expected) ??
              // The first that matches a URI answers it.
              registryKey(target, '_registeredResourceTemplates', live),
          );
          return registered;
        };
      }

      // Wrap registerPrompt (McpServer API: name, config, cb)
      if (prop === 'registerPrompt' && isFunction(value)) {
        return function wrappedRegisterPrompt(
          this: any,
          name: string,
          promptConfig: any,
          cb: any,
        ) {
          const live: LiveRegistration = { name };
          const manifestAssessment = manifestAssessmentOf(
            'prompt',
            live,
            (fields) => definitionNow(promptConfig, live.registered, fields),
            mergedConfig,
          );
          const current = { live, manifestAssessment };
          const wrap = wrapOnce((callback) =>
            traceCallback('prompt', live, current, callback),
          );

          const registered = callMethod(value, target, [
            name,
            promptConfig,
            wrap(cb),
          ]);
          followUpdates(live, registered, wrap, (expected) =>
            registryKey(target, '_registeredPrompts', live, expected),
          );
          return registered;
        };
      }

      return value;
    },
  });
}
