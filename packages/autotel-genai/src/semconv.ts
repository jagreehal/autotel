/**
 * OpenTelemetry GenAI semantic conventions — canonical constants.
 *
 * Source of truth for `gen_ai.*` attribute keys, operation names, provider
 * names, and span-naming rules, aligned to the OpenTelemetry semantic
 * conventions.
 *
 * Everything here is the canonical underscore namespace (`gen_ai.*`). There is
 * no legacy `gen.ai.*` / `prompt_tokens` / `completion_tokens` surface — this
 * package is canonical-only by design.
 *
 * @see https://opentelemetry.io/docs/specs/semconv/gen-ai/
 */

/**
 * Canonical `gen_ai.*` attribute keys.
 *
 * Grouped by the spec's registry sections. Use these constants instead of
 * string literals so a future spec rename is a one-line change here.
 */
export const GEN_AI = {
  // --- Endpoint ------------------------------------------------------------
  SERVER_ADDRESS: 'server.address',
  SERVER_PORT: 'server.port',

  // --- Operation & provider ------------------------------------------------
  OPERATION_NAME: 'gen_ai.operation.name',
  PROVIDER_NAME: 'gen_ai.provider.name',
  CONVERSATION_ID: 'gen_ai.conversation.id',
  DATA_SOURCE_ID: 'gen_ai.data_source.id',
  OUTPUT_TYPE: 'gen_ai.output.type',

  // --- Request -------------------------------------------------------------
  REQUEST_MODEL: 'gen_ai.request.model',
  REQUEST_MAX_TOKENS: 'gen_ai.request.max_tokens',
  REQUEST_TEMPERATURE: 'gen_ai.request.temperature',
  REQUEST_TOP_P: 'gen_ai.request.top_p',
  REQUEST_TOP_K: 'gen_ai.request.top_k',
  REQUEST_FREQUENCY_PENALTY: 'gen_ai.request.frequency_penalty',
  REQUEST_PRESENCE_PENALTY: 'gen_ai.request.presence_penalty',
  REQUEST_STOP_SEQUENCES: 'gen_ai.request.stop_sequences',
  REQUEST_SEED: 'gen_ai.request.seed',
  REQUEST_STREAM: 'gen_ai.request.stream',
  REQUEST_CHOICE_COUNT: 'gen_ai.request.choice.count',
  REQUEST_ENCODING_FORMATS: 'gen_ai.request.encoding_formats',
  REQUEST_SERVICE_TIER: 'gen_ai.request.service_tier',

  // --- Response ------------------------------------------------------------
  RESPONSE_MODEL: 'gen_ai.response.model',
  RESPONSE_ID: 'gen_ai.response.id',
  RESPONSE_FINISH_REASONS: 'gen_ai.response.finish_reasons',
  RESPONSE_TIME_TO_FIRST_CHUNK: 'gen_ai.response.time_to_first_chunk',
  RESPONSE_SERVICE_TIER: 'gen_ai.response.service_tier',

  // --- Usage ---------------------------------------------------------------
  USAGE_INPUT_TOKENS: 'gen_ai.usage.input_tokens',
  USAGE_OUTPUT_TOKENS: 'gen_ai.usage.output_tokens',
  USAGE_REASONING_OUTPUT_TOKENS: 'gen_ai.usage.reasoning.output_tokens',
  USAGE_CACHE_READ_INPUT_TOKENS: 'gen_ai.usage.cache_read.input_tokens',
  USAGE_CACHE_WRITE_INPUT_TOKENS: 'gen_ai.usage.cache_write.input_tokens',
  /** Metric attribute: the modality of the tokens a usage counter counts. */
  TOKEN_MODALITY: 'gen_ai.token.modality',

  // --- Content (opt-in, may carry sensitive data) --------------------------
  INPUT_MESSAGES: 'gen_ai.input.messages',
  OUTPUT_MESSAGES: 'gen_ai.output.messages',
  SYSTEM_INSTRUCTIONS: 'gen_ai.system_instructions',

  // --- Agent ---------------------------------------------------------------
  AGENT_ID: 'gen_ai.agent.id',
  AGENT_NAME: 'gen_ai.agent.name',
  AGENT_VERSION: 'gen_ai.agent.version',
  AGENT_DESCRIPTION: 'gen_ai.agent.description',
  AGENT_INVOCATION_ROOT: 'gen_ai.agent.invocation.root',

  // --- Tool ----------------------------------------------------------------
  TOOL_NAME: 'gen_ai.tool.name',
  TOOL_TYPE: 'gen_ai.tool.type',
  TOOL_DESCRIPTION: 'gen_ai.tool.description',
  TOOL_CALL_ID: 'gen_ai.tool.call.id',
  TOOL_CALL_ARGUMENTS: 'gen_ai.tool.call.arguments',
  TOOL_CALL_RESULT: 'gen_ai.tool.call.result',
  TOOL_DEFINITIONS: 'gen_ai.tool.definitions',

  // --- Prompt --------------------------------------------------------------
  PROMPT_NAME: 'gen_ai.prompt.name',
  /**
   * Version of the named prompt this call ran (autotel extension). Without it a
   * change in cost, latency or evaluation score cannot be attributed to the
   * prompt edit that caused it — the whole point of naming the prompt.
   */
  PROMPT_VERSION: 'gen_ai.prompt.version',
  /** Moving label the version was resolved through, e.g. `production` (autotel extension). */
  PROMPT_LABEL: 'gen_ai.prompt.label',
  /**
   * Digest of the rendered prompt template (autotel extension). Identifies the
   * exact text where there is no registry to give it a version.
   */
  PROMPT_HASH: 'gen_ai.prompt.hash',

  // --- Embeddings ----------------------------------------------------------
  EMBEDDINGS_DIMENSION_COUNT: 'gen_ai.embeddings.dimension.count',

  // --- Retrieval -----------------------------------------------------------
  RETRIEVAL_TOP_K: 'gen_ai.retrieval.top_k',
  RETRIEVAL_QUERY_TEXT: 'gen_ai.retrieval.query.text',
  RETRIEVAL_DOCUMENTS: 'gen_ai.retrieval.documents',

  // --- Memory --------------------------------------------------------------
  MEMORY_STORE_ID: 'gen_ai.memory.store.id',
  MEMORY_RECORD_ID: 'gen_ai.memory.record.id',
  MEMORY_RECORD_COUNT: 'gen_ai.memory.record.count',
  MEMORY_QUERY_TEXT: 'gen_ai.memory.query.text',
  MEMORY_RECORDS: 'gen_ai.memory.records',

  // --- Evaluation ----------------------------------------------------------
  EVALUATION_NAME: 'gen_ai.evaluation.name',
  EVALUATION_SCORE_VALUE: 'gen_ai.evaluation.score.value',
  EVALUATION_SCORE_LABEL: 'gen_ai.evaluation.score.label',
  EVALUATION_EXPLANATION: 'gen_ai.evaluation.explanation',

  // --- Cost (autotel extension — not part of the published spec) -----------
  /**
   * Estimated USD cost for the call. NOT an OpenTelemetry attribute; an autotel
   * convenience derived from token usage and the prices the caller registered. Kept under
   * the `gen_ai.usage.*` prefix so it sits beside the spec usage attributes.
   */
  USAGE_COST_USD: 'gen_ai.usage.cost.usd',
  /**
   * The model id no pricing entry matched, set instead of a cost. An absent
   * cost and a zero cost look the same to a dashboard and to a cost ceiling;
   * this says which model needs a price before either can be trusted.
   */
  USAGE_COST_UNPRICED_MODEL: 'gen_ai.usage.cost.unpriced_model',
  /**
   * The `asOf` date of the price that produced {@link GEN_AI.USAGE_COST_USD},
   * when the caller's price carries one. A cost from a stale price looks like
   * any other without it.
   */
  USAGE_COST_PRICE_AS_OF: 'gen_ai.usage.cost.price_as_of',
  /**
   * Server-side tools the call used that no price table covers, so their charge
   * is missing from the cost. A web search or code-interpreter session is real
   * money billed outside the token counts; without this a cost that excludes
   * them is indistinguishable from one that has nothing to exclude.
   */
  USAGE_COST_UNPRICED_TOOLS: 'gen_ai.usage.cost.unpriced_tools',
  /**
   * The same number under the name the ecosystem converged on before the spec
   * covered cost at all. OpenLLMetry writes it, and Langfuse, among others,
   * reads it to populate its cost column. Emitted alongside
   * {@link GEN_AI.USAGE_COST_USD} so a backend finds the cost under whichever
   * name it knows, and neither is load-bearing for the other.
   */
  USAGE_COST: 'gen_ai.usage.cost',

  // --- Session accumulators (autotel extension — not part of the spec) ------
  // Running totals for an in-process agent run, accumulated by the guard /
  // budget runtime (see `./guard`). Spec attributes describe a single call;
  // these describe the whole session the guard supervises.
  SESSION_COST_USD: 'gen_ai.session.cost.usd',
  SESSION_INPUT_TOKENS: 'gen_ai.session.input_tokens',
  SESSION_OUTPUT_TOKENS: 'gen_ai.session.output_tokens',
  SESSION_STEP_COUNT: 'gen_ai.session.step.count',
  SESSION_TOOL_CALL_COUNT: 'gen_ai.session.tool_call.count',
  SESSION_ERROR_COUNT: 'gen_ai.session.error.count',

  // --- Guard / budget (autotel extension — not part of the spec) ------------
  // Attributes describing a guard rule that fired. Set on the supervised span
  // and carried on the `gen_ai.guard.*` events below.
  GUARD_RULE: 'gen_ai.guard.rule',
  GUARD_ACTION: 'gen_ai.guard.action',
  GUARD_MESSAGE: 'gen_ai.guard.message',
  GUARD_OBSERVED: 'gen_ai.guard.observed',
  GUARD_LIMIT: 'gen_ai.guard.limit',
  GUARD_STOPPED: 'gen_ai.guard.stopped',

  // --- Streaming performance (autotel extension — not part of the spec) ------
  // `RESPONSE_TIME_TO_FIRST_CHUNK` above is the spec attribute (seconds). These
  // are derived throughput / timing summaries the spec only exposes as metrics.
  /** Seconds from request start to the final streamed chunk. */
  RESPONSE_TIME_TO_FINISH: 'gen_ai.response.time_to_finish',
  /** Output tokens divided by total response time (tokens/second). */
  RESPONSE_OUTPUT_TOKENS_PER_SECOND: 'gen_ai.response.output_tokens_per_second',
  /** Mean seconds between streamed output chunks. */
  RESPONSE_TIME_PER_OUTPUT_CHUNK: 'gen_ai.response.time_per_output_chunk',
} as const;

/**
 * Suffix on a content attribute naming its UTF-8 byte size before truncation
 * (autotel extension). Set only when content was actually cut, so its presence
 * is the signal: `gen_ai.output.messages.original_size = 4_100_000` says the
 * span holds a prefix, and how much of one.
 */
export const CONTENT_ORIGINAL_SIZE_SUFFIX = '.original_size';

/**
 * Suffix on a content attribute naming the byte cap you set for it with
 * `maxContentBytes` (autotel extension), where 0 or less is no cap. autotel's
 * redactor keeps the content within it.
 */
export const CONTENT_MAX_SIZE_SUFFIX = '.max_size';

/** Union of every canonical `gen_ai.*` attribute key. */
export type GenAiAttributeKey = (typeof GEN_AI)[keyof typeof GEN_AI];

/**
 * `gen_ai.operation.name` values. Determines span name and which attributes are
 * required. The `*_memory*` set is included for completeness with v1.42.0.
 */
export const GEN_AI_OPERATION = {
  CHAT: 'chat',
  GENERATE_CONTENT: 'generate_content',
  TEXT_COMPLETION: 'text_completion',
  EMBEDDINGS: 'embeddings',
  RETRIEVAL: 'retrieval',
  CREATE_AGENT: 'create_agent',
  INVOKE_AGENT: 'invoke_agent',
  EXECUTE_TOOL: 'execute_tool',
  INVOKE_WORKFLOW: 'invoke_workflow',
  PLAN: 'plan',
  SEARCH_MEMORY: 'search_memory',
  CREATE_MEMORY: 'create_memory',
  UPDATE_MEMORY: 'update_memory',
  UPSERT_MEMORY: 'upsert_memory',
  DELETE_MEMORY: 'delete_memory',
  CREATE_MEMORY_STORE: 'create_memory_store',
  DELETE_MEMORY_STORE: 'delete_memory_store',
} as const;

export type GenAiOperationName =
  (typeof GEN_AI_OPERATION)[keyof typeof GEN_AI_OPERATION];

/**
 * Well-known `gen_ai.provider.name` values (v1.42.0). The attribute is an open
 * enum — any string is valid — but prefer these for the listed vendors so
 * dashboards group consistently.
 */
export const GEN_AI_PROVIDER = {
  OPENAI: 'openai',
  ANTHROPIC: 'anthropic',
  AWS_BEDROCK: 'aws.bedrock',
  AZURE_AI_INFERENCE: 'azure.ai.inference',
  AZURE_AI_OPENAI: 'azure.ai.openai',
  COHERE: 'cohere',
  DEEPSEEK: 'deepseek',
  GCP_GEMINI: 'gcp.gemini',
  GCP_GEN_AI: 'gcp.gen_ai',
  GCP_VERTEX_AI: 'gcp.vertex_ai',
  GROQ: 'groq',
  IBM_WATSONX_AI: 'ibm.watsonx.ai',
  MISTRAL: 'mistral',
  MOONSHOT_AI: 'moonshot_ai',
  OLLAMA: 'ollama',
  PERPLEXITY: 'perplexity',
  X_AI: 'x_ai',
} as const;

/** A well-known provider value, or any other vendor string. */
export type GenAiProviderName =
  (typeof GEN_AI_PROVIDER)[keyof typeof GEN_AI_PROVIDER] | (string & {});

/** `gen_ai.output.type` values. */
export const GEN_AI_OUTPUT_TYPE = {
  TEXT: 'text',
  JSON: 'json',
  IMAGE: 'image',
  SPEECH: 'speech',
} as const;

export type GenAiOutputType =
  (typeof GEN_AI_OUTPUT_TYPE)[keyof typeof GEN_AI_OUTPUT_TYPE];

/** `gen_ai.tool.type` values. */
export const GEN_AI_TOOL_TYPE = {
  FUNCTION: 'function',
  EXTENSION: 'extension',
  DATASTORE: 'datastore',
} as const;

export type GenAiToolType =
  (typeof GEN_AI_TOOL_TYPE)[keyof typeof GEN_AI_TOOL_TYPE];

/**
 * Canonical metric instrument names (histograms). Each operation family has its
 * own duration metric; `OPERATION_DURATION` covers only the operations none of
 * the others name (create_agent, plan, memory).
 */
export const GEN_AI_METRIC = {
  OPERATION_DURATION: 'gen_ai.client.operation.duration',
  INFERENCE_DURATION: 'gen_ai.client.inference.duration',
  EMBEDDINGS_DURATION: 'gen_ai.client.embeddings.duration',
  CLIENT_INVOKE_AGENT_DURATION: 'gen_ai.client.invoke_agent.duration',
  INVOKE_AGENT_DURATION: 'gen_ai.invoke_agent.duration',
  EXECUTE_TOOL_DURATION: 'gen_ai.execute_tool.duration',
  RETRIEVAL_DURATION: 'gen_ai.retrieval.duration',
  TIME_TO_FIRST_CHUNK: 'gen_ai.client.inference.time_to_first_chunk',
  TIME_PER_OUTPUT_CHUNK: 'gen_ai.client.inference.time_per_output_chunk',
  INFERENCE_INPUT_TOKENS: 'gen_ai.client.inference.operation.input_tokens',
  INFERENCE_OUTPUT_TOKENS: 'gen_ai.client.inference.operation.output_tokens',
  EMBEDDINGS_INPUT_TOKENS: 'gen_ai.client.embeddings.operation.input_tokens',
  /** Autotel extension — the spec publishes no cost metric. */
  COST_USD: 'gen_ai.client.cost.usd',
} as const;

/**
 * Canonical token usage counters. Each counts the tokens of one category over
 * time, split by {@link GEN_AI.TOKEN_MODALITY} except the reasoning counter,
 * which the spec leaves unsplit.
 */
export const GEN_AI_USAGE_METRIC = {
  INPUT_TOKENS: 'gen_ai.client.inference.usage.input_tokens',
  OUTPUT_TOKENS: 'gen_ai.client.inference.usage.output_tokens',
  CACHE_READ_INPUT_TOKENS:
    'gen_ai.client.inference.usage.cache_read.input_tokens',
  CACHE_WRITE_INPUT_TOKENS:
    'gen_ai.client.inference.usage.cache_write.input_tokens',
  REASONING_OUTPUT_TOKENS:
    'gen_ai.client.inference.usage.reasoning.output_tokens',
} as const;

/** `gen_ai.token.modality` values. */
export const GEN_AI_TOKEN_MODALITY = {
  TEXT: 'text',
  IMAGE: 'image',
  AUDIO: 'audio',
  UNKNOWN: 'unknown',
} as const;

/** Canonical event names from the GenAI semantic conventions snapshot. */
export const GEN_AI_EVENT = {
  INFERENCE_OPERATION_DETAILS: 'gen_ai.client.inference.operation.details',
  EVALUATION_RESULT: 'gen_ai.evaluation.result',
  INFERENCE_EXCEPTION: 'gen_ai.client.inference.exception',
  EMBEDDINGS_EXCEPTION: 'gen_ai.client.embeddings.exception',
  CLIENT_INVOKE_AGENT_EXCEPTION: 'gen_ai.client.invoke_agent.exception',
  INVOKE_AGENT_EXCEPTION: 'gen_ai.invoke_agent.exception',
  EXECUTE_TOOL_EXCEPTION: 'gen_ai.execute_tool.exception',
  CLIENT_OPERATION_EXCEPTION: 'gen_ai.client.operation.exception',
} as const;

/**
 * The signal family an operation reports under: its span type, duration
 * metric and exception event. `invoke_agent`, `invoke_workflow` and the
 * `invoke_{framework_entrypoint}` pattern share the in-process agent family;
 * `remote` moves an agent invocation to the client family.
 */
export type GenAiOperationFamily =
  | 'inference'
  | 'embeddings'
  | 'invoke_agent'
  | 'client_invoke_agent'
  | 'execute_tool'
  | 'retrieval'
  | 'other';

export function genAiOperationFamily(
  operation: string | undefined,
  remote = false,
): GenAiOperationFamily {
  switch (operation) {
    case GEN_AI_OPERATION.CHAT:
    case GEN_AI_OPERATION.GENERATE_CONTENT:
    case GEN_AI_OPERATION.TEXT_COMPLETION: {
      return 'inference';
    }
    case GEN_AI_OPERATION.EMBEDDINGS: {
      return 'embeddings';
    }
    case GEN_AI_OPERATION.EXECUTE_TOOL: {
      return 'execute_tool';
    }
    case GEN_AI_OPERATION.RETRIEVAL: {
      return 'retrieval';
    }
  }
  if (operation?.startsWith('invoke_')) {
    return remote ? 'client_invoke_agent' : 'invoke_agent';
  }
  return 'other';
}

/**
 * Guard / budget event names (autotel extension — not part of the published
 * GenAI spec). Emitted by the `./guard` runtime when a rule crosses a warn or
 * stop threshold during an in-process agent run.
 */
export const GEN_AI_GUARD_EVENT = {
  /** A `warn`-action rule crossed its threshold; the run continues. */
  WARNING: 'gen_ai.guard.warning',
  /** A `stop`-action rule crossed its threshold; the run is halted. */
  STOP: 'gen_ai.guard.stop',
} as const;

/**
 * Event names that are autotel extensions (not in the published GenAI spec).
 */
export const GEN_AI_EXT_EVENT = {
  /**
   * Provider warnings surfaced for a call (e.g. an unsupported setting silently
   * dropped). Vendors and the AI SDK only log these; recording them keeps the
   * signal in your traces.
   */
  CLIENT_WARNINGS: 'gen_ai.client.warnings',
} as const;

/**
 * Compute the span name once you've already picked the canonical identifier for
 * the operation. Upstream templates vary by operation: inference and
 * embeddings use `request.model`, tools use `tool.name`, agents and
 * workflows use `agent.name`, and retrieval and memory spans use the
 * operation name alone.
 *
 * @example
 * ```ts
 * genAiSpanName('chat', 'gpt-4o');            // 'chat gpt-4o'
 * genAiSpanName('execute_tool', 'get_weather'); // 'execute_tool get_weather'
 * genAiSpanName('invoke_agent');              // 'invoke_agent'
 * ```
 */
export function genAiSpanName(
  operation: GenAiOperationName | (string & {}),
  identifier?: string | undefined,
): string {
  const id = identifier?.trim();
  return id ? `${operation} ${id}` : operation;
}
