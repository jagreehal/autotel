import { describe, expect, it } from 'vitest';
import {
  GEN_AI_AGENT_DURATION_BUCKETS_SECONDS,
  GEN_AI_COST_USD_BUCKETS,
  GEN_AI_DURATION_BUCKETS_SECONDS,
  GEN_AI_TOKEN_USAGE_BUCKETS,
  genAiMetricViews,
  llmHistogramAdvice,
} from './metrics.js';

describe('bucket arrays', () => {
  it('are sorted ascending and frozen', () => {
    for (const arr of [
      GEN_AI_DURATION_BUCKETS_SECONDS,
      GEN_AI_AGENT_DURATION_BUCKETS_SECONDS,
      GEN_AI_TOKEN_USAGE_BUCKETS,
      GEN_AI_COST_USD_BUCKETS,
    ]) {
      expect(Object.isFrozen(arr)).toBe(true);
      const sorted = arr.toSorted((a, b) => a - b);
      expect([...arr]).toEqual(sorted);
    }
  });

  it('token buckets follow the spec advice (1 … 67M)', () => {
    expect(GEN_AI_TOKEN_USAGE_BUCKETS[0]).toBe(1);
    expect(GEN_AI_TOKEN_USAGE_BUCKETS.at(-1)).toBe(67_108_864);
  });

  it('duration buckets follow the spec advice', () => {
    expect([...GEN_AI_DURATION_BUCKETS_SECONDS]).toEqual([
      0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60,
    ]);
    expect(GEN_AI_AGENT_DURATION_BUCKETS_SECONDS).toContain(21_600);
    expect(GEN_AI_AGENT_DURATION_BUCKETS_SECONDS.at(-1)).toBe(86_400);
  });
});

describe('llmHistogramAdvice', () => {
  it('returns a fresh mutable copy of the boundaries', () => {
    const a = llmHistogramAdvice('duration');
    expect(a.advice.explicitBucketBoundaries).toEqual([
      ...GEN_AI_DURATION_BUCKETS_SECONDS,
    ]);
    a.advice.explicitBucketBoundaries.push(999);
    expect(GEN_AI_DURATION_BUCKETS_SECONDS).not.toContain(999);
  });
});

describe('genAiMetricViews', () => {
  it('covers the canonical client instruments plus cost', () => {
    const names = genAiMetricViews().map((v) => v.instrumentName);
    expect(names).toEqual(
      expect.arrayContaining([
        'gen_ai.client.operation.duration',
        'gen_ai.client.inference.duration',
        'gen_ai.client.embeddings.duration',
        'gen_ai.client.invoke_agent.duration',
        'gen_ai.invoke_agent.duration',
        'gen_ai.execute_tool.duration',
        'gen_ai.retrieval.duration',
        'gen_ai.client.inference.time_to_first_chunk',
        'gen_ai.client.inference.time_per_output_chunk',
        'gen_ai.client.inference.operation.input_tokens',
        'gen_ai.client.inference.operation.output_tokens',
        'gen_ai.client.embeddings.operation.input_tokens',
        'gen_ai.client.cost.usd',
      ]),
    );
  });

  it('appends extra instruments', () => {
    const names = genAiMetricViews([
      { instrumentName: 'my.custom.tokens', kind: 'tokens' },
    ]).map((v) => v.instrumentName);
    expect(names).toContain('my.custom.tokens');
  });
});
