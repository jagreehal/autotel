/**
 * `traceGenAI` — wrap a GenAI operation with canonical `gen_ai.*` instrumentation.
 *
 * Names the span per the operation-specific upstream rules, sets the
 * request-side attributes up front, and gives you helpers to record the
 * response, token usage, and estimated cost when the call returns.
 *
 * @example Chat completion
 * ```typescript
 * import { traceGenAI, recordGenAiResponse, recordGenAiUsage } from 'autotel-genai/trace';
 *
 * export const chat = traceGenAI({
 *   provider: 'openai',
 *   model: 'gpt-4o',
 *   operation: 'chat',
 *   temperature: 0.2,
 * })((ctx) => async (prompt: string) => {
 *   const res = await openai.chat.completions.create({
 *     model: 'gpt-4o',
 *     messages: [{ role: 'user', content: prompt }],
 *   });
 *   recordGenAiResponse(ctx, {
 *     model: res.model,
 *     id: res.id,
 *     finishReasons: res.choices.map((c) => c.finish_reason),
 *   });
 *   recordGenAiUsage(ctx, 'gpt-4o', {
 *     inputTokens: res.usage?.prompt_tokens,
 *     outputTokens: res.usage?.completion_tokens,
 *   });
 *   return res.choices[0].message.content;
 * });
 * ```
 */

import {
  context as otelContext,
  trace as otelTrace,
  SpanKind,
  SpanStatusCode,
  type AttributeValue,
  type Attributes,
  type Span,
} from '@opentelemetry/api';
import { withTracing, type TraceContext } from 'autotel';
import {
  genAiAgentAttributes,
  genAiRequestAttributes,
  genAiResponseAttributes,
  genAiToolAttributes,
  genAiUsageAttributes,
  genAiWorkflowAttributes,
  type GenAiAgentInput,
  type GenAiAttributeMap,
  type GenAiRequestInput,
  type GenAiResponseInput,
  type GenAiToolInput,
  type GenAiWorkflowInput,
} from './attributes.js';
import {
  estimateLLMCost,
  priceAsOf,
  unpricedServerTools,
  type EstimateCostOptions,
  type TokenUsage,
} from './cost.js';
import {
  hasActiveAgentInvocation,
  withActiveAgentInvocation,
  withGenAiMetricsOwner,
} from './invocation.js';
import { recordGenAiMetrics } from './metrics.js';
import {
  GEN_AI,
  GEN_AI_OPERATION,
  genAiOperationFamily,
  genAiSpanName,
  type GenAiOperationName,
} from './semconv.js';
import type { UnknownRecord } from './values.js';
import {
  asBoolean,
  asNumber,
  asString,
  errorTypeOf,
  isFunction,
} from './values.js';

/** Configuration for {@link traceGenAI}. */
export interface TraceGenAIConfig extends GenAiRequestInput {
  /** Operation kind; defaults to `chat`. */
  operation?: GenAiOperationName | (string & {});
  /** Agent metadata used for agent span names and attributes. */
  agent?: GenAiAgentInput;
  /** Tool metadata used for tool span names and attributes. */
  tool?: GenAiToolInput;
  /**
   * Workflow metadata for `invoke_workflow`: its name becomes
   * `gen_ai.agent.name` and the span name.
   */
  workflow?: GenAiWorkflowInput;
  /** Override the computed canonical span name. */
  spanName?: string;
  /** Extra attributes to set on the span (any namespace). */
  attributes?: GenAiAttributeMap;
  /**
   * Record the canonical GenAI metrics alongside the span. On by default, and
   * a no-op without a registered `MeterProvider`. Set `false` when something
   * upstream already emits `gen_ai.client.*` and you would double-count.
   */
  metrics?: boolean;
}

/**
 * What the metrics get to read: everything already on the span, overlaid with
 * what the handler wrote through `ctx`.
 *
 * Neither alone is enough. `getActiveTraceContext()` hands out a *new* context
 * object, so the documented ambient pattern
 * (`getActiveTraceContext()?.setAttribute('gen_ai.usage.input_tokens', n)`) —
 * and any helper that resolves the context itself — never passes through `ctx`.
 * The span in turn holds nothing when sampling declined to record, and metrics
 * are not sampled.
 */
function observed(seen: UnknownRecord): UnknownRecord {
  // SAFETY: a recording SDK span keeps the attributes set on it; the API type
  // does not declare them, and a non-recording span simply has none - see the
  // note on RecordedSpan below.
  const span = otelTrace.getActiveSpan() as RecordedSpan | undefined;
  return { ...span?.attributes, ...seen };
}

/**
 * A recording SDK span, which keeps the attributes set on it. The API `Span`
 * type does not declare them — they are absent on a non-recording span, hence
 * optional — and reading them is this module's business alone, so the shape is
 * named here rather than pulling in an SDK dependency.
 */
interface RecordedSpan extends Span {
  attributes?: Attributes;
}

/**
 * Record what is written through `ctx` into `seen`, and return the undo.
 *
 * The context is patched in place rather than wrapped: callers spread it
 * (`logger.info({ ...ctx }, 'llm call')`), and a `Object.create(ctx)` wrapper
 * spreads to nothing but the two overridden setters — no traceId, no spanId.
 */
function watchAttributes(ctx: TraceContext, seen: UnknownRecord): () => void {
  const { setAttribute, setAttributes } = ctx;
  ctx.setAttribute = (key: string, value: AttributeValue) => {
    seen[key] = value;
    setAttribute.call(ctx, key, value);
  };
  ctx.setAttributes = (attributes: Attributes) => {
    Object.assign(seen, attributes);
    setAttributes.call(ctx, attributes);
  };
  return () => {
    ctx.setAttribute = setAttribute;
    ctx.setAttributes = setAttributes;
  };
}

function defaultSpanIdentifier(config: TraceGenAIConfig): string | undefined {
  switch (config.operation) {
    case GEN_AI_OPERATION.EXECUTE_TOOL: {
      return config.tool?.name;
    }
    case GEN_AI_OPERATION.CREATE_AGENT:
    case GEN_AI_OPERATION.PLAN: {
      return config.agent?.name;
    }
    case GEN_AI_OPERATION.RETRIEVAL:
    case GEN_AI_OPERATION.CREATE_MEMORY:
    case GEN_AI_OPERATION.UPDATE_MEMORY:
    case GEN_AI_OPERATION.UPSERT_MEMORY:
    case GEN_AI_OPERATION.DELETE_MEMORY:
    case GEN_AI_OPERATION.SEARCH_MEMORY:
    case GEN_AI_OPERATION.CREATE_MEMORY_STORE:
    case GEN_AI_OPERATION.DELETE_MEMORY_STORE: {
      return undefined;
    }
  }
  if (genAiOperationFamily(config.operation) === 'invoke_agent') {
    return config.workflow?.workflowName ?? config.agent?.name;
  }
  return config.model;
}

/** The primitive values of `seen`: the only ones a metric attribute takes. */
function metricAttributes(seen: UnknownRecord): Attributes {
  const attributes: Attributes = {};
  for (const [key, value] of Object.entries(seen)) {
    const primitive = asString(value) ?? asNumber(value) ?? asBoolean(value);
    if (primitive !== undefined) attributes[key] = primitive;
  }
  return attributes;
}

/**
 * Build a traced GenAI factory. Pass a factory `(ctx) => (...args) => result`;
 * the returned function runs that handler inside a span carrying the canonical
 * request attributes.
 */
export function traceGenAI(config: TraceGenAIConfig) {
  const operation = config.operation ?? GEN_AI_OPERATION.CHAT;
  const spanName =
    config.spanName ??
    genAiSpanName(operation, defaultSpanIdentifier({ ...config, operation }));
  const requestAttributes = genAiRequestAttributes({ ...config, operation });
  const family = genAiOperationFamily(operation);
  // Inference and embeddings are client calls to a model; every other
  // operation runs in process.
  const spanKind =
    family === 'inference' || family === 'embeddings'
      ? SpanKind.CLIENT
      : SpanKind.INTERNAL;
  const invokesAgent = family === 'invoke_agent';
  // A model call this wrapper measures may also reach an observer (the AI SDK
  // integration, say); the marker lets the observer leave the metrics here.
  const ownsLeafMetrics =
    config.metrics !== false &&
    (family === 'inference' || family === 'embeddings');
  // The spec says internal agent spans (`invoke_agent`,
  // `invoke_workflow`, `plan`) MUST NOT carry `gen_ai.agent.id`; only
  // `create_agent` (the created agent's stable id) keeps it.
  const agentSpanIsInternal =
    invokesAgent || operation === GEN_AI_OPERATION.PLAN;
  const agentAttributes = config.agent
    ? genAiAgentAttributes(config.agent, { internal: agentSpanIsInternal })
    : {};
  const toolAttributes = config.tool ? genAiToolAttributes(config.tool) : {};
  const workflowAttributes = config.workflow
    ? genAiWorkflowAttributes(config.workflow)
    : {};

  const emitMetrics = (watched: UnknownRecord, startedAt: number): void => {
    if (config.metrics === false) return;

    const seen = observed(watched);
    recordGenAiMetrics({
      durationSeconds: (Date.now() - startedAt) / 1000,
      attributes: metricAttributes(seen),
      inputTokens: asNumber(seen[GEN_AI.USAGE_INPUT_TOKENS]),
      outputTokens: asNumber(seen[GEN_AI.USAGE_OUTPUT_TOKENS]),
      cacheReadInputTokens: asNumber(
        seen[GEN_AI.USAGE_CACHE_READ_INPUT_TOKENS],
      ),
      cacheWriteInputTokens: asNumber(
        seen[GEN_AI.USAGE_CACHE_WRITE_INPUT_TOKENS],
      ),
      reasoningOutputTokens: asNumber(
        seen[GEN_AI.USAGE_REASONING_OUTPUT_TOKENS],
      ),
      costUsd: asNumber(seen[GEN_AI.USAGE_COST_USD]),
      timeToFirstChunk: asNumber(seen[GEN_AI.RESPONSE_TIME_TO_FIRST_CHUNK]),
    });
  };

  return <TArgs extends unknown[], TReturn>(
    factory: (ctx: TraceContext) => (...args: TArgs) => Promise<TReturn>,
  ): ((...args: TArgs) => Promise<TReturn>) => {
    if (!isFunction(factory)) {
      throw new TypeError(
        'traceGenAI: expected a factory (ctx) => (...args) => result',
      );
    }
    // SAFETY: `withTracing` returns the handler it wraps with the same
    // arguments and result, which is the shape the factory declared.
    return withTracing<TArgs, TReturn>({ name: spanName, spanKind })(
      (ctx: TraceContext) => {
        // Watch what the handler writes so the metrics can carry the token
        // counts, cost and streaming timings the helpers put on the span. The
        // alternative is asking callers to report the same numbers twice.
        //
        // The context is patched in place rather than wrapped: `withTracing`
        // builds a fresh one per call, and callers spread it
        // (`logger.info({ ...ctx })`), which a derived object would reduce to
        // the two overridden setters — no traceId, no spanId.
        const seen: UnknownRecord = {};
        const unwatch =
          config.metrics === false ? () => {} : watchAttributes(ctx, seen);

        // Only the outermost in-process invocation is the root; the spec asks
        // nested ones to leave the attribute unset rather than `false`.
        const isRootInvocation =
          invokesAgent && !hasActiveAgentInvocation(otelContext.active());
        ctx.setAttributes({
          ...requestAttributes,
          ...agentAttributes,
          ...toolAttributes,
          ...workflowAttributes,
          ...config.attributes,
        });
        if (isRootInvocation) {
          ctx.setAttribute(GEN_AI.AGENT_INVOCATION_ROOT, true);
        }
        const handler = factory(ctx);
        if (!isFunction(handler)) {
          throw new TypeError(
            'traceGenAI: factory must return a function; expected (ctx) => (...args) => result',
          );
        }
        // A real function, not an arrow: `withTracing` forwards the receiver
        // with `fn.call(this, ...)` so a traced method still sees its object.
        return async function (
          this: ThisParameterType<typeof handler>,
          ...args: TArgs
        ) {
          const startedAt = Date.now();
          try {
            let runContext = otelContext.active();
            if (invokesAgent) {
              runContext = withActiveAgentInvocation(runContext);
            }
            if (ownsLeafMetrics) {
              runContext = withGenAiMetricsOwner(runContext, family);
            }
            const result = await otelContext.with(runContext, () =>
              handler.call(this, ...args),
            );
            emitMetrics(seen, startedAt);
            return result;
          } catch (error) {
            // The spec requires `error.type` on a failed GenAI operation, and
            // every duration metric splits on it.
            ctx.setAttribute('error.type', errorTypeOf(error));
            emitMetrics(seen, startedAt);
            throw error;
          } finally {
            unwatch();
          }
        };
      },
    ) as (...args: TArgs) => Promise<TReturn>;
  };
}

/** Alias for {@link traceGenAI}, kept for LLM-call ergonomics. */
export const traceLLM = traceGenAI;

/**
 * Mark the operation failed because its result says so, with nothing thrown: a
 * tool result flagged as an error, such as an MCP `isError`. Sets
 * `error.type` to `_OTHER` and ERROR status; call it from the handler of a
 * `traceGenAI` wrapper so the metrics carry the same `error.type`.
 */
export function recordGenAiErrorResult(
  ctx: Pick<TraceContext, 'setAttribute' | 'setStatus'>,
): void {
  ctx.setAttribute('error.type', '_OTHER');
  ctx.setStatus({ code: SpanStatusCode.ERROR });
}

/** Record canonical `gen_ai.response.*` attributes on the active span. */
export function recordGenAiResponse(
  ctx: Pick<TraceContext, 'setAttributes'>,
  input: GenAiResponseInput,
): void {
  const attrs = genAiResponseAttributes(input);
  if (Object.keys(attrs).length > 0) ctx.setAttributes(attrs);
}

/**
 * Record canonical `gen_ai.usage.*` token attributes and the estimated
 * `gen_ai.usage.cost.usd`. Returns the estimated cost (or `undefined` when the
 * model has no known pricing). Pass `recordCost: false` to skip cost estimation.
 */
export function recordGenAiUsage(
  ctx: Pick<TraceContext, 'setAttributes'>,
  model: string,
  usage: TokenUsage,
  options?: EstimateCostOptions & { recordCost?: boolean },
): number | undefined {
  const declined = options?.recordCost === false;
  const cost = declined ? undefined : estimateLLMCost(model, usage, options);
  // Only reported when a price was wanted: a caller who declined the cost is
  // not missing one, and cannot have an incomplete one either.
  const unpriced = declined ? [] : unpricedServerTools(model, usage, options);
  const attrs = genAiUsageAttributes({
    ...usage,
    costUsd: cost,
    unpricedModel: !declined && cost === undefined ? model : undefined,
    priceAsOf: cost === undefined ? undefined : priceAsOf(model, options),
    unpricedServerTools: unpriced.length > 0 ? unpriced : undefined,
  });
  if (Object.keys(attrs).length > 0) ctx.setAttributes(attrs);
  return cost;
}
