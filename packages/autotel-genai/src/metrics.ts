/**
 * LLM-tuned histogram buckets and Views.
 *
 * Default OpenTelemetry histogram buckets target HTTP latency (0ms–10s) and
 * small counter values. GenAI workloads have very different shapes:
 *
 *   - **Duration**: single-token prompts can be fast (50ms); long generations
 *     and reasoning models run for minutes. Default buckets crush everything
 *     above 10s into one bucket.
 *   - **Token usage**: heavily right-skewed, from tens of tokens to
 *     million-token context windows.
 *   - **Cost (USD)**: per-request values are tiny (fractions of a cent), so
 *     linear buckets waste resolution at the low end.
 *
 * This module exposes empirically-chosen bucket arrays and a View helper so you
 * can apply them to your `MeterProvider` without knowing the exact instrument
 * names emitted by OpenAI/Anthropic/Traceloop/AI-SDK plugins. Bucket boundaries
 * match the advice published in the OpenTelemetry GenAI semantic conventions.
 *
 * @example
 * ```typescript
 * import { NodeSDK } from '@opentelemetry/sdk-node';
 * import { genAiMetricViews } from 'autotel-genai/metrics';
 *
 * const sdk = new NodeSDK({
 *   serviceName: 'my-agent',
 *   views: [...genAiMetricViews()],
 * });
 * sdk.start();
 * ```
 */

import {
  metrics as otelMetrics,
  type Attributes,
  type Counter,
  type Histogram,
  type MeterProvider,
} from '@opentelemetry/api';
import { AggregationType, type ViewOptions } from '@opentelemetry/sdk-metrics';
import {
  GEN_AI,
  GEN_AI_METRIC,
  GEN_AI_TOKEN_MODALITY,
  GEN_AI_USAGE_METRIC,
  genAiOperationFamily,
  type GenAiOperationFamily,
} from './semconv.js';
import { asString } from './values.js';

/**
 * Duration buckets for GenAI operations, in **seconds**. Matches the spec's
 * advice for the inference, embeddings, tool, retrieval and generic operation
 * durations and the streaming-timing metrics.
 */
export const GEN_AI_DURATION_BUCKETS_SECONDS: readonly number[] = Object.freeze(
  [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
);

/**
 * Duration buckets for agent invocations, in **seconds**: the spec's advice for
 * `gen_ai.invoke_agent.duration` and `gen_ai.client.invoke_agent.duration`,
 * from 100ms up to a day.
 */
export const GEN_AI_AGENT_DURATION_BUCKETS_SECONDS: readonly number[] =
  Object.freeze([
    0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200,
    21_600, 43_200, 86_400,
  ]);

/**
 * Token-count buckets for the per-operation token histograms. Matches the
 * spec's published advice: tiny prompts through million-token context windows.
 */
export const GEN_AI_TOKEN_USAGE_BUCKETS: readonly number[] = Object.freeze([
  1, 4, 16, 64, 256, 1024, 4096, 16_384, 65_536, 262_144, 1_048_576, 4_194_304,
  16_777_216, 67_108_864,
]);

/**
 * USD cost buckets. Sub-cent resolution at the low end (fractions of a cent per
 * small call) up to tens of dollars (batch jobs, Opus/o-series runs).
 */
export const GEN_AI_COST_USD_BUCKETS: readonly number[] = Object.freeze([
  0.00001, 0.0001, 0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50,
]);

/** Histogram bucket family. */
export type GenAiHistogramKind =
  'duration' | 'agent-duration' | 'tokens' | 'cost';

function boundariesFor(kind: GenAiHistogramKind): number[] {
  switch (kind) {
    case 'duration': {
      return [...GEN_AI_DURATION_BUCKETS_SECONDS];
    }
    case 'agent-duration': {
      return [...GEN_AI_AGENT_DURATION_BUCKETS_SECONDS];
    }
    case 'tokens': {
      return [...GEN_AI_TOKEN_USAGE_BUCKETS];
    }
    case 'cost': {
      return [...GEN_AI_COST_USD_BUCKETS];
    }
  }
}

/**
 * Instrument-level advice object for `createHistogram(name, advice)`. Use when
 * you control instrument creation (e.g. custom business GenAI metrics);
 * {@link genAiMetricViews} is better when the metric comes from a plugin.
 */
/** Histogram advice carrying the bucket boundaries for one GenAI histogram. */
export interface GenAiHistogramAdvice {
  advice: { explicitBucketBoundaries: number[] };
}

export function llmHistogramAdvice(
  kind: GenAiHistogramKind,
): GenAiHistogramAdvice {
  return { advice: { explicitBucketBoundaries: boundariesFor(kind) } };
}

type GenAiMetricName = (typeof GEN_AI_METRIC)[keyof typeof GEN_AI_METRIC];

/** Every histogram autotel knows, with its description, unit and buckets. */
const HISTOGRAMS = {
  [GEN_AI_METRIC.OPERATION_DURATION]: {
    description: 'GenAI operation duration',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.INFERENCE_DURATION]: {
    description: 'GenAI client inference operation duration',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.EMBEDDINGS_DURATION]: {
    description: 'GenAI client embeddings operation duration',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.CLIENT_INVOKE_AGENT_DURATION]: {
    description: 'GenAI client invoke agent operation duration',
    unit: 's',
    kind: 'agent-duration',
  },
  [GEN_AI_METRIC.INVOKE_AGENT_DURATION]: {
    description: 'Duration of an in-process agent or workflow invocation',
    unit: 's',
    kind: 'agent-duration',
  },
  [GEN_AI_METRIC.EXECUTE_TOOL_DURATION]: {
    description: 'Duration of a single tool execution',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.RETRIEVAL_DURATION]: {
    description: 'Duration of a retrieval operation',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.TIME_TO_FIRST_CHUNK]: {
    description: 'Seconds from request start to the first streamed chunk',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.TIME_PER_OUTPUT_CHUNK]: {
    description: 'Seconds between streamed output chunks',
    unit: 's',
    kind: 'duration',
  },
  [GEN_AI_METRIC.INFERENCE_INPUT_TOKENS]: {
    description: 'Input tokens used per inference operation',
    unit: '{token}',
    kind: 'tokens',
  },
  [GEN_AI_METRIC.INFERENCE_OUTPUT_TOKENS]: {
    description: 'Output tokens used per inference operation',
    unit: '{token}',
    kind: 'tokens',
  },
  [GEN_AI_METRIC.EMBEDDINGS_INPUT_TOKENS]: {
    description: 'Input tokens used per embeddings operation',
    unit: '{token}',
    kind: 'tokens',
  },
  // Autotel extension: the spec publishes no cost metric.
  [GEN_AI_METRIC.COST_USD]: {
    description: 'Estimated USD cost of a GenAI operation',
    unit: '{USD}',
    kind: 'cost',
  },
} satisfies Record<
  GenAiMetricName,
  { description: string; unit: string; kind: GenAiHistogramKind }
>;

/**
 * Returns `View`s that re-bucket the standard OpenTelemetry GenAI histograms.
 * Pass the result to your `MeterProvider`'s `views` option.
 *
 * Covers every canonical GenAI histogram in {@link GEN_AI_METRIC} (operation,
 * inference, embeddings, agent, tool and retrieval durations, streaming
 * timings, per-operation token counts) plus `gen_ai.client.cost.usd` (autotel
 * extension; no-op if not emitted).
 *
 * Add more instrument patterns via `extra` if you emit custom GenAI metrics.
 */
export function genAiMetricViews(
  extra: { instrumentName: string; kind: GenAiHistogramKind }[] = [],
): ViewOptions[] {
  const defaults = Object.entries(HISTOGRAMS).map(
    ([instrumentName, { kind }]) => ({ instrumentName, kind }),
  );
  return [...defaults, ...extra].map(
    ({ instrumentName, kind }) =>
      ({
        instrumentName,
        aggregation: {
          type: AggregationType.EXPLICIT_BUCKET_HISTOGRAM,
          options: { boundaries: boundariesFor(kind) },
        },
      }) satisfies ViewOptions,
  );
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

/** One completed GenAI operation, as {@link recordGenAiMetrics} needs it. */
export interface GenAiMetricInput {
  /** Wall-clock seconds for the operation. */
  durationSeconds: number;
  /**
   * Everything known about the operation: `gen_ai.operation.name` picks the
   * metrics, and each metric keeps only the attributes its convention lists.
   */
  attributes: Attributes;
  inputTokens?: number;
  outputTokens?: number;
  /** Subset of `inputTokens` served from a provider cache. */
  cacheReadInputTokens?: number;
  /** Subset of `inputTokens` written to a provider cache. */
  cacheWriteInputTokens?: number;
  /** Subset of `outputTokens` spent on reasoning. */
  reasoningOutputTokens?: number;
  costUsd?: number;
  timeToFirstChunk?: number;
  /**
   * The service tier the provider reported by the first streamed chunk. The
   * end-of-call tier is left off time to first chunk: the spec allows it there
   * only when it was known when the chunk arrived.
   */
  firstChunkServiceTier?: string;
  /**
   * The agent invocation was a call to a remote agent, which reports on
   * `gen_ai.client.invoke_agent.duration` instead of the in-process metric.
   */
  remote?: boolean;
}

const ERROR_TYPE = 'error.type';
const CLIENT_KEYS = [
  GEN_AI.OPERATION_NAME,
  GEN_AI.PROVIDER_NAME,
  GEN_AI.REQUEST_MODEL,
  GEN_AI.RESPONSE_MODEL,
  GEN_AI.SERVER_ADDRESS,
  GEN_AI.SERVER_PORT,
];
const INFERENCE_KEYS = [...CLIENT_KEYS, GEN_AI.RESPONSE_SERVICE_TIER];

/** The duration metric of each operation family and the attributes it keeps. */
const DURATION_OF = {
  inference: {
    name: GEN_AI_METRIC.INFERENCE_DURATION,
    keys: [...INFERENCE_KEYS, ERROR_TYPE],
  },
  embeddings: {
    name: GEN_AI_METRIC.EMBEDDINGS_DURATION,
    keys: [...CLIENT_KEYS, ERROR_TYPE],
  },
  invoke_agent: {
    name: GEN_AI_METRIC.INVOKE_AGENT_DURATION,
    keys: [
      GEN_AI.OPERATION_NAME,
      GEN_AI.AGENT_NAME,
      GEN_AI.AGENT_INVOCATION_ROOT,
      GEN_AI.REQUEST_MODEL,
      ERROR_TYPE,
    ],
  },
  client_invoke_agent: {
    name: GEN_AI_METRIC.CLIENT_INVOKE_AGENT_DURATION,
    keys: [
      GEN_AI.OPERATION_NAME,
      GEN_AI.PROVIDER_NAME,
      GEN_AI.AGENT_NAME,
      GEN_AI.REQUEST_MODEL,
      GEN_AI.SERVER_ADDRESS,
      GEN_AI.SERVER_PORT,
      ERROR_TYPE,
    ],
  },
  execute_tool: {
    name: GEN_AI_METRIC.EXECUTE_TOOL_DURATION,
    keys: [GEN_AI.TOOL_NAME, GEN_AI.TOOL_TYPE, GEN_AI.AGENT_NAME, ERROR_TYPE],
  },
  retrieval: {
    name: GEN_AI_METRIC.RETRIEVAL_DURATION,
    keys: [GEN_AI.OPERATION_NAME, ERROR_TYPE],
  },
  other: {
    name: GEN_AI_METRIC.OPERATION_DURATION,
    keys: [...CLIENT_KEYS, ERROR_TYPE],
  },
} satisfies Record<
  GenAiOperationFamily,
  { name: GenAiMetricName; keys: string[] }
>;

function pick(attributes: Attributes, keys: readonly string[]): Attributes {
  const picked: Attributes = {};
  for (const key of keys) {
    if (attributes[key] !== undefined) picked[key] = attributes[key];
  }
  return picked;
}

type GenAiUsageMetricName =
  (typeof GEN_AI_USAGE_METRIC)[keyof typeof GEN_AI_USAGE_METRIC];

const USAGE_COUNTERS = {
  [GEN_AI_USAGE_METRIC.INPUT_TOKENS]:
    'The number of input (prompt) tokens used, including cached tokens',
  [GEN_AI_USAGE_METRIC.OUTPUT_TOKENS]:
    'The number of output (completion) tokens used, including reasoning tokens',
  [GEN_AI_USAGE_METRIC.CACHE_READ_INPUT_TOKENS]:
    'The number of input tokens served from a provider-managed cache',
  [GEN_AI_USAGE_METRIC.CACHE_WRITE_INPUT_TOKENS]:
    'The number of input tokens written to a provider-managed cache',
  [GEN_AI_USAGE_METRIC.REASONING_OUTPUT_TOKENS]:
    'The number of output tokens used for reasoning',
} satisfies Record<GenAiUsageMetricName, string>;

let instruments = new Map<GenAiMetricName, Histogram>();
let counters = new Map<GenAiUsageMetricName, Counter>();
let instrumentsProvider: MeterProvider | undefined;

/**
 * Instruments are created on first record and cached against the provider they
 * came from. Keyed on the provider because a `shutdown()` / `init()` cycle —
 * hot reload, a test suite, a serverless container re-initialising — installs a
 * new one, and instruments bound to the old one record into nothing.
 */
function currentProvider(): MeterProvider {
  const provider = otelMetrics.getMeterProvider();
  if (instrumentsProvider !== provider) {
    instrumentsProvider = provider;
    instruments = new Map();
    counters = new Map();
  }
  return provider;
}

function counter(name: GenAiUsageMetricName): Counter {
  const provider = currentProvider();
  let instrument = counters.get(name);
  if (!instrument) {
    instrument = provider.getMeter('autotel-genai').createCounter(name, {
      description: USAGE_COUNTERS[name],
      unit: '{token}',
    });
    counters.set(name, instrument);
  }
  return instrument;
}

function histogram(name: GenAiMetricName): Histogram {
  const provider = currentProvider();
  let instrument = instruments.get(name);
  if (!instrument) {
    const { description, unit, kind } = HISTOGRAMS[name];
    instrument = provider.getMeter('autotel-genai').createHistogram(name, {
      description,
      unit,
      ...llmHistogramAdvice(kind),
    });
    instruments.set(name, instrument);
  }
  return instrument;
}

/**
 * Drop the cached instruments so the next record rebuilds them against the
 * current `MeterProvider`.
 *
 * @internal Exported for tests that swap providers between cases. Production
 * code registers one provider in `init()` and never needs this.
 */
export function resetGenAiInstruments(): void {
  instruments = new Map();
  counters = new Map();
  instrumentsProvider = undefined;
}

/**
 * Record the canonical GenAI metrics for one completed operation.
 *
 * The operation name picks the duration metric. Inference also records its
 * input and output token histograms, and embeddings its input token histogram,
 * on every operation, failed ones included: `0` when the response carried no
 * usage, as the spec asks. Time to first chunk is recorded only when given.
 *
 * Called by `traceGenAI`; you only need it when instrumenting a GenAI call
 * some other way. Without a registered `MeterProvider` every call is a no-op,
 * so this costs nothing in a traces-only setup.
 */
export function recordGenAiMetrics(input: GenAiMetricInput): void {
  const attributes = input.attributes;
  const family = genAiOperationFamily(
    asString(attributes[GEN_AI.OPERATION_NAME]),
    input.remote,
  );
  const duration = DURATION_OF[family];
  histogram(duration.name).record(
    input.durationSeconds,
    pick(attributes, duration.keys),
  );

  if (family === 'inference') {
    const tokenAttributes = pick(attributes, [...INFERENCE_KEYS, ERROR_TYPE]);
    histogram(GEN_AI_METRIC.INFERENCE_INPUT_TOKENS).record(
      input.inputTokens ?? 0,
      tokenAttributes,
    );
    histogram(GEN_AI_METRIC.INFERENCE_OUTPUT_TOKENS).record(
      input.outputTokens ?? 0,
      tokenAttributes,
    );
    if (input.timeToFirstChunk !== undefined) {
      const firstChunk = pick(attributes, CLIENT_KEYS);
      if (input.firstChunkServiceTier !== undefined) {
        firstChunk[GEN_AI.RESPONSE_SERVICE_TIER] = input.firstChunkServiceTier;
      }
      histogram(GEN_AI_METRIC.TIME_TO_FIRST_CHUNK).record(
        input.timeToFirstChunk,
        firstChunk,
      );
    }
    recordUsageCounters(input, tokenAttributes);
  }
  if (family === 'embeddings') {
    histogram(GEN_AI_METRIC.EMBEDDINGS_INPUT_TOKENS).record(
      input.inputTokens ?? 0,
      pick(attributes, [...CLIENT_KEYS, ERROR_TYPE]),
    );
  }
  if (input.costUsd !== undefined) {
    histogram(GEN_AI_METRIC.COST_USD).record(
      input.costUsd,
      pick(attributes, [...CLIENT_KEYS, ERROR_TYPE]),
    );
  }
}

/**
 * The token usage counters for one inference. Each measurement must be a
 * strictly positive count, so zero and missing categories record nothing. No
 * source here splits tokens by modality, which the spec asks to record as
 * `unknown`.
 */
function recordUsageCounters(
  input: GenAiMetricInput,
  attributes: Attributes,
): void {
  const byModality = {
    ...attributes,
    [GEN_AI.TOKEN_MODALITY]: GEN_AI_TOKEN_MODALITY.UNKNOWN,
  };
  const add = (
    name: GenAiUsageMetricName,
    value: number | undefined,
    metricAttributes: Attributes,
  ): void => {
    if (value !== undefined && value > 0) {
      counter(name).add(value, metricAttributes);
    }
  };
  add(GEN_AI_USAGE_METRIC.INPUT_TOKENS, input.inputTokens, byModality);
  add(GEN_AI_USAGE_METRIC.OUTPUT_TOKENS, input.outputTokens, byModality);
  add(
    GEN_AI_USAGE_METRIC.CACHE_READ_INPUT_TOKENS,
    input.cacheReadInputTokens,
    byModality,
  );
  add(
    GEN_AI_USAGE_METRIC.CACHE_WRITE_INPUT_TOKENS,
    input.cacheWriteInputTokens,
    byModality,
  );
  add(
    GEN_AI_USAGE_METRIC.REASONING_OUTPUT_TOKENS,
    input.reasoningOutputTokens,
    attributes,
  );
}
