/**
 * `createGenAiObserver` — turn a stream of GenAI lifecycle events into a
 * canonical `gen_ai.*` span tree.
 *
 * A complement to {@link traceGenAI}: where the wrapper instruments code you
 * own, the observer instruments a framework that emits its own event stream.
 * Subscribe it once and feed every event through it; it reconstructs the span
 * hierarchy, estimates cost, force-closes abandoned children, and keeps
 * sensitive content off spans unless you opt in.
 *
 * Scope: this adapter records span attributes and the per-operation GenAI
 * metrics (durations, token histograms and usage counters; tokens from leaf
 * `chat` spans only). A model call inside a `traceGenAI` wrapper of the same
 * operation family is left to the wrapper's metrics. It deliberately does not
 * emit the `gen_ai.*` log events (`inference.operation.details`,
 * `operation.exception`) that `recordInferenceDetails` provides — the source
 * event stream already carries that detail.
 *
 * @example
 * ```ts
 * const observe = createGenAiObserver();
 * observe({ type: 'agent.start', id: 'a1', agent: { name: 'planner' } });
 * observe({ type: 'chat.start', id: 'c1', parentId: 'a1',
 *           request: { provider: 'openai', model: 'gpt-4o' } });
 * observe({ type: 'chat.end', id: 'c1',
 *           usage: { inputTokens: 412, outputTokens: 87 } });
 * observe({ type: 'agent.end', id: 'a1' });
 * ```
 */

import {
  context as otelContext,
  SpanKind,
  SpanStatusCode,
  trace as otelTrace,
  type Attributes,
  type Context,
  type Span,
  type SpanOptions,
  type TimeInput,
} from '@opentelemetry/api';
import { track as trackEvent } from 'autotel';
import {
  genAiAgentAttributes,
  genAiRequestAttributes,
  genAiResponseAttributes,
  genAiToolAttributes,
  genAiUsageAttributes,
  genAiWorkflowAttributes,
  type GenAiAttributeMap,
} from '../attributes.js';
import { estimateLLMCost, priceAsOf, type TokenUsage } from '../cost.js';
import {
  recordEvaluationResult,
  setGenAiContent,
  type GenAiContentSink,
} from '../events.js';
import { genAiMetricsOwned, hasActiveAgentInvocation } from '../invocation.js';
import { recordGenAiMetrics } from '../metrics.js';
import {
  GEN_AI,
  GEN_AI_OPERATION,
  genAiOperationFamily,
  genAiSpanName,
} from '../semconv.js';
import {
  recordInputProvenance,
  recordMemoryAccess,
  recordPlanStep,
  recordRenderOutput,
} from '../agent/agent-security.js';
import { agentContextFromSpan } from '../agent/context.js';
import { asString, errorTypeOf } from '../values.js';
import { SpanRegistry } from './span-registry.js';
import type {
  ChatEndEvent,
  AgentEndEvent,
  AgentStartEvent,
  ChatStartEvent,
  GenAiObserver,
  GenAiObserverEvent,
  GenAiObserverOptions,
  SpanEnd,
  ToolEndEvent,
  ToolStartEvent,
} from './types.js';

const ORPHAN_MESSAGE =
  'Parent ended before this span received its terminal event.';

/** The `*.start` half of the event union — the events that open a span. */
type StartEvent = Extract<GenAiObserverEvent, { type: `${string}.start` }>;

/** What a span's metrics need, gathered as the span is decorated. */
interface MetricState {
  /** Every attribute set on the span, read at end by `recordGenAiMetrics`. */
  attributes: Attributes;
  startMs: number;
  remote: boolean;
  /** An enclosing `traceGenAI` already records this call's metrics. */
  owned: boolean;
  usage?: TokenUsage;
  costUsd?: number;
  timeToFirstChunk?: number;
}

export function createGenAiObserver(
  options: GenAiObserverOptions = {},
): GenAiObserver {
  const tracer =
    options.tracer ?? otelTrace.getTracer('autotel-genai/observer');
  const registry = new SpanRegistry();

  /**
   * Parent context: a tracked parent span, else the resolver, else whatever is
   * already active.
   *
   * The ambient fallback is what keeps a model call inside the span the caller
   * opened around it. A framework that emits its events from application code,
   * as the AI SDK does, is running inside that span's context, and detaching
   * from it strands every generation in a trace of its own. Backends that group
   * strictly by trace id, Langfuse included, then show the pipeline and the
   * model calls it made as unrelated traces.
   *
   * Pass `resolveParentContext: () => undefined` to opt back into detached
   * roots for an event stream that arrives from a queue or a background worker,
   * where the ambient context belongs to something unrelated.
   */
  function parentContext(event: StartEvent): Context | undefined {
    const parentSpan = event.parentId
      ? registry.spanFor(event.parentId)
      : undefined;
    if (parentSpan) return otelTrace.setSpan(otelContext.active(), parentSpan);
    if (options.resolveParentContext)
      return options.resolveParentContext(event);
    return otelContext.active();
  }

  /** Spans that run inside an in-process agent invocation, themselves included. */
  const invoking = new WeakMap<Span, boolean>();
  const metricState = new WeakMap<Span, MetricState>();

  /**
   * Set attributes on the span and keep them for its metrics: a span the
   * sampler dropped records no attributes, and metrics are not sampled.
   */
  function track(span: Span, attributes: Attributes): void {
    span.setAttributes(attributes);
    const state = metricState.get(span);
    if (state) Object.assign(state.attributes, attributes);
  }

  /**
   * Start a span, register it under its parent, and return it. An in-process
   * `invocation` with no invocation above it, in this stream or the ambient
   * context, is the root one.
   */
  function start(
    event: StartEvent,
    name: string,
    kind: SpanKind,
    attributes: GenAiAttributeMap,
    invocation = false,
  ): Span {
    const parent = parentContext(event);
    const parentSpan = event.parentId
      ? registry.spanFor(event.parentId)
      : undefined;
    const inside = parentSpan
      ? invoking.get(parentSpan) === true
      : parent !== undefined && hasActiveAgentInvocation(parent);
    const spanOptions: SpanOptions = {
      kind,
      attributes:
        invocation && !inside
          ? { ...attributes, [GEN_AI.AGENT_INVOCATION_ROOT]: true }
          : attributes,
      startTime: event.startTime,
      links: event.links,
      root: parent === undefined,
    };
    const span = tracer.startSpan(name, spanOptions, parent);
    invoking.set(span, invocation || inside);
    const family = genAiOperationFamily(
      asString(attributes[GEN_AI.OPERATION_NAME]),
    );
    metricState.set(span, {
      attributes: { ...spanOptions.attributes },
      startMs: timeMs(event.startTime),
      remote: event.type === 'agent.start' && event.remote === true,
      owned: parent !== undefined && genAiMetricsOwned(parent, family),
    });
    registry.add(event.id, span, event.parentId);
    options.onSpanStart?.(event.id, span);
    return span;
  }

  /**
   * Close the span for `event.id`: first force-close any descendant whose
   * terminal event never arrived, then decorate, set status, and end.
   */
  function end(event: SpanEnd, decorate?: (span: Span) => void): void {
    const span = registry.take(event.id);
    if (!span) return;
    registry.reapDescendants(event.id, ORPHAN_MESSAGE, event.endTime);
    decorate?.(span);
    if (event.error !== undefined) {
      const message = errorMessage(event);
      track(span, { 'error.type': errorTypeOf(event.error) });
      span.setStatus({ code: SpanStatusCode.ERROR, message });
      // The SDK normalizes a string or Error; hand it the original Error when
      // we have one, otherwise the message we already derived.
      span.recordException(
        event.error instanceof Error ? event.error : (message ?? 'error'),
      );
    }
    span.end(event.endTime);
    recordMetrics(span, event.endTime);
  }

  /**
   * The per-operation metrics for a closed span. Usage arrives only on leaf
   * `chat` spans, so agent and workflow spans record durations alone.
   */
  function recordMetrics(span: Span, endTime: TimeInput | undefined): void {
    const state = metricState.get(span);
    metricState.delete(span);
    if (!state || state.owned) return;
    recordGenAiMetrics({
      durationSeconds: Math.max(0, timeMs(endTime) - state.startMs) / 1000,
      attributes: state.attributes,
      inputTokens: state.usage?.inputTokens,
      outputTokens: state.usage?.outputTokens,
      cacheReadInputTokens: state.usage?.cacheReadInputTokens,
      cacheWriteInputTokens: state.usage?.cacheCreationInputTokens,
      reasoningOutputTokens: state.usage?.reasoningOutputTokens,
      costUsd: state.costUsd,
      timeToFirstChunk: state.timeToFirstChunk,
      remote: state.remote,
    });
  }

  /** Run the privacy gate; without it, content is always omitted. */
  function approvedContent(
    event: GenAiObserverEvent,
  ): GenAiObserverEvent | undefined {
    if (!options.exportContent) return undefined;
    try {
      return options.exportContent({ ...event });
    } catch (error) {
      console.error('[autotel-genai:observer] exportContent failed:', error);
      return undefined;
    }
  }

  function applyAgentStart(span: Span, event: AgentStartEvent): void {
    const content = approvedContent(event);
    if (content?.type !== 'agent.start') return;
    setGenAiContent(spanSink(span), {
      inputMessages: content.inputMessages,
      systemInstructions: content.systemInstructions,
    });
  }

  function applyAgentEnd(span: Span, event: AgentEndEvent): void {
    const content = approvedContent(event);
    if (content?.type !== 'agent.end') return;
    setGenAiContent(spanSink(span), {
      outputMessages: content.outputMessages,
    });
  }

  function applyChatStart(span: Span, event: ChatStartEvent): void {
    const content = approvedContent(event);
    if (content?.type !== 'chat.start') return;
    setGenAiContent(spanSink(span), {
      inputMessages: content.inputMessages,
      systemInstructions: content.systemInstructions,
      toolDefinitions: content.toolDefinitions,
    });
  }

  function applyChatEnd(span: Span, event: ChatEndEvent): void {
    const state = metricState.get(span);
    if (event.response) {
      track(span, genAiResponseAttributes(event.response));
      if (state) state.timeToFirstChunk = event.response.timeToFirstChunk;
    }
    if (event.usage) {
      const costModel = event.costModel ?? event.response?.model;
      const costUsd = costModel
        ? estimateLLMCost(costModel, event.usage, { pricing: options.pricing })
        : undefined;
      if (state) {
        state.usage = event.usage;
        state.costUsd = costUsd;
      }
      track(
        span,
        genAiUsageAttributes({
          ...event.usage,
          costUsd,
          // An absent cost reads as a free call. Say which model had no price
          // instead, the way `recordGenAiUsage` and the agent runtime do.
          unpricedModel:
            costModel !== undefined && costUsd === undefined
              ? costModel
              : undefined,
          priceAsOf:
            costModel !== undefined && costUsd !== undefined
              ? priceAsOf(costModel, { pricing: options.pricing })
              : undefined,
        }),
      );
    }
    if (event.streaming) {
      const { timeToFinish, outputTokensPerSecond, timePerOutputChunk } =
        event.streaming;
      const streamingAttrs: GenAiAttributeMap = {};
      if (timeToFinish !== undefined) {
        streamingAttrs[GEN_AI.RESPONSE_TIME_TO_FINISH] = timeToFinish;
      }
      if (outputTokensPerSecond !== undefined) {
        streamingAttrs[GEN_AI.RESPONSE_OUTPUT_TOKENS_PER_SECOND] =
          outputTokensPerSecond;
      }
      if (timePerOutputChunk !== undefined) {
        streamingAttrs[GEN_AI.RESPONSE_TIME_PER_OUTPUT_CHUNK] =
          timePerOutputChunk;
      }
      span.setAttributes(streamingAttrs);
    }
    if (event.evaluations?.length) {
      const { evaluations } = event;
      otelContext.with(otelTrace.setSpan(otelContext.active(), span), () => {
        for (const evaluation of evaluations)
          recordEvaluationResult({ track: trackEvent }, evaluation);
      });
    }
    const content = approvedContent(event);
    if (content?.type === 'chat.end') {
      setGenAiContent(spanSink(span), {
        outputMessages: content.outputMessages,
      });
    }
  }

  function applyToolStart(span: Span, event: ToolStartEvent): void {
    const content = approvedContent(event);
    if (content?.type !== 'tool.start') return;
    span.setAttributes(
      genAiToolAttributes({ callArguments: content.callArguments }),
    );
  }

  function applyToolEnd(span: Span, event: ToolEndEvent): void {
    if (event.isErrorResult && event.error === undefined) {
      // A result that reports a failure carries no exception and no class.
      track(span, { 'error.type': '_OTHER' });
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    const content = approvedContent(event);
    if (content?.type !== 'tool.end') return;
    span.setAttributes(genAiToolAttributes({ callResult: content.callResult }));
  }

  function stampOnParent(
    parentId: string,
    apply: (ctx: ReturnType<typeof agentContextFromSpan>) => void,
  ): void {
    const parent = registry.spanFor(parentId);
    if (!parent) return;
    apply(agentContextFromSpan(parent));
  }

  return (event: GenAiObserverEvent): void => {
    switch (event.type) {
      case 'workflow.start': {
        start(
          event,
          genAiSpanName(
            GEN_AI_OPERATION.INVOKE_WORKFLOW,
            event.workflow.workflowName,
          ),
          SpanKind.INTERNAL,
          {
            [GEN_AI.OPERATION_NAME]: GEN_AI_OPERATION.INVOKE_WORKFLOW,
            ...genAiWorkflowAttributes(event.workflow),
          },
          true,
        );
        return;
      }
      case 'agent.start': {
        const internal = !event.remote;
        const attributes: GenAiAttributeMap = {
          [GEN_AI.OPERATION_NAME]: GEN_AI_OPERATION.INVOKE_AGENT,
        };
        if (event.provider) attributes[GEN_AI.PROVIDER_NAME] = event.provider;
        Object.assign(
          attributes,
          genAiAgentAttributes(event.agent, { internal }),
        );
        const span = start(
          event,
          genAiSpanName(GEN_AI_OPERATION.INVOKE_AGENT, event.agent.name),
          internal ? SpanKind.INTERNAL : SpanKind.CLIENT,
          attributes,
          internal,
        );
        applyAgentStart(span, event);
        return;
      }
      case 'chat.start': {
        const operation = event.request.operation ?? GEN_AI_OPERATION.CHAT;
        const span = start(
          event,
          genAiSpanName(operation, event.request.model),
          SpanKind.CLIENT,
          genAiRequestAttributes({ ...event.request, operation }),
        );
        applyChatStart(span, event);
        return;
      }
      case 'tool.start': {
        const span = start(
          event,
          genAiSpanName(GEN_AI_OPERATION.EXECUTE_TOOL, event.tool.name),
          SpanKind.INTERNAL,
          {
            [GEN_AI.OPERATION_NAME]: GEN_AI_OPERATION.EXECUTE_TOOL,
            ...genAiToolAttributes(event.tool),
          },
        );
        applyToolStart(span, event);
        return;
      }
      case 'workflow.end': {
        end(event);
        return;
      }
      case 'agent.end': {
        end(event, (span) => applyAgentEnd(span, event));
        return;
      }
      case 'chat.end': {
        end(event, (span) => applyChatEnd(span, event));
        return;
      }
      case 'tool.end': {
        end(event, (span) => applyToolEnd(span, event));
        return;
      }
      case 'plan.step': {
        stampOnParent(event.parentId, (ctx) =>
          recordPlanStep({
            ctx,
            stepIndex: event.stepIndex,
            toolIntents: event.toolIntents,
            policyIds: event.policyIds,
            summary: event.summary,
          }),
        );
        return;
      }
      case 'input.provenance': {
        stampOnParent(event.parentId, (ctx) =>
          recordInputProvenance({ ctx, provenance: event.provenance }),
        );
        return;
      }
      case 'memory.access': {
        stampOnParent(event.parentId, (ctx) =>
          recordMemoryAccess({
            ctx,
            operation: event.operation,
            isolationKey: event.isolationKey,
            contentHash: event.contentHash,
          }),
        );
        return;
      }
      case 'render.output': {
        stampOnParent(event.parentId, (ctx) =>
          recordRenderOutput({
            ctx,
            format: event.format,
            containsUrl: event.containsUrl,
            urlCount: event.urlCount,
          }),
        );
        return;
      }
      default: {
        const unexpected: never = event;
        void unexpected;
      }
    }
  };
}

/** A {@link GenAiContentSink} backed by a raw span (only `setAttributes` is used). */
function spanSink(span: Span): GenAiContentSink {
  return {
    setAttributes: (attrs) => {
      span.setAttributes(attrs);
    },
    track: () => {},
  };
}

function timeMs(time: TimeInput | undefined): number {
  if (time === undefined) return Date.now();
  if (time instanceof Date) return time.getTime();
  if (Array.isArray(time)) return time[0] * 1000 + time[1] / 1e6;
  return time;
}

function errorMessage({ error }: SpanEnd): string | undefined {
  if (error === undefined) return undefined;
  const text = asString(error);
  if (text !== undefined) return text || undefined;
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
