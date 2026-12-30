/**
 * autotel-genai — gold-standard OpenTelemetry GenAI instrumentation.
 *
 * Canonical `gen_ai.*` semantic conventions for LLM calls,
 * tools, and agents: cost estimation, token usage, metric buckets, content +
 * evaluation events, a `traceGenAI` wrapper, a Vercel AI SDK bridge, and the
 * agent identity / delegation / policy / audit governance layer.
 *
 * Subpath entry points are available for tree-shaking:
 * `autotel-genai/semconv`, `/cost`, `/metrics`, `/events`, `/trace`,
 * `/guard`, `/streaming`, `/ai-sdk`, `/observer`, `/agent`.
 */

// --- Semantic conventions (source of truth) --------------------------------
export {
  GEN_AI,
  GEN_AI_EVENT,
  GEN_AI_EXT_EVENT,
  GEN_AI_GUARD_EVENT,
  GEN_AI_OPERATION,
  GEN_AI_PROVIDER,
  GEN_AI_OUTPUT_TYPE,
  GEN_AI_TOOL_TYPE,
  GEN_AI_METRIC,
  GEN_AI_USAGE_METRIC,
  GEN_AI_TOKEN_MODALITY,
  CONTENT_MAX_SIZE_SUFFIX,
  CONTENT_ORIGINAL_SIZE_SUFFIX,
  genAiOperationFamily,
  genAiSpanName,
} from './semconv.js';
export type {
  GenAiAttributeKey,
  GenAiOperationName,
  GenAiOperationFamily,
  GenAiProviderName,
  GenAiOutputType,
  GenAiToolType,
} from './semconv.js';

// --- Cost ------------------------------------------------------------------
export {
  GEN_AI_COST_ATTRIBUTE,
  estimateLLMCost,
  priceAsOf,
  recordLLMCost,
  registerModelPricing,
  registeredModelPricing,
  unpricedServerTools,
} from './cost.js';
export type {
  ModelPricing,
  ModelPricingTable,
  TokenUsage,
  EstimateCostOptions,
} from './cost.js';

// --- Metrics ---------------------------------------------------------------
export {
  GEN_AI_DURATION_BUCKETS_SECONDS,
  GEN_AI_AGENT_DURATION_BUCKETS_SECONDS,
  GEN_AI_TOKEN_USAGE_BUCKETS,
  GEN_AI_COST_USD_BUCKETS,
  llmHistogramAdvice,
  genAiMetricViews,
  recordGenAiMetrics,
  resetGenAiInstruments,
} from './metrics.js';
export type { GenAiHistogramKind, GenAiMetricInput } from './metrics.js';

// --- Agent invocation context ---------------------------------------------
export {
  hasActiveAgentInvocation,
  withActiveAgentInvocation,
} from './invocation.js';

// --- Attribute builders ----------------------------------------------------
export {
  genAiRequestAttributes,
  genAiResponseAttributes,
  genAiUsageAttributes,
  genAiAgentAttributes,
  genAiToolAttributes,
  genAiRetrievalAttributes,
  genAiMemoryAttributes,
  genAiWorkflowAttributes,
} from './attributes.js';
export type {
  GenAiAttributeMap,
  GenAiRequestInput,
  GenAiResponseInput,
  GenAiUsageInput,
  GenAiAgentInput,
  GenAiToolInput,
  GenAiRetrievalInput,
  GenAiMemoryInput,
  GenAiWorkflowInput,
} from './attributes.js';

// --- Content + events ------------------------------------------------------
export {
  DEFAULT_MAX_CONTENT_BYTES,
  setGenAiContent,
  recordInferenceDetails,
  recordEvaluationResult,
  recordOperationException,
  recordModelWarnings,
} from './events.js';
export type {
  GenAiContentSink,
  ContentCaptureSettings,
  GenAiMessage,
  GenAiMessagePart,
  GenAiWarning,
  InferenceDetailsEvent,
  EvaluationResultEvent,
  GenAiOperationExceptionEvent,
} from './events.js';

// --- Content redaction + size limits ---------------------------------------
export {
  redactBinaryContent,
  serializeWithinBudget,
  truncateUtf8,
} from './redaction.js';
export type {
  RedactBinaryOptions,
  SerializeWithinBudgetResult,
  TruncateResult,
} from './redaction.js';

// --- Streaming performance -------------------------------------------------
export {
  computeStreamTiming,
  chunkIntervalStats,
  recordStreamTiming,
  createStreamTimer,
} from './streaming.js';
export type {
  StreamTiming,
  ChunkIntervalStats,
  ComputeStreamTimingInput,
  StreamTimer,
} from './streaming.js';

// --- Trace wrapper ---------------------------------------------------------
export {
  traceGenAI,
  traceLLM,
  recordGenAiResponse,
  recordGenAiErrorResult,
  recordGenAiUsage,
} from './trace.js';
export type { TraceGenAIConfig } from './trace.js';

// --- Guard / budget runtime ------------------------------------------------
export {
  createGenAiGuard,
  createGenAiBudget,
  parseGuardRules,
  costCeiling,
  tokenCeiling,
  maxToolCalls,
  maxSteps,
  maxDuration,
  spinLoop,
  errorLoop,
  contextBudget,
  CONTEXT_LIMITS,
} from './guard.js';
export type {
  GuardAction,
  GuardUsage,
  GenAiGuardStep,
  GuardState,
  GuardViolation,
  GenAiGuardRule,
  GuardSink,
  GuardStopBehavior,
  GenAiGuardOptions,
  GenAiGuard,
  GenAiBudgetOptions,
} from './guard.js';

// --- Vercel AI SDK bridge --------------------------------------------------
export {
  AI_SDK_ATTR,
  AUTOTEL_ENRICHED_ATTR,
  normalizeAiSdkProvider,
  extractAiSdkUsage,
  extractAiSdkModel,
  mapAiSdkAttributes,
  estimateAiSdkCost,
  recordAiSdkCost,
  autotelEnrich,
} from './ai-sdk-bridge.js';
export type {
  AiSdkSpanType,
  AiSdkEnrichContext,
  AutotelEnrichOptions,
} from './ai-sdk-bridge.js';
export {
  wrapDecisionModel,
  evaluationScore,
  GEN_AI_OPERATION_DECIDE,
} from './ai-sdk-decide.js';
export type {
  AiSdkDecisionAnswer,
  AiSdkDecisionModel,
  AiSdkDecisionResult,
  WrapDecisionModelOptions,
  EvaluationScoreOptions,
} from './ai-sdk-decide.js';
export {
  CONVERSATION_SIGNAL_NAMES,
  CONVERSATION_SIGNAL_QUESTIONS,
  DEFAULT_CONVERSATION_SIGNAL_THRESHOLDS,
  conversationSignalState,
  conversationSignalResults,
  runConversationSignals,
} from './conversation-signals.js';
export type {
  ConversationSignalTurn,
  ConversationSignalInput,
  ConversationSignalQuestion,
  ConversationSignalName,
  ConversationSignalResult,
  RunConversationSignalsOptions,
} from './conversation-signals.js';

// --- Event-stream observer adapter -----------------------------------------
export {
  createGenAiObserver,
  SpanRegistry,
  observeAiSdkResult,
  autotelTelemetry,
  subscribeAiTelemetry,
  promptToGenAiMessages,
  contentToGenAiMessage,
  createLangChainObserver,
} from './observer/index.js';
export type {
  AiSdkResult,
  AiSdkStep,
  AiSdkToolCall,
  AiSdkToolResult,
  AiSdkUsage,
  ObserveAiSdkOptions,
  AutotelTelemetryIntegration,
  AutotelTelemetryOptions,
  SubscribeAiTelemetryOptions,
  ConvertedPrompt,
  LangChainObserverHandler,
  LangChainObserverOptions,
} from './observer/index.js';
export type {
  AgentEndEvent,
  AgentStartEvent,
  ChatEndEvent,
  ChatStartEvent,
  ChatStreamTiming,
  GenAiObserver,
  GenAiObserverEvent,
  GenAiObserverOptions,
  GenAiToolIdentity,
  SpanEnd,
  SpanStart,
  ToolEndEvent,
  ToolStartEvent,
  WorkflowEndEvent,
  WorkflowStartEvent,
} from './observer/index.js';

// --- Agent governance ------------------------------------------------------
// (Re-exported from the `./agent` subpath. `ModelPricing` / `TokenUsage` are
// already exported above from `./cost`, so they are omitted here.)
export {
  AGENT_AUDIT_SCHEMA_VERSION,
  canonicalizeForHash,
  hashPayload,
  createAgentAuditMetadata,
  flattenAgentAttributes,
  setAgentAttributes,
  delegateToAgent,
  recordAgentHandoff,
  defineAgentAction,
  defineAgentToolCall,
  recordDecisionBasis,
  recordPolicyDecision,
  withAgentAction,
  withAgentToolCall,
  withAgentSession,
  createAgentIdentityRegistry,
  resolvePrivacyProfile,
  sanitizeAuditPayload,
  createSignedEventEnvelope,
  verifyEventEnvelopeHash,
  withScopedTool,
} from './agent/index.js';
export type {
  HashPayloadOptions,
  DelegateToAgentInput,
  RecordAgentHandoffMetadata,
  ProvisionAgentIdentityInput,
  RevokeAgentIdentityInput,
  RotateAgentIdentityInput,
  PrivacyProfileInput,
  CreateSignedEventEnvelopeOptions,
  AgentContext,
  AgentActionFactory,
  AgentActionMetadata,
  AgentActionOptions,
  AgentAiMetadata,
  AgentAuditEventEnvelope,
  AgentMetadataInput,
  AgentToolCallActionMetadata,
  AgentDecisionMetadata,
  AgentEventKind,
  AgentHandler,
  AgentIdentity,
  AgentIdentityRecord,
  AgentIdentityRegistry,
  AgentIdentityStatus,
  AgentOutcome,
  AgentSessionActionMetadata,
  AgentSessionMetadata,
  AgentSessionStatus,
  AgentToolCallOptions,
  AiLifecycleStage,
  DelegationContext,
  GovernanceMetadata,
  PolicyDecision,
  PolicyMetadata,
  PrivacyProfile,
  PrivacyProfileName,
  ScopedToolDefinition,
  ToolCallMetadata,
  ToolStatus,
} from './agent/index.js';
