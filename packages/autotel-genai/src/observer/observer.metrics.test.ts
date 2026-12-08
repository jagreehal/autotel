import {
  context as otelContext,
  metrics,
  SpanStatusCode,
  type Tracer,
} from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withGenAiMetricsOwner } from '../invocation.js';
import { resetGenAiInstruments } from '../metrics.js';
import { TestContextManager } from '../test-context-manager.js';
import { createGenAiObserver } from './observer.js';

let spanExporter: InMemorySpanExporter;
let tracerProvider: TracerProvider;
let tracer: Tracer;
let metricExporter: InMemoryMetricExporter;
let meterProvider: MeterProvider;

beforeEach(() => {
  spanExporter = new InMemorySpanExporter();
  tracerProvider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: spanExporter })],
  });
  tracer = tracerProvider.getTracer('observer-metrics-test');
  metricExporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE,
  );
  meterProvider = new MeterProvider({
    readers: [new PeriodicExportingMetricReader({ exporter: metricExporter })],
  });
  metrics.setGlobalMeterProvider(meterProvider);
  resetGenAiInstruments();
  otelContext.setGlobalContextManager(new TestContextManager());
});

afterEach(async () => {
  otelContext.disable();
  await tracerProvider.shutdown();
  await meterProvider.shutdown();
  metrics.disable();
  resetGenAiInstruments();
});

const exported = async () => {
  await meterProvider.forceFlush();
  const last = metricExporter.getMetrics().at(-1);
  return new Map(
    (last?.scopeMetrics ?? [])
      .flatMap((scope) => scope.metrics)
      .map((metric) => [metric.descriptor.name, metric]),
  );
};

const span = (name: string) => {
  const found = spanExporter.getFinishedSpans().find((s) => s.name === name);
  if (!found) throw new Error(`no span named "${name}"`);
  return found;
};

describe('createGenAiObserver metrics', () => {
  it('records durations per operation and tokens from the chat leaf only', async () => {
    const observe = createGenAiObserver({ tracer });
    observe({ type: 'agent.start', id: 'a', agent: { name: 'planner' } });
    observe({
      type: 'chat.start',
      id: 'c',
      parentId: 'a',
      request: { provider: 'openai', model: 'gpt-4o' },
    });
    observe({
      type: 'chat.end',
      id: 'c',
      usage: {
        inputTokens: 400,
        outputTokens: 80,
        cacheReadInputTokens: 100,
        reasoningOutputTokens: 30,
      },
    });
    observe({
      type: 'tool.start',
      id: 't',
      parentId: 'a',
      tool: { name: 'search' },
    });
    observe({ type: 'tool.end', id: 't' });
    observe({ type: 'agent.end', id: 'a' });

    const byName = await exported();
    expect([...byName.keys()].toSorted()).toEqual([
      'gen_ai.client.inference.duration',
      'gen_ai.client.inference.operation.input_tokens',
      'gen_ai.client.inference.operation.output_tokens',
      'gen_ai.client.inference.usage.cache_read.input_tokens',
      'gen_ai.client.inference.usage.input_tokens',
      'gen_ai.client.inference.usage.output_tokens',
      'gen_ai.client.inference.usage.reasoning.output_tokens',
      'gen_ai.execute_tool.duration',
      'gen_ai.invoke_agent.duration',
    ]);
    const agent = byName.get('gen_ai.invoke_agent.duration')!.dataPoints;
    expect(agent).toHaveLength(1);
    expect(agent[0]!.attributes).toEqual({
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'planner',
      'gen_ai.agent.invocation.root': true,
    });
    const input = byName.get(
      'gen_ai.client.inference.usage.input_tokens',
    )!.dataPoints;
    expect(input).toHaveLength(1);
    expect(input[0]!.value).toBe(400);
    expect(input[0]!.attributes).toMatchObject({
      'gen_ai.provider.name': 'openai',
      'gen_ai.token.modality': 'unknown',
    });
    // The reasoning counter is the one the spec leaves unsplit by modality.
    expect(
      byName.get('gen_ai.client.inference.usage.reasoning.output_tokens')!
        .dataPoints[0]!.attributes,
    ).not.toHaveProperty('gen_ai.token.modality');
  });

  it('records a remote agent on gen_ai.client.invoke_agent.duration', async () => {
    const observe = createGenAiObserver({ tracer });
    observe({
      type: 'agent.start',
      id: 'r',
      remote: true,
      provider: 'openai',
      agent: { name: 'support', id: 'asst_1' },
    });
    observe({ type: 'agent.end', id: 'r' });

    const byName = await exported();
    expect([...byName.keys()]).toEqual(['gen_ai.client.invoke_agent.duration']);
    expect(
      byName.get('gen_ai.client.invoke_agent.duration')!.dataPoints[0]!
        .attributes,
    ).toMatchObject({ 'gen_ai.agent.name': 'support' });
  });

  it('sets error.type on the span and its metrics from the error class', async () => {
    class RateLimitError extends Error {}
    const observe = createGenAiObserver({ tracer });
    observe({
      type: 'chat.start',
      id: 'c',
      request: { provider: 'openai', model: 'gpt-4o' },
    });
    observe({ type: 'chat.end', id: 'c', error: new RateLimitError('429') });
    observe({ type: 'tool.start', id: 't', tool: { name: 'lookup' } });
    observe({ type: 'tool.end', id: 't', error: 'gave up' });

    expect(span('chat gpt-4o').attributes['error.type']).toBe('RateLimitError');
    expect(span('execute_tool lookup').attributes['error.type']).toBe('_OTHER');
    const byName = await exported();
    expect(
      byName.get('gen_ai.client.inference.duration')!.dataPoints[0]!.attributes[
        'error.type'
      ],
    ).toBe('RateLimitError');
    expect(
      byName.get('gen_ai.execute_tool.duration')!.dataPoints[0]!.attributes,
    ).toEqual({ 'gen_ai.tool.name': 'lookup', 'error.type': '_OTHER' });
  });

  it('marks an error-shaped tool result as failed without an exception', async () => {
    const observe = createGenAiObserver({ tracer });
    observe({ type: 'tool.start', id: 't', tool: { name: 'lookup' } });
    observe({ type: 'tool.end', id: 't', isErrorResult: true });

    const tool = span('execute_tool lookup');
    expect(tool.status.code).toBe(SpanStatusCode.ERROR);
    expect(tool.attributes['error.type']).toBe('_OTHER');
    expect(tool.events).toHaveLength(0);
    const byName = await exported();
    expect(
      byName.get('gen_ai.execute_tool.duration')!.dataPoints[0]!.attributes[
        'error.type'
      ],
    ).toBe('_OTHER');
  });

  it('records embeddings on their own duration and token histogram', async () => {
    const observe = createGenAiObserver({ tracer });
    observe({
      type: 'chat.start',
      id: 'e',
      request: {
        operation: 'embeddings',
        provider: 'openai',
        model: 'text-embedding-3-small',
      },
    });
    observe({ type: 'chat.end', id: 'e', usage: { inputTokens: 12 } });

    const byName = await exported();
    expect([...byName.keys()].toSorted()).toEqual([
      'gen_ai.client.embeddings.duration',
      'gen_ai.client.embeddings.operation.input_tokens',
    ]);
  });

  it('leaves a model call inside a traceGenAI of the same family to the wrapper', async () => {
    const observe = createGenAiObserver({ tracer });
    otelContext.with(
      withGenAiMetricsOwner(otelContext.active(), 'inference'),
      () => {
        observe({
          type: 'chat.start',
          id: 'c',
          request: { provider: 'openai', model: 'gpt-4o' },
        });
        observe({ type: 'chat.end', id: 'c', usage: { inputTokens: 5 } });
      },
    );

    expect(span('chat gpt-4o').attributes['gen_ai.usage.input_tokens']).toBe(5);
    const byName = await exported();
    expect([...byName.keys()]).toEqual([]);
  });
});
