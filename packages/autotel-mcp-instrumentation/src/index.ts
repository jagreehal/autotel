/**
 * autotel-mcp - OpenTelemetry instrumentation for Model Context Protocol
 *
 * Provides automatic distributed tracing for MCP servers and clients using
 * W3C Trace Context propagation via the `_meta` field.
 *
 * Follows the OTel MCP semantic conventions:
 * @see https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/
 *
 * @packageDocumentation
 */

// Re-export everything from submodules
export {
  extractOtelContextFromMeta,
  injectOtelContextToMeta,
  activateTraceContext,
} from './context';

export { instrumentMcpServer, traceMcpHandler } from './server';
export type { TraceMcpHandlerOptions } from './server';

export { instrumentMcpClient, instrumentMcpTransport } from './client';
// MCP Events: the consumer span for an occurrence received by poll or webhook.
export { processEvent, type McpEventOccurrence } from './events';

export type {
  McpInstrumentationConfig,
  McpTraceMeta,
  PayloadInfo,
  TextInfo,
} from './types';
// What a span may record of an error, for wrappers that record their own.
export { recordableError } from './content';
export type {
  IdentifyFn,
  TaskHandleOptions,
  AgentFieldOption,
  SessionSource,
} from './task-handles';

export { DEFAULT_CONFIG, resolveSecurityEventBridge } from './types';

export {
  MCP_SEMCONV,
  MCP_CALL_EVENT,
  MCP_METHODS,
  MCP_METRICS,
  MCP_DURATION_BUCKETS,
  MCP_SECURITY_EVENT,
  MCP_CHAR_BUDGETS,
  MCP_FAILURE_CATEGORY,
  MCP_EVENT_NOTIFICATIONS,
  type McpFailureCategory,
  type McpEventDelivery,
} from './semantic-conventions';

// Failure grouping — the "is this the same failure?" half of error observability.
// Exported as pure functions so the same grouping can be applied to failures
// this package does not wrap.
export {
  classifyFailure,
  extractFailureText,
  failureTextFromError,
  fingerprintFailure,
  normalizeFailureMessage,
} from './failure';

export {
  recordClientOperationDuration,
  recordServerOperationDuration,
  recordSecurityEvent,
} from './metrics';

// Security observability — annotations, payload sizing, char budgets,
// pluggable injection classifier, and spotlighting helpers.
export {
  applyManifestAssessment,
  applyToolAnnotations,
  assessManifest,
  enforceOutputBudget,
  extractManifestTextSurface,
  heuristicInjectionClassifier,
  recordGuardStep,
  recordPayloadSize,
  runClassifier,
  safeStringify,
  spotlight,
  validateToolBudget,
  type BudgetViolation,
  type ClassifierInput,
  type ClassifierVerdict,
  type GuardLike,
  type GuardStepLike,
  type HeuristicClassifierOptions,
  type ManifestAssessment,
  type ManifestTextSurface,
  type McpSecurityClassifier,
  type McpToolAnnotations,
  type SecurityEventBridgeLike,
  type McpSecurityBridgeOptions,
  type SecuritySink,
  type SecuritySource,
  type SpotlightMethod,
  type SpotlightOptions,
  type ToolBudgetInput,
} from './security';
