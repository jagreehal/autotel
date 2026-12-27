/**
 * `subscribeAiTelemetry` — the zero-config Vercel AI SDK path.
 *
 * Instead of `registerTelemetry(autotelTelemetry())`, subscribe to the AI SDK's
 * `ai:telemetry` Node [tracing channel](https://nodejs.org/api/diagnostics_channel.html).
 * The SDK publishes an operation span per `generateText` / `streamText` /
 * `languageModelCall` / `executeTool` / `embed` / `experimental_decide` as long as the channel has a
 * subscriber — no registration call, and it binds async context across provider
 * calls and tool executions:
 *
 * ```ts
 * import { subscribeAiTelemetry } from 'autotel-genai/observer';
 *
 * const unsubscribe = subscribeAiTelemetry(); // once, at startup
 * ```
 *
 * Fidelity note: the channel exposes coarser data than the registered
 * {@link autotelTelemetry} integration. You get the canonical
 * `invoke_agent › chat › execute_tool` tree with token usage and cost (read
 * from each operation's result), but **not** the per-call streaming timing
 * (`time_to_first_chunk` etc.) that only the lifecycle `onLanguageModelCallEnd`
 * event carries. Prefer `registerTelemetry(autotelTelemetry())` when you can;
 * use this when you cannot add a registration call.
 *
 * No-ops (returning an unsubscribe that does nothing) on runtimes without Node
 * diagnostics-channel support, so it is safe to call unconditionally.
 */

import type { Context, Tracer } from '@opentelemetry/api';
import { subscribeTracingChannel } from 'autotel/diagnostics';
import { GEN_AI_OPERATION, GEN_AI_TOOL_TYPE } from '../semconv.js';
import {
  contentToGenAiMessage,
  promptToGenAiMessages,
  toolsToGenAiDefinitions,
  type InstructionsView,
  type ContentPartView,
  type ModelMessageView,
} from './ai-sdk-messages.js';
import {
  normalizeProvider,
  toChatRequest,
  toTokenUsage,
} from './ai-sdk-fields.js';
import { recordDecision, type DecisionOutcome } from './ai-sdk-decision.js';
import {
  openDecision,
  type ObservedDecision,
  type OpenDecision,
} from '../traced-decisions.js';
import { createGenAiObserver } from './observer.js';
import type { GenAiObserver, GenAiObserverEvent } from './types.js';
import type { UnknownRecord } from '../values.js';

const AI_SDK_TELEMETRY_TRACING_CHANNEL = 'ai:telemetry';

/** A published tracing-channel message: `{ type, event }` plus the settled result. */
export interface ChannelMessage {
  type?: string;
  event?: ChannelEvent;
  result?: ResultView;
  error?: unknown;
}

interface ChannelEvent extends ObservedDecision {
  callId?: string;
  /** Telemetry `functionId`: the agent name, when the caller gave one. */
  functionId?: string;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  topK?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  stopSequences?: string[];
  seed?: number;
  toolCall?: { toolCallId?: string; toolName?: string; input?: unknown };
  messages?: readonly ModelMessageView[];
  /**
   * System content. It arrives here rather than in `messages`, which carries no
   * system role unless the caller opted into `allowSystemInMessages`.
   */
  instructions?: InstructionsView;
  /** Prepared tool definitions offered to the model. */
  tools?: readonly UnknownRecord[];
  recordOutputs?: boolean;
}

export interface SubscribeAiTelemetryOptions {
  /** Tracer to emit spans on. Defaults to the global observer tracer. */
  tracer?: Tracer;
  /**
   * Capture prompt/response content and tool arguments/results. Off by default.
   * @see {@link import('./ai-sdk-telemetry.js').AutotelTelemetryOptions.captureContent}
   */
  captureContent?: boolean;
  /** Privacy gate for captured content (redact or drop per event). */
  exportContent?: (event: GenAiObserverEvent) => GenAiObserverEvent | undefined;
  /** Resolve an OTel parent context for otherwise-root operations. */
  resolveParentContext?: (event: GenAiObserverEvent) => Context | undefined;
}

/**
 * Subscribe to the `ai:telemetry` tracing channel and emit canonical `gen_ai.*`
 * spans. Returns an unsubscribe function (a no-op on unsupported runtimes).
 */
export function subscribeAiTelemetry(
  options: SubscribeAiTelemetryOptions = {},
): () => void {
  const captureContent = options.captureContent ?? false;
  const exportContent =
    options.exportContent ??
    (captureContent ? (event: GenAiObserverEvent) => event : undefined);

  const observe: GenAiObserver = createGenAiObserver({
    tracer: options.tracer,
    exportContent,
    resolveParentContext: options.resolveParentContext,
  });

  // Pair each `start` with its `asyncEnd`/`error` by message-object identity,
  // recording the observer span id assigned to it.
  const ids = new WeakMap<ChannelMessage, string>();
  // The span each operation started inside, when the SDK ran it in a tool.
  const parents = new WeakMap<ChannelMessage, string>();
  const decisions = new WeakMap<ChannelMessage, OpenDecision>();
  let seq = 0;

  function endDecision(message: ChannelMessage): void {
    const decision = decisions.get(message);
    if (!decision) return;
    decisions.delete(message);
    recordDecision(observe, {
      id: message.event?.callId ?? `op:${seq++}`,
      parentId: parents.get(message),
      decision,
      outcome: message.result,
      error: message.error,
    });
  }

  function idFor(message: ChannelMessage): string | undefined {
    const known = ids.get(message);
    if (known !== undefined) return known;
    const event = message.event ?? {};
    const callId = event.callId ?? `op:${seq}`;
    let id: string;
    switch (message.type) {
      case 'generateText':
      case 'streamText':
      case 'embed': {
        id = callId;
        break;
      }
      case 'languageModelCall': {
        id = `${callId}:lm:${seq++}`;
        break;
      }
      case 'executeTool': {
        id = `${callId}:tool:${event.toolCall?.toolCallId ?? seq++}`;
        break;
      }
      default: {
        return undefined;
      }
    }
    ids.set(message, id);
    return id;
  }

  const handlers = {
    start(message: ChannelMessage) {
      if (message.type === 'experimental_decide') {
        decisions.set(
          message,
          openDecision({ ...message.event, state: undefined }),
        );
        return;
      }
      const event = message.event ?? {};
      const callId = event.callId ?? `op:${seq}`;
      const id = idFor(message);
      if (id === undefined) return;
      switch (message.type) {
        case 'generateText':
        case 'streamText': {
          observe({
            type: 'agent.start',
            id,
            parentId: parents.get(message),
            provider: normalizeProvider(event.provider),
            agent: { name: event.functionId },
          });
          return;
        }
        case 'languageModelCall': {
          const content =
            captureContent && event.recordInputs !== false
              ? promptToGenAiMessages(event.messages, event.instructions)
              : undefined;
          observe({
            type: 'chat.start',
            id,
            parentId: callId,
            request: toChatRequest(event),
            inputMessages: content?.messages,
            systemInstructions: content?.systemInstructions,
            toolDefinitions: content
              ? toolsToGenAiDefinitions(event.tools)
              : undefined,
          });
          return;
        }
        case 'executeTool': {
          observe({
            type: 'tool.start',
            id,
            parentId: callId,
            tool: {
              name: event.toolCall?.toolName,
              callId: event.toolCall?.toolCallId,
              type: GEN_AI_TOOL_TYPE.FUNCTION,
            },
            callArguments:
              captureContent && event.recordInputs !== false
                ? event.toolCall?.input
                : undefined,
          });
          return;
        }
        case 'embed': {
          observe({
            type: 'chat.start',
            id,
            parentId: parents.get(message),
            request: {
              operation: GEN_AI_OPERATION.EMBEDDINGS,
              provider: normalizeProvider(event.provider),
              model: event.modelId,
            },
          });
          return;
        }
        // 'step' and 'rerank' are intentionally not mapped.
      }
    },

    asyncEnd(message: ChannelMessage) {
      endDecision(message);
      const id = ids.get(message);
      if (id === undefined) return;
      closeSpan(observe, message, id, captureContent);
    },

    error(message: ChannelMessage) {
      endDecision(message);
      const id = ids.get(message);
      if (id === undefined) return;
      // `closeSpan` reads `message.error`; route by type to the right end event.
      closeSpan(observe, message, id, captureContent);
    },
  };

  // The SDK runs each operation through the channel's stores, so a call a
  // tool makes is told which span it started inside.
  return subscribeTracingChannel<ChannelMessage, string | undefined>(
    AI_SDK_TELEMETRY_TRACING_CHANNEL,
    handlers,
    {
      enter(message, parent) {
        if (parent !== undefined) parents.set(message, parent);
        return idFor(message) ?? parent;
      },
    },
  );
}

function closeSpan(
  observe: GenAiObserver,
  message: ChannelMessage,
  id: string,
  captureContent: boolean,
): void {
  const error = message.error;
  const result = message.result;
  const event = message.event;

  switch (message.type) {
    case 'generateText':
    case 'streamText': {
      observe({ type: 'agent.end', id, error });
      return;
    }
    case 'embed': {
      observe({
        type: 'chat.end',
        id,
        response: { model: event?.modelId },
        usage: toTokenUsage(result?.usage),
        costModel: event?.modelId,
        error,
      });
      return;
    }
    case 'languageModelCall': {
      const finishReason = result?.finishReason?.unified;
      const outputMessage =
        captureContent && event?.recordOutputs !== false
          ? contentToGenAiMessage(result?.content, finishReason)
          : undefined;
      observe({
        type: 'chat.end',
        id,
        response: {
          model: result?.response?.modelId ?? event?.modelId,
          id: result?.response?.id,
          finishReasons: finishReason ? [finishReason] : undefined,
        },
        usage: toTokenUsage(result?.usage),
        costModel: event?.modelId,
        outputMessages: outputMessage ? [outputMessage] : undefined,
        error,
      });
      return;
    }
    case 'executeTool': {
      observe({
        type: 'tool.end',
        id,
        callResult:
          captureContent &&
          event?.recordOutputs !== false &&
          result?.output !== undefined
            ? result.output
            : undefined,
        error,
      });
      return;
    }
  }
}

interface ResultView extends DecisionOutcome {
  content?: readonly ContentPartView[];
  /** The model's own reason is `raw`; the span records the SDK's `unified`. */
  finishReason?: { unified?: string; raw?: string };
  output?: unknown;
}
