// Normalized GenAI model consumed by the GenAI view.
// Spec: ../../../docs/genai-view-spec.md

import type { SpanAttributes } from '../types';

export type GenAiOperation =
  | 'chat'
  | 'text_completion'
  | 'embeddings'
  | 'generate_content'
  | 'execute_tool'
  | 'invoke_agent'
  | 'create_agent'
  | 'speech'
  | 'transcription'
  | (string & {});

export type GenAiRole = 'system' | 'user' | 'assistant' | 'tool';

export type GenAiMessagePart =
  | { kind: 'text'; text: string }
  | { kind: 'image'; mediaType: string; dataRef: string }
  | { kind: 'audio'; mediaType: string; dataRef: string }
  | { kind: 'json'; value: unknown }
  // Used when a provider externalizes large message bodies via
  // `gen_ai.{input,output}.messages.ref` rather than inlining them.
  | { kind: 'ref'; ref: string; direction: 'input' | 'output' };

export interface GenAiToolDef {
  name: string;
  description?: string;
  type?: string;
  schema?: unknown;
}

export interface GenAiToolCall {
  id?: string;
  name: string;
  arguments: unknown;
  result?: unknown;
  type?: string;
}

export interface GenAiMessage {
  role: GenAiRole;
  parts: GenAiMessagePart[];
  toolCalls?: GenAiToolCall[];
  toolCallId?: string;
  finishReason?: string;
}

export interface GenAiUsage {
  inputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
}

export interface GenAiCost {
  currency: 'USD';
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
  // `reported`: the instrumentation emitted `gen_ai.usage.cost.usd` directly
  // (e.g. autotel-genai's recordLLMCost) — authoritative, preferred over the
  // client-side `table` estimate. `unknown`: no price found.
  source: 'table' | 'reported' | 'unknown';
}

// Streaming performance, from autotel-genai's `gen_ai.response.*` timing
// attributes. All durations in **seconds** (the attribute unit).
export interface GenAiStreaming {
  timeToFirstChunkS?: number;
  timeToFinishS?: number;
  outputTokensPerSecond?: number;
  timePerOutputChunkS?: number;
}

/**
 * Context occupancy as the runtime reported it, not as a price table guesses
 * it. Chrome's built-in AI exposes the session's window and how much of it is
 * spent (`builtin_ai.context.*`); there is no per-request token count to infer
 * it from, and no model id to look the window up by.
 */
export interface GenAiReportedContext {
  /** Tokens occupied after the call. */
  used: number;
  /** The session's whole window, in tokens. */
  window: number;
  /** The session has evicted earlier turns to fit. */
  compacted: boolean;
}

// An inline guard / budget rule that fired during the run (autotel-genai
// `gen_ai.guard.*`). `stopped` means the run was halted.
export interface GenAiGuard {
  stopped?: boolean;
  rule?: string;
  action?: 'warn' | 'stop' | (string & {});
  message?: string;
  observed?: number;
  limit?: number;
}

// Running session totals accumulated by the guard (`gen_ai.session.*`).
export interface GenAiSession {
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  stepCount?: number;
  toolCallCount?: number;
  errorCount?: number;
}

// A provider warning surfaced via the `gen_ai.client.warnings` event.
export interface GenAiWarning {
  type?: string;
  setting?: string;
  message?: string;
}

/** Google SAIF-aligned agent security signals extracted from span attributes. */
export interface AgentSecuritySignals {
  consentOutcome?: string;
  policyDecision?: string;
  injectionVerdict?: string;
  guardStopped?: boolean;
  actionRiskClass?: string;
  inputProvenance?: string;
  planStepIndex?: number;
  securityEvent?: string;
}

/** A span's identity: span ids are only unique within their trace. */
export interface SpanRef {
  traceId: string;
  spanId: string;
}

export interface GenAiSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  // Milliseconds (the SpanData contract — OTLP nanos are converted to ms at
  // ingestion in server/otlp.ts). Absolute nanosecond unix timestamps overflow
  // JS Number precision, which is why the whole app works in ms.
  startMs: number;
  endMs: number;
  status: 'ok' | 'error' | 'unset';
  errorMessage?: string;

  provider: string;
  operation: GenAiOperation;
  requestModel: string;
  responseModel?: string;

  params: {
    temperature?: number;
    topP?: number;
    topK?: number;
    maxTokens?: number;
    stopSequences?: string[];
    seed?: number;
    frequencyPenalty?: number;
    presencePenalty?: number;
    choiceCount?: number;
  };

  messages: GenAiMessage[];

  toolDefinitions?: GenAiToolDef[];
  toolCalls: GenAiToolCall[];

  usage: GenAiUsage;
  cost?: GenAiCost;
  context?: GenAiReportedContext;

  // Streaming timing, guard activity, session accumulators, and provider
  // warnings — all autotel-genai extensions. Present only when emitted.
  streaming?: GenAiStreaming;
  guard?: GenAiGuard;
  session?: GenAiSession;
  warnings?: GenAiWarning[];

  finishReasons?: string[];
  responseId?: string;

  agent?: { id?: string; name?: string; description?: string };
  // The executed tool, on `execute_tool` spans (`gen_ai.tool.*`). Distinct from
  // `toolCalls` (a model's *requests* to call tools) and from `agent`.
  // `arguments`/`result` come from `gen_ai.tool.call.{arguments,result}` (opt-in content).
  tool?: {
    name?: string;
    callId?: string;
    arguments?: unknown;
    result?: unknown;
  };
  handoff?: { fromAgent?: string; toAgent?: string };
  guardrail?: { name?: string; triggered?: boolean };
  conversationId?: string;
  agentSecurity?: AgentSecuritySignals;
  evaluation?: {
    name?: string;
    scoreValue?: number;
    scoreLabel?: string;
    explanation?: string;
  };

  modality?: {
    audioInputFormat?: string;
    audioOutputFormat?: string;
    speechVoice?: string;
    speechInputText?: string;
    transcriptionText?: string;
    embeddingDimensions?: number;
  };

  extras: {
    serviceTier?: { request?: string; response?: string };
    openaiSystemFingerprint?: string;
    openaiResponseFormat?: string;
    raw: SpanAttributes;
  };
}
