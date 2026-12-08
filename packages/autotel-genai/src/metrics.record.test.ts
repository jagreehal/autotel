import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { metrics } from '@opentelemetry/api';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { genAiMetricViews } from './metrics.js';
import { recordGenAiMetrics, resetGenAiInstruments } from './metrics.js';

let exporter: InMemoryMetricExporter;
let provider: MeterProvider;

beforeEach(() => {
  exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  provider = new MeterProvider({
    readers: [new PeriodicExportingMetricReader({ exporter })],
    views: genAiMetricViews(),
  });
  metrics.setGlobalMeterProvider(provider);
  resetGenAiInstruments();
});

afterEach(async () => {
  await provider.shutdown();
  metrics.disable();
  resetGenAiInstruments();
});

const exported = async () => {
  await provider.forceFlush();
  return new Map(
    exporter
      .getMetrics()
      .at(-1)!
      .scopeMetrics.flatMap((scope) => scope.metrics)
      .map((metric) => [metric.descriptor.name, metric]),
  );
};

it('exports the inference instruments with their attributes', async () => {
  recordGenAiMetrics({
    durationSeconds: 1.5,
    attributes: {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'openai',
      'gen_ai.request.model': 'gpt-4o',
      'gen_ai.input.messages': '[]',
    },
    inputTokens: 900,
    outputTokens: 120,
    costUsd: 0.0033,
    timeToFirstChunk: 0.42,
  });

  const byName = await exported();
  expect([...byName.keys()].toSorted()).toEqual([
    'gen_ai.client.cost.usd',
    'gen_ai.client.inference.duration',
    'gen_ai.client.inference.operation.input_tokens',
    'gen_ai.client.inference.operation.output_tokens',
    'gen_ai.client.inference.time_to_first_chunk',
    'gen_ai.client.inference.usage.input_tokens',
    'gen_ai.client.inference.usage.output_tokens',
  ]);

  // Each metric keeps only the attributes its convention lists.
  expect(
    byName.get('gen_ai.client.inference.duration')!.dataPoints[0]!.attributes,
  ).toEqual({
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openai',
    'gen_ai.request.model': 'gpt-4o',
  });
  expect(
    byName.get('gen_ai.client.inference.operation.input_tokens')!.dataPoints[0]!
      .value,
  ).toMatchObject({ sum: 900 });
});

it('records zero tokens and error.type for a failed inference', async () => {
  recordGenAiMetrics({
    durationSeconds: 0.3,
    attributes: {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'openai',
      'error.type': 'RateLimitError',
    },
  });

  const byName = await exported();
  const output = byName.get('gen_ai.client.inference.operation.output_tokens')!;
  expect(output.dataPoints[0]!.value).toMatchObject({ sum: 0 });
  expect(output.dataPoints[0]!.attributes['error.type']).toBe('RateLimitError');
});

it('records embeddings input tokens on their own histogram', async () => {
  recordGenAiMetrics({
    durationSeconds: 0.1,
    attributes: {
      'gen_ai.operation.name': 'embeddings',
      'gen_ai.provider.name': 'openai',
    },
    inputTokens: 42,
  });

  const byName = await exported();
  expect([...byName.keys()].toSorted()).toEqual([
    'gen_ai.client.embeddings.duration',
    'gen_ai.client.embeddings.operation.input_tokens',
  ]);
});

it('records agent and workflow invocations on gen_ai.invoke_agent.duration', async () => {
  recordGenAiMetrics({
    durationSeconds: 12,
    attributes: {
      'gen_ai.operation.name': 'invoke_workflow',
      'gen_ai.agent.name': 'triage',
      'gen_ai.agent.invocation.root': true,
      'gen_ai.provider.name': 'openai',
    },
  });

  const byName = await exported();
  const duration = byName.get('gen_ai.invoke_agent.duration')!;
  expect(duration.dataPoints[0]!.attributes).toEqual({
    'gen_ai.operation.name': 'invoke_workflow',
    'gen_ai.agent.name': 'triage',
    'gen_ai.agent.invocation.root': true,
  });
});

it('records tool runs on gen_ai.execute_tool.duration and nothing else', async () => {
  recordGenAiMetrics({
    durationSeconds: 0.2,
    attributes: {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'get_weather',
    },
  });

  const byName = await exported();
  expect([...byName.keys()]).toEqual(['gen_ai.execute_tool.duration']);
  expect(
    byName.get('gen_ai.execute_tool.duration')!.dataPoints[0]!.attributes,
  ).toEqual({ 'gen_ai.tool.name': 'get_weather' });
});

it('adds strictly positive token counts to the usage counters', async () => {
  recordGenAiMetrics({
    durationSeconds: 0.4,
    attributes: {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'anthropic',
      'error.type': 'TimeoutError',
    },
    inputTokens: 300,
    outputTokens: 0,
    cacheWriteInputTokens: 120,
  });

  const byName = await exported();
  const counters = [...byName.keys()].filter((name) =>
    name.startsWith('gen_ai.client.inference.usage.'),
  );
  // Zero and missing categories are not measurements.
  expect(counters.toSorted()).toEqual([
    'gen_ai.client.inference.usage.cache_write.input_tokens',
    'gen_ai.client.inference.usage.input_tokens',
  ]);
  expect(
    byName.get('gen_ai.client.inference.usage.cache_write.input_tokens')!
      .dataPoints[0]!,
  ).toMatchObject({
    value: 120,
    attributes: {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'anthropic',
      'gen_ai.token.modality': 'unknown',
      'error.type': 'TimeoutError',
    },
  });
});

it('keeps the end-of-call service tier off time to first chunk', async () => {
  const attributes = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openai',
    'gen_ai.response.service_tier': 'priority',
  };
  recordGenAiMetrics({ durationSeconds: 1, attributes, timeToFirstChunk: 0.2 });
  recordGenAiMetrics({
    durationSeconds: 1,
    attributes,
    timeToFirstChunk: 0.3,
    firstChunkServiceTier: 'default',
  });

  const byName = await exported();
  const points = byName.get(
    'gen_ai.client.inference.time_to_first_chunk',
  )!.dataPoints;
  expect(
    points.map((p) => p.attributes['gen_ai.response.service_tier']),
  ).toEqual([undefined, 'default']);
  // The duration still carries the tier the response reported.
  expect(
    byName.get('gen_ai.client.inference.duration')!.dataPoints[0]!.attributes[
      'gen_ai.response.service_tier'
    ],
  ).toBe('priority');
});

it('records a remote agent invocation on the client duration', async () => {
  recordGenAiMetrics({
    durationSeconds: 3,
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.provider.name': 'openai',
      'gen_ai.agent.name': 'support',
    },
    remote: true,
  });

  const byName = await exported();
  expect([...byName.keys()]).toEqual(['gen_ai.client.invoke_agent.duration']);
});
