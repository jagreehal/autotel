import type { ObservedDecision } from '../traced-decisions.js';
import type { UnknownRecord } from '../values.js';
import type { DecisionOutcome } from './ai-sdk-decision.js';
import type { AiSdkUsageFields } from './ai-sdk-fields.js';
import type {
  ContentPartView,
  InstructionsView,
  ModelMessageView,
} from './ai-sdk-messages.js';

// --- Structural views of the AI SDK telemetry event shapes -----------------
// Only the fields this integration reads. The real events are supersets, so a
// callback typed against these is assignable to the AI SDK `Telemetry` methods.

export interface OperationStartEvent {
  callId: string;
  /** e.g. `'ai.generateText'`, `'ai.streamText'`, `'ai.embed'`. */
  operationId?: string | undefined;
  provider?: string | undefined;
  modelId?: string | undefined;
  /**
   * From telemetry settings: the agent name. Without one the agent is
   * unnamed, since a model id or SDK name is not the agent's name.
   */
  functionId?: string | undefined;
  /**
   * Call-level context already filtered by the SDK. Only `userId` and
   * `sessionId` are recorded (`user.id`, `gen_ai.conversation.id`).
   */
  runtimeContext?: UnknownRecord | undefined;
  /** The operation's own prompt — stamped on the `invoke_agent` root. */
  messages?: readonly ModelMessageView[] | undefined;
  /**
   * System content, which is where it lives: `allowSystemInMessages` is off by
   * default, so `messages` carries no system role and this is the only place a
   * normal call states its instructions.
   */
  instructions?: InstructionsView;
  /** Per-call opt-out; either side being `false` suppresses that side. */
  recordInputs?: boolean | undefined;
}

export interface LanguageModelCallStartEventView {
  callId: string;
  provider?: string | undefined;
  modelId?: string | undefined;
  temperature?: number | undefined;
  maxOutputTokens?: number | undefined;
  topP?: number | undefined;
  topK?: number | undefined;
  frequencyPenalty?: number | undefined;
  presencePenalty?: number | undefined;
  stopSequences?: string[] | undefined;
  seed?: number | undefined;
  /** Standardized prompt messages (when content capture is on). */
  messages?: readonly ModelMessageView[] | undefined;
  /** The system content of the standardized prompt; see the note above. */
  instructions?: InstructionsView;
  /** Prepared tool definitions offered to the model (when content capture is on). */
  tools?: readonly UnknownRecord[] | undefined;
  /** Whether the SDK call permits recording inputs (default true). */
  recordInputs?: boolean | undefined;
}

export interface LanguageModelCallEndEventView {
  callId: string;
  provider?: string | undefined;
  modelId?: string | undefined;
  responseId?: string | undefined;
  finishReason?: string | undefined;
  usage?: AiSdkUsageFields | undefined;
  /** Output content parts (when content capture is on). */
  content?: readonly ContentPartView[] | undefined;
  /** Whether the SDK call permits recording outputs (default true). */
  recordOutputs?: boolean | undefined;
  performance?:
    | {
        responseTimeMs?: number | undefined;
        effectiveOutputTokensPerSecond?: number | undefined;
        timeToFirstOutputMs?: number | undefined;
      }
    | undefined;
}

export interface ToolCallView {
  toolCallId?: string | undefined;
  toolName?: string | undefined;
  input?: unknown | undefined;
}

export interface ToolExecutionStartEventView {
  callId: string;
  toolCall: ToolCallView;
  recordInputs?: boolean | undefined;
}

export interface ToolOutputView {
  type?: string | undefined;
  output?: unknown | undefined;
  error?: unknown | undefined;
}

export interface ToolExecutionEndEventView {
  callId: string;
  toolCall: ToolCallView;
  toolOutput: ToolOutputView;
  recordOutputs?: boolean | undefined;
}

export interface ObjectStepStartEventView {
  callId: string;
  provider?: string | undefined;
  modelId?: string | undefined;
}

export interface ObjectStepEndEventView {
  callId: string;
  finishReason?: string | undefined;
  response?:
    { id?: string | undefined; modelId?: string | undefined } | undefined;
  usage?: AiSdkUsageFields | undefined;
  objectText?: string | undefined;
  /** Whether the SDK call permits recording outputs (default true). */
  recordOutputs?: boolean | undefined;
  msToFirstChunk?: number | undefined;
}

export interface OperationEndEventView {
  callId: string;
  /**
   * The content of the operation's *first* step. On a multi-step tool loop
   * that is the tool-call preamble, not the answer — prefer
   * {@link OperationEndEventView.finalStep}.
   */
  content?: readonly ContentPartView[] | undefined;
  /** The last step of the loop: the content that answers the prompt. */
  finalStep?:
    | {
        content?: readonly ContentPartView[] | undefined;
        finishReason?: string | undefined;
      }
    | undefined;
  finishReason?: string | undefined;
  /** Per-call opt-out; either side being `false` suppresses that side. */
  recordOutputs?: boolean | undefined;
}

export interface AbortEventView {
  callId: string;
  reason?: unknown | undefined;
}

export interface EmbeddingModelCallStartEventView {
  callId: string;
  embedCallId?: string | undefined;
  provider?: string | undefined;
  modelId?: string | undefined;
}

export interface EmbeddingModelCallEndEventView {
  callId: string;
  embedCallId?: string | undefined;
  provider?: string | undefined;
  modelId?: string | undefined;
  usage?: { tokens?: number | undefined } | undefined;
}

export interface DecideStartEventView {
  callId: string;
  /** See {@link OperationStartEvent.runtimeContext}. */
  runtimeContext?: UnknownRecord | undefined;
}

export interface DecisionModelCallStartEventView extends ObservedDecision {
  callId: string;
}

export interface DecisionModelCallEndEventView extends DecisionOutcome {
  callId: string;
}
