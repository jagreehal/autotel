import { AsyncLocalStorage } from 'node:async_hooks';
import {
  context as otelContext,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  type Context,
  type ContextManager,
  type Tracer,
} from '@opentelemetry/api';
import {
  TracerProvider,
  InMemorySpanExporter,
  type ReadableSpan,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEN_AI } from '../semconv.js';
import {
  autotelTelemetry,
  type JsonValue,
  type ProviderResponseView,
} from './ai-sdk-telemetry.js';

// The context runners rely on the ambient OpenTelemetry ContextManager — the
// same one a real Node app gets from TracerProvider/sdk-node. BasicTracer
// registers none, so register a minimal AsyncLocalStorage-backed manager (set
// once globally) to exercise context propagation in tests.
class AlsContextManager implements ContextManager {
  private readonly als = new AsyncLocalStorage<Context>();
  active(): Context {
    return this.als.getStore() ?? ROOT_CONTEXT;
  }
  with<A extends unknown[], F extends (...args: A) => ReturnType<F>>(
    context: Context,
    fn: F,
    thisArg?: ThisParameterType<F>,
    ...args: A
  ): ReturnType<F> {
    return this.als.run(context, () => fn.apply(thisArg, args));
  }
  bind<T>(_context: Context, target: T): T {
    return target;
  }
  enable(): this {
    return this;
  }
  disable(): this {
    return this;
  }
}
otelContext.setGlobalContextManager(new AlsContextManager());

let exporter: InMemorySpanExporter;
let provider: TracerProvider;
let tracer: Tracer;

beforeEach(() => {
  exporter = new InMemorySpanExporter();
  provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });
  tracer = provider.getTracer('ai-sdk-telemetry-test');
});

afterEach(async () => {
  await provider.shutdown();
});

const spans = () => exporter.getFinishedSpans();
const byName = (name: string): ReadableSpan[] =>
  spans().filter((s) => s.name === name);
const one = (name: string): ReadableSpan => {
  const matches = byName(name);
  if (matches.length !== 1) {
    throw new Error(
      `expected exactly one span named "${name}", got ${matches.length}`,
    );
  }
  return matches[0]!;
};
const parentIdOf = (span: ReadableSpan) => span.parentSpanContext?.spanId;

describe('autotelTelemetry — single text generation', () => {
  it('emits invoke_agent → chat with usage, cost, and streaming timing', () => {
    const t = autotelTelemetry({ tracer });

    t.onStart({
      callId: 'c1',
      operationId: 'ai.generateText',
      provider: 'openai',
      modelId: 'gpt-4o',
      functionId: 'story-agent',
    });
    t.onLanguageModelCallStart({
      callId: 'c1',
      provider: 'openai',
      modelId: 'gpt-4o',
      temperature: 0.7,
      maxOutputTokens: 256,
    });
    t.onLanguageModelCallEnd({
      callId: 'c1',
      modelId: 'gpt-4o',
      responseId: 'resp_1',
      finishReason: 'stop',
      usage: { inputTokens: 1000, outputTokens: 500 },
      performance: {
        responseTimeMs: 2000,
        effectiveOutputTokensPerSecond: 250,
        timeToFirstOutputMs: 400,
      },
    });
    t.onEnd({ callId: 'c1' });

    const agent = one('invoke_agent story-agent');
    expect(agent.kind).toBe(SpanKind.INTERNAL);
    expect(agent.attributes[GEN_AI.OPERATION_NAME]).toBe('invoke_agent');
    expect(agent.attributes[GEN_AI.PROVIDER_NAME]).toBe('openai');

    const chat = one('chat gpt-4o');
    expect(chat.kind).toBe(SpanKind.CLIENT);
    expect(parentIdOf(chat)).toBe(agent.spanContext().spanId);
    expect(chat.attributes[GEN_AI.REQUEST_TEMPERATURE]).toBe(0.7);
    expect(chat.attributes[GEN_AI.REQUEST_MAX_TOKENS]).toBe(256);
    expect(chat.attributes[GEN_AI.REQUEST_STREAM]).toBe(false);
    expect(chat.attributes[GEN_AI.USAGE_INPUT_TOKENS]).toBe(1000);
    expect(chat.attributes[GEN_AI.USAGE_OUTPUT_TOKENS]).toBe(500);
    expect(chat.attributes[GEN_AI.RESPONSE_ID]).toBe('resp_1');
    expect(chat.attributes[GEN_AI.RESPONSE_FINISH_REASONS]).toEqual(['stop']);

    // Cost is priced from the registered prices, a differentiator over @ai-sdk/otel.
    expect(chat.attributes[GEN_AI.USAGE_COST_USD]).toBeGreaterThan(0);

    // Streaming timing (autotel extensions + spec time_to_first_chunk).
    expect(chat.attributes[GEN_AI.RESPONSE_TIME_TO_FIRST_CHUNK]).toBeCloseTo(
      0.4,
    );
    expect(chat.attributes[GEN_AI.RESPONSE_TIME_TO_FINISH]).toBeCloseTo(2);
    expect(chat.attributes[GEN_AI.RESPONSE_OUTPUT_TOKENS_PER_SECOND]).toBe(250);
  });
});

describe('autotelTelemetry — tool loop', () => {
  it('nests tool spans and a second chat under the same invoke_agent root', () => {
    const t = autotelTelemetry({ tracer });

    t.onStart({
      callId: 'c2',
      operationId: 'ai.generateText',
      provider: 'anthropic',
      modelId: 'claude-sonnet-4-5',
    });
    // Step 1: model asks for a tool call.
    t.onLanguageModelCallStart({ callId: 'c2', modelId: 'claude-sonnet-4-5' });
    t.onLanguageModelCallEnd({
      callId: 'c2',
      modelId: 'claude-sonnet-4-5',
      finishReason: 'tool-calls',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
    t.onToolExecutionStart({
      callId: 'c2',
      toolCall: {
        toolCallId: 'tc1',
        toolName: 'getWeather',
        input: { city: 'SF' },
      },
      recordInputs: true,
    });
    t.onToolExecutionEnd({
      callId: 'c2',
      toolCall: { toolCallId: 'tc1', toolName: 'getWeather' },
      toolOutput: { type: 'tool-result', output: { tempC: 18 } },
      recordOutputs: true,
    });
    // Step 2: model produces the final answer.
    t.onLanguageModelCallStart({ callId: 'c2', modelId: 'claude-sonnet-4-5' });
    t.onLanguageModelCallEnd({
      callId: 'c2',
      modelId: 'claude-sonnet-4-5',
      finishReason: 'stop',
      usage: { inputTokens: 130, outputTokens: 40 },
    });
    t.onEnd({ callId: 'c2' });

    // No functionId: the span is unnamed rather than named after the model.
    const agent = one('invoke_agent');
    expect(agent.attributes[GEN_AI.AGENT_NAME]).toBeUndefined();
    const chats = byName('chat claude-sonnet-4-5');
    const tool = one('execute_tool getWeather');

    expect(chats).toHaveLength(2);
    for (const chat of chats) {
      expect(parentIdOf(chat)).toBe(agent.spanContext().spanId);
    }
    expect(parentIdOf(tool)).toBe(agent.spanContext().spanId);
    expect(tool.attributes[GEN_AI.TOOL_NAME]).toBe('getWeather');
    expect(tool.attributes[GEN_AI.TOOL_CALL_ID]).toBe('tc1');
    expect(tool.attributes[GEN_AI.TOOL_TYPE]).toBe('function');
  });

  it('marks a tool span errored when the tool execution fails', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c3',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
    });
    t.onToolExecutionStart({
      callId: 'c3',
      toolCall: { toolCallId: 'tc9', toolName: 'flaky' },
    });
    t.onToolExecutionEnd({
      callId: 'c3',
      toolCall: { toolCallId: 'tc9', toolName: 'flaky' },
      toolOutput: { type: 'tool-error', error: new Error('boom') },
    });
    t.onEnd({ callId: 'c3' });

    const tool = one('execute_tool flaky');
    expect(tool.status.code).toBe(SpanStatusCode.ERROR);
    expect(tool.status.message).toBe('boom');
    expect(tool.attributes['error.type']).toBe('Error');
    // Content capture is off, so the error is not recorded as the result.
    expect(tool.attributes[GEN_AI.TOOL_CALL_RESULT]).toBeUndefined();
  });

  it('records a failed tool error as its result when content capture is on', () => {
    const t = autotelTelemetry({ tracer, captureContent: true });
    t.onStart({ callId: 'c3b', operationId: 'ai.generateText' });
    t.onToolExecutionStart({
      callId: 'c3b',
      toolCall: { toolCallId: 'tc9', toolName: 'flaky' },
    });
    t.onToolExecutionEnd({
      callId: 'c3b',
      toolCall: { toolCallId: 'tc9', toolName: 'flaky' },
      toolOutput: { type: 'tool-error', error: new Error('city not found') },
    });
    t.onEnd({ callId: 'c3b' });

    const tool = one('execute_tool flaky');
    expect(tool.status.code).toBe(SpanStatusCode.ERROR);
    expect(tool.attributes[GEN_AI.TOOL_CALL_RESULT]).toBe('city not found');
  });

  it('records the offered tools on the chat span only when content capture is on', () => {
    const tools = [
      {
        type: 'function',
        name: 'weather',
        description: 'Current weather',
        inputSchema: { type: 'object' },
      },
    ];
    for (const captureContent of [false, true]) {
      const t = autotelTelemetry({ tracer, captureContent });
      const callId = `defs-${captureContent}`;
      t.onStart({ callId, operationId: 'ai.generateText' });
      t.onLanguageModelCallStart({ callId, modelId: 'gpt-4o', tools });
      t.onLanguageModelCallEnd({ callId, modelId: 'gpt-4o' });
      t.onEnd({ callId });
    }

    const [off, on] = byName('chat gpt-4o');
    expect(off!.attributes[GEN_AI.TOOL_DEFINITIONS]).toBeUndefined();
    expect(JSON.parse(String(on!.attributes[GEN_AI.TOOL_DEFINITIONS]))).toEqual(
      [
        {
          type: 'function',
          name: 'weather',
          description: 'Current weather',
          parameters: { type: 'object' },
        },
      ],
    );
  });

  it('assigns distinct spans to anonymous tool executions', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c2a',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
    });

    t.onToolExecutionStart({
      callId: 'c2a',
      toolCall: { toolName: 'first' },
    });
    t.onToolExecutionStart({
      callId: 'c2a',
      toolCall: { toolName: 'second' },
    });
    t.onToolExecutionEnd({
      callId: 'c2a',
      toolCall: { toolName: 'first' },
      toolOutput: { type: 'tool-result', output: { ok: 1 } },
    });
    t.onToolExecutionEnd({
      callId: 'c2a',
      toolCall: { toolName: 'second' },
      toolOutput: { type: 'tool-result', output: { ok: 2 } },
    });
    t.onEnd({ callId: 'c2a' });

    expect(byName('execute_tool first')).toHaveLength(1);
    expect(byName('execute_tool second')).toHaveLength(1);
  });
});

describe('autotelTelemetry — concurrency', () => {
  it('keeps interleaved concurrent generations on separate trees', () => {
    const t = autotelTelemetry({ tracer });

    t.onStart({
      callId: 'A',
      operationId: 'ai.streamText',
      modelId: 'gpt-4o',
      functionId: 'a',
    });
    t.onStart({
      callId: 'B',
      operationId: 'ai.streamText',
      modelId: 'gpt-4o',
      functionId: 'b',
    });
    t.onLanguageModelCallStart({ callId: 'B', modelId: 'gpt-4o' });
    t.onLanguageModelCallStart({ callId: 'A', modelId: 'gpt-4o' });
    t.onLanguageModelCallEnd({
      callId: 'A',
      modelId: 'gpt-4o',
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    t.onLanguageModelCallEnd({
      callId: 'B',
      modelId: 'gpt-4o',
      usage: { inputTokens: 20, outputTokens: 7 },
    });
    t.onEnd({ callId: 'A' });
    t.onEnd({ callId: 'B' });

    const agentA = one('invoke_agent a');
    const agentB = one('invoke_agent b');
    const chats = byName('chat gpt-4o');
    expect(chats).toHaveLength(2);

    const parents = new Set(chats.map((s) => parentIdOf(s)));
    expect(parents).toEqual(
      new Set([agentA.spanContext().spanId, agentB.spanContext().spanId]),
    );
  });

  it('marks streamText language-model calls as streaming', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({ callId: 'S', operationId: 'ai.streamText', modelId: 'gpt-4o' });
    t.onLanguageModelCallStart({ callId: 'S', modelId: 'gpt-4o' });
    t.onLanguageModelCallEnd({ callId: 'S', modelId: 'gpt-4o' });
    t.onEnd({ callId: 'S' });

    const chat = one('chat gpt-4o');
    expect(chat.attributes[GEN_AI.REQUEST_STREAM]).toBe(true);
  });
});

describe('autotelTelemetry — abort & embeddings', () => {
  it('closes an aborted run as interrupted, not errored', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c4',
      operationId: 'ai.streamText',
      modelId: 'gpt-4o',
    });
    t.onLanguageModelCallStart({ callId: 'c4', modelId: 'gpt-4o' });
    // No matching end — the stream is aborted mid-flight.
    t.onAbort({ callId: 'c4', reason: 'user cancelled' });

    const agent = one('invoke_agent');
    expect(agent.status.code).not.toBe(SpanStatusCode.ERROR);
    const chat = one('chat gpt-4o');
    expect(chat.status.code).not.toBe(SpanStatusCode.ERROR);
    expect(chat.attributes[GEN_AI.RESPONSE_FINISH_REASONS]).toEqual([
      'interrupted',
    ]);
  });

  it('records embeddings duration from onEmbedStart through onEmbedEnd', async () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'e2',
      operationId: 'ai.embed',
      modelId: 'text-embedding-3-small',
    });
    t.onEmbedStart({
      callId: 'e2',
      embedCallId: 'ec1',
      provider: 'openai',
      modelId: 'text-embedding-3-small',
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    t.onEmbedEnd({
      callId: 'e2',
      embedCallId: 'ec1',
      provider: 'openai',
      modelId: 'text-embedding-3-small',
      usage: { tokens: 42 },
    });
    t.onEnd({ callId: 'e2' });

    const embed = one('embeddings text-embedding-3-small');
    expect(embed.attributes[GEN_AI.OPERATION_NAME]).toBe('embeddings');
    const [startS, startNs] = embed.startTime;
    const [endS, endNs] = embed.endTime;
    const durationMs = (endS - startS) * 1000 + (endNs - startNs) / 1e6;
    expect(durationMs).toBeGreaterThan(40);
  });

  it('emits a standalone embeddings span with token usage and cost', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'e1',
      operationId: 'ai.embed',
      modelId: 'text-embedding-3-small',
    });
    t.onEmbedEnd({
      callId: 'e1',
      embedCallId: 'ec1',
      provider: 'openai',
      modelId: 'text-embedding-3-small',
      usage: { tokens: 42 },
    });
    t.onEnd({ callId: 'e1' });

    // No invoke_agent root for embeddings.
    expect(byName('invoke_agent text-embedding-3-small')).toHaveLength(0);
    const embed = one('embeddings text-embedding-3-small');
    expect(embed.attributes[GEN_AI.OPERATION_NAME]).toBe('embeddings');
    expect(embed.attributes[GEN_AI.USAGE_INPUT_TOKENS]).toBe(42);
    expect(parentIdOf(embed)).toBeUndefined();
  });

  it('marks an in-flight embeddings span errored when the call throws', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'e3',
      operationId: 'ai.embed',
      modelId: 'text-embedding-3-small',
    });
    t.onEmbedStart({
      callId: 'e3',
      embedCallId: 'ec1',
      provider: 'openai',
      modelId: 'text-embedding-3-small',
    });
    t.onError({ callId: 'e3', error: new Error('boom') });

    const embed = one('embeddings text-embedding-3-small');
    expect(embed.status.code).toBe(SpanStatusCode.ERROR);
    expect(embed.status.message).toBe('boom');
  });
});

describe('autotelTelemetry — structured output', () => {
  it('nests a json chat span under invoke_agent for generateObject', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'o1',
      operationId: 'ai.generateObject',
      provider: 'openai',
      modelId: 'gpt-4o',
      functionId: 'extract-incident',
    });
    t.onObjectStepStart({
      callId: 'o1',
      provider: 'openai',
      modelId: 'gpt-4o',
    });
    t.onObjectStepEnd({
      callId: 'o1',
      finishReason: 'stop',
      response: { id: 'resp_obj', modelId: 'gpt-4o' },
      usage: { inputTokens: 1000, outputTokens: 500 },
      objectText: '{"ok":true}',
      msToFirstChunk: 400,
    });
    t.onEnd({ callId: 'o1' });

    const agent = one('invoke_agent extract-incident');
    expect(agent.attributes[GEN_AI.OPERATION_NAME]).toBe('invoke_agent');

    const chat = one('chat gpt-4o');
    expect(parentIdOf(chat)).toBe(agent.spanContext().spanId);
    expect(chat.attributes[GEN_AI.OUTPUT_TYPE]).toBe('json');
    expect(chat.attributes[GEN_AI.USAGE_INPUT_TOKENS]).toBe(1000);
    expect(chat.attributes[GEN_AI.USAGE_OUTPUT_TOKENS]).toBe(500);
    expect(chat.attributes[GEN_AI.USAGE_COST_USD]).toBeGreaterThan(0);
    expect(chat.attributes[GEN_AI.RESPONSE_TIME_TO_FIRST_CHUNK]).toBeCloseTo(
      0.4,
    );
    expect(chat.attributes[GEN_AI.RESPONSE_ID]).toBe('resp_obj');
    expect(Object.keys(chat.attributes)).not.toContain(
      'gen_ai.usage.total_tokens',
    );
  });

  it('reaps an in-flight json chat span when generateObject throws', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'o2',
      operationId: 'ai.generateObject',
      modelId: 'gpt-4o',
      functionId: 'extract-incident',
    });
    t.onObjectStepStart({
      callId: 'o2',
      provider: 'openai',
      modelId: 'gpt-4o',
    });
    t.onError({ callId: 'o2', error: new Error('schema mismatch') });

    const agent = one('invoke_agent extract-incident');
    expect(agent.status.code).toBe(SpanStatusCode.ERROR);
    const chat = one('chat gpt-4o');
    expect(parentIdOf(chat)).toBe(agent.spanContext().spanId);
    expect(chat.status.code).toBe(SpanStatusCode.ERROR);
  });
});

describe('autotelTelemetry — runtimeContext', () => {
  it('stamps user.id and conversation id from runtimeContext and drops leftover keys', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c8',
      operationId: 'ai.generateText',
      provider: 'openai',
      modelId: 'gpt-4o',
      functionId: 'support-agent',
      runtimeContext: {
        userId: 'u_123',
        sessionId: 's_456',
        tenant: 'acme',
      },
    });
    t.onLanguageModelCallStart({ callId: 'c8', modelId: 'gpt-4o' });
    t.onLanguageModelCallEnd({
      callId: 'c8',
      modelId: 'gpt-4o',
      usage: { inputTokens: 10, outputTokens: 4 },
    });
    t.onEnd({ callId: 'c8' });

    const agent = one('invoke_agent support-agent');
    expect(agent.attributes['user.id']).toBe('u_123');
    expect(agent.attributes[GEN_AI.CONVERSATION_ID]).toBe('s_456');
    expect(agent.attributes.tenant).toBeUndefined();

    const chat = one('chat gpt-4o');
    expect(chat.attributes['user.id']).toBe('u_123');
    expect(chat.attributes[GEN_AI.CONVERSATION_ID]).toBe('s_456');
    expect(chat.attributes.tenant).toBeUndefined();
  });

  // The SDK withholds runtimeContext from telemetry unless the call names each
  // key in `telemetry.includeRuntimeContext`. When it does, `onStart` simply
  // arrives without the field — and no conversation id can be stamped. Pinned
  // so the mapping is never mistaken for something that works unconditionally.
  it('records no conversation id when the SDK withheld runtimeContext', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c8b',
      operationId: 'ai.generateText',
      provider: 'openai',
      modelId: 'gpt-4o',
      functionId: 'support-agent',
    });
    t.onLanguageModelCallStart({ callId: 'c8b', modelId: 'gpt-4o' });
    t.onLanguageModelCallEnd({ callId: 'c8b', modelId: 'gpt-4o' });
    t.onEnd({ callId: 'c8b' });

    const agent = one('invoke_agent support-agent');
    expect(agent.attributes[GEN_AI.CONVERSATION_ID]).toBeUndefined();
    expect(agent.attributes['user.id']).toBeUndefined();
  });

  // Every optional field explicitly `undefined` — the shape an SDK event has
  // under `exactOptionalPropertyTypes`. Must type-check and must not stamp
  // empty attributes.
  it('tolerates optional fields explicitly set to undefined', () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c8c',
      operationId: 'ai.generateText',
      provider: 'openai',
      modelId: 'gpt-4o',
      functionId: 'undef-agent',
      runtimeContext: undefined,
    });
    t.onLanguageModelCallStart({
      callId: 'c8c',
      modelId: 'gpt-4o',
      temperature: undefined,
      messages: undefined,
      recordInputs: undefined,
    });
    t.onLanguageModelCallEnd({
      callId: 'c8c',
      modelId: 'gpt-4o',
      responseId: undefined,
      finishReason: undefined,
      usage: { inputTokens: 3, outputTokens: undefined },
      performance: undefined,
    });
    t.onEnd({ callId: 'c8c' });

    const chat = one('chat gpt-4o');
    expect(chat.attributes[GEN_AI.USAGE_INPUT_TOKENS]).toBe(3);
    expect(chat.attributes[GEN_AI.USAGE_OUTPUT_TOKENS]).toBeUndefined();
    expect(chat.attributes[GEN_AI.RESPONSE_FINISH_REASONS]).toBeUndefined();
  });
});

describe('autotelTelemetry — context runners', () => {
  it('nests a span created inside executeTool under the tool span', async () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c5',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
    });
    t.onToolExecutionStart({
      callId: 'c5',
      toolCall: { toolCallId: 'tc1', toolName: 'search' },
    });

    // A nested generateText (here: a raw child span) created inside the tool's
    // execute must become a child of the execute_tool span.
    let childParent: string | undefined;
    await t.executeTool({
      callId: 'c5',
      toolCallId: 'tc1',
      execute: async () => {
        const child = tracer.startSpan('nested.generateText');
        childParent = child.spanContext().spanId;
        child.end();
        return 'ok';
      },
    });

    t.onToolExecutionEnd({
      callId: 'c5',
      toolCall: { toolCallId: 'tc1', toolName: 'search' },
      toolOutput: { type: 'tool-result', output: {} },
    });
    t.onEnd({ callId: 'c5' });

    const tool = one('execute_tool search');
    const nested = one('nested.generateText');
    expect(parentIdOf(nested)).toBe(tool.spanContext().spanId);
    expect(nested.spanContext().traceId).toBe(tool.spanContext().traceId);
    void childParent;
  });

  it('keeps one invocation root when a tool starts another AI SDK call', async () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'outer',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
      functionId: 'planner',
    });
    t.onToolExecutionStart({
      callId: 'outer',
      toolCall: { toolCallId: 'tc1', toolName: 'research' },
    });
    await t.executeTool({
      callId: 'outer',
      toolCallId: 'tc1',
      execute: async () => {
        t.onStart({
          callId: 'inner',
          operationId: 'ai.generateText',
          modelId: 'gpt-4o',
          functionId: 'researcher',
        });
        t.onEnd({ callId: 'inner' });
        return 'ok';
      },
    });
    t.onToolExecutionEnd({
      callId: 'outer',
      toolCall: { toolCallId: 'tc1', toolName: 'research' },
      toolOutput: { type: 'tool-result', output: {} },
    });
    t.onEnd({ callId: 'outer' });

    const roots = exporter
      .getFinishedSpans()
      .filter((s) => s.attributes[GEN_AI.AGENT_INVOCATION_ROOT] === true);
    expect(roots.map((s) => s.name)).toEqual(['invoke_agent planner']);
  });

  it('nests a span created inside executeLanguageModelCall under the chat span', async () => {
    const t = autotelTelemetry({ tracer });
    t.onStart({
      callId: 'c6',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
    });
    t.onLanguageModelCallStart({ callId: 'c6', modelId: 'gpt-4o' });

    await t.executeLanguageModelCall({
      callId: 'c6',
      execute: async () => {
        tracer.startSpan('provider.http').end();
        return 'ok';
      },
    });

    t.onLanguageModelCallEnd({ callId: 'c6', modelId: 'gpt-4o' });
    t.onEnd({ callId: 'c6' });

    const chat = one('chat gpt-4o');
    const http = one('provider.http');
    expect(parentIdOf(http)).toBe(chat.spanContext().spanId);
  });
});

describe('autotelTelemetry — providerAttributes', () => {
  it('hands the raw finish reason and providerMetadata of a generate call to the hook', async () => {
    const seen: ProviderResponseView[] = [];
    const t = autotelTelemetry({
      tracer,
      providerAttributes: (response) => {
        seen.push(response);
        return { 'aws.bedrock.stop_reason': response.rawFinishReason };
      },
    });
    t.onStart({ callId: 'p1', operationId: 'ai.generateText', modelId: 'm' });
    t.onLanguageModelCallStart({ callId: 'p1', modelId: 'm' });
    await t.executeLanguageModelCall({
      callId: 'p1',
      execute: async () => ({
        finishReason: {
          unified: 'content-filter',
          raw: 'guardrail_intervened',
        },
        providerMetadata: { bedrock: { trace: { guardrail: {} } } },
      }),
    });
    t.onLanguageModelCallEnd({
      callId: 'p1',
      provider: 'amazon-bedrock',
      modelId: 'm',
      finishReason: 'content-filter',
    });
    t.onEnd({ callId: 'p1' });

    expect(seen).toEqual([
      {
        provider: 'aws.bedrock',
        modelId: 'm',
        rawFinishReason: 'guardrail_intervened',
        providerMetadata: { bedrock: { trace: { guardrail: {} } } },
      },
    ]);
    const chat = one('chat m');
    expect(chat.attributes['aws.bedrock.stop_reason']).toBe(
      'guardrail_intervened',
    );
    expect(chat.attributes[GEN_AI.RESPONSE_FINISH_REASONS]).toEqual([
      'content-filter',
    ]);
    expect(chat.status.code).toBe(SpanStatusCode.UNSET);
  });

  it('keeps the completion telemetry when the hook throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = autotelTelemetry({
      tracer,
      providerAttributes: () => {
        throw new Error('hook broke');
      },
    });
    t.onStart({ callId: 'p3', operationId: 'ai.generateText', modelId: 'm' });
    t.onLanguageModelCallStart({ callId: 'p3', modelId: 'm' });
    t.onLanguageModelCallEnd({
      callId: 'p3',
      modelId: 'm',
      finishReason: 'stop',
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    t.onEnd({ callId: 'p3' });

    const chat = one('chat m');
    expect(chat.attributes[GEN_AI.USAGE_INPUT_TOKENS]).toBe(10);
    expect(chat.attributes[GEN_AI.RESPONSE_FINISH_REASONS]).toEqual(['stop']);
    expect(error).toHaveBeenCalledOnce();
  });

  it('ignores what a call returned after the operation already failed', async () => {
    const seen: ProviderResponseView[] = [];
    const t = autotelTelemetry({
      tracer,
      providerAttributes: (response) => {
        seen.push(response);
        return {};
      },
    });
    t.onStart({ callId: 'p4', operationId: 'ai.generateText', modelId: 'm' });
    t.onLanguageModelCallStart({ callId: 'p4', modelId: 'm' });
    const pending = t.executeLanguageModelCall({
      callId: 'p4',
      execute: () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ finishReason: { raw: 'late' } }), 1),
        ),
    });
    t.onError({ callId: 'p4', error: new Error('response parse failed') });
    await pending;
    // A later model call under the same id must start clean.
    t.onLanguageModelCallStart({ callId: 'p4', modelId: 'm' });
    t.onLanguageModelCallEnd({ callId: 'p4', modelId: 'm' });

    expect(seen.map((r) => r.rawFinishReason)).toEqual([undefined]);
  });

  it('reads a stream call from its finish part, passing the stream through intact', async () => {
    const seen: ProviderResponseView[] = [];
    const t = autotelTelemetry({
      tracer,
      providerAttributes: (response) => {
        seen.push(response);
        return {};
      },
    });
    t.onStart({ callId: 'p2', operationId: 'ai.streamText', modelId: 'm' });
    t.onLanguageModelCallStart({ callId: 'p2', modelId: 'm' });
    const parts = [
      { type: 'text-delta', delta: 'hi' },
      {
        type: 'finish',
        finishReason: { unified: 'length', raw: 'max_tokens' },
        providerMetadata: { bedrock: { serviceTier: 'default' } },
      },
    ];
    const { stream } = await t.executeLanguageModelCall({
      callId: 'p2',
      execute: async () => ({
        stream: new ReadableStream({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      }),
    });
    const received = [];
    for await (const part of stream) received.push(part);
    t.onLanguageModelCallEnd({
      callId: 'p2',
      provider: 'amazon-bedrock',
      modelId: 'm',
    });
    t.onEnd({ callId: 'p2' });

    expect(received).toEqual(parts);
    expect(seen).toEqual([
      {
        provider: 'aws.bedrock',
        modelId: 'm',
        rawFinishReason: 'max_tokens',
        providerMetadata: { bedrock: { serviceTier: 'default' } },
      },
    ]);
  });
});

describe('autotelTelemetry — content capture', () => {
  const run = (t: ReturnType<typeof autotelTelemetry>) => {
    t.onStart({
      callId: 'c7',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
    });
    t.onLanguageModelCallStart({
      callId: 'c7',
      modelId: 'gpt-4o',
      messages: [
        { role: 'system', content: 'Be terse.' },
        { role: 'user', content: 'Capital of France?' },
      ],
    });
    t.onLanguageModelCallEnd({
      callId: 'c7',
      modelId: 'gpt-4o',
      finishReason: 'stop',
      content: [{ type: 'text', text: 'Paris.' }],
    });
    t.onEnd({ callId: 'c7' });
  };

  it('omits content by default (privacy)', () => {
    run(autotelTelemetry({ tracer }));
    const chat = one('chat gpt-4o');
    expect(chat.attributes[GEN_AI.INPUT_MESSAGES]).toBeUndefined();
    expect(chat.attributes[GEN_AI.OUTPUT_MESSAGES]).toBeUndefined();
    expect(chat.attributes[GEN_AI.SYSTEM_INSTRUCTIONS]).toBeUndefined();
  });

  it('captures input/output/system content in GenAI message format when enabled', () => {
    run(autotelTelemetry({ tracer, captureContent: true }));
    const chat = one('chat gpt-4o');

    const input = JSON.parse(String(chat.attributes[GEN_AI.INPUT_MESSAGES]));
    expect(input).toEqual([
      {
        role: 'user',
        parts: [{ type: 'text', content: 'Capital of France?' }],
      },
    ]);

    const system = JSON.parse(
      String(chat.attributes[GEN_AI.SYSTEM_INSTRUCTIONS]),
    );
    expect(system).toEqual([{ type: 'text', content: 'Be terse.' }]);

    const output = JSON.parse(String(chat.attributes[GEN_AI.OUTPUT_MESSAGES]));
    expect(output).toEqual([
      {
        role: 'assistant',
        parts: [{ type: 'text', content: 'Paris.' }],
        finish_reason: 'stop',
      },
    ]);
  });

  it('redacts via exportContent when provided', () => {
    const t = autotelTelemetry({
      tracer,
      captureContent: true,
      exportContent: (event) => {
        if (event.type === 'chat.start')
          return { ...event, inputMessages: '[redacted]' };
        return; // drop output content entirely
      },
    });
    run(t);
    const chat = one('chat gpt-4o');
    expect(chat.attributes[GEN_AI.INPUT_MESSAGES]).toBe('[redacted]');
    expect(chat.attributes[GEN_AI.OUTPUT_MESSAGES]).toBeUndefined();
  });
});

describe('autotelTelemetry — per-call output recording', () => {
  it('withholds structured output when recordOutputs is false', () => {
    // `captureContent` is the global permission; `recordOutputs` is the
    // caller's decision for this one call, and the caller wins. Structured
    // output is exactly where the sensitive fields are — an extracted address,
    // a parsed invoice — so honouring it everywhere except here leaks the
    // shape most worth withholding.
    const t = autotelTelemetry({ tracer, captureContent: true });

    t.onStart({
      callId: 'obj1',
      operationId: 'ai.generateObject',
      provider: 'openai',
      modelId: 'gpt-4o',
    });
    t.onObjectStepStart({
      callId: 'obj1',
      provider: 'openai',
      modelId: 'gpt-4o',
    });
    t.onObjectStepEnd({
      callId: 'obj1',
      finishReason: 'stop',
      objectText: '{"cardNumber":"4111111111111111"}',
      recordOutputs: false,
    });
    t.onEnd({ callId: 'obj1' });

    const chat = one('chat gpt-4o');
    expect(chat.attributes[GEN_AI.OUTPUT_MESSAGES]).toBeUndefined();
  });

  it('still records structured output when the caller allows it', () => {
    const t = autotelTelemetry({ tracer, captureContent: true });

    t.onStart({
      callId: 'obj2',
      operationId: 'ai.generateObject',
      provider: 'openai',
      modelId: 'gpt-4o',
    });
    t.onObjectStepStart({
      callId: 'obj2',
      provider: 'openai',
      modelId: 'gpt-4o',
    });
    t.onObjectStepEnd({
      callId: 'obj2',
      finishReason: 'stop',
      objectText: '{"city":"SF"}',
      recordOutputs: true,
    });
    t.onEnd({ callId: 'obj2' });

    const chat = one('chat gpt-4o');
    expect(String(chat.attributes[GEN_AI.OUTPUT_MESSAGES])).toContain('SF');
  });
});

describe('autotelTelemetry — cost pricing', () => {
  it('prices an unregistered model from a supplied table', () => {
    const t = autotelTelemetry({
      tracer,
      pricing: {
        'glm-4.7-flash': { inputPer1M: 1, outputPer1M: 2, asOf: '2026-11-14' },
      },
    });

    t.onStart({
      callId: 'p1',
      operationId: 'ai.generateText',
      provider: 'amazon-bedrock',
      modelId: 'zai.glm-4.7-flash',
    });
    t.onLanguageModelCallStart({
      callId: 'p1',
      provider: 'amazon-bedrock',
      modelId: 'zai.glm-4.7-flash',
    });
    t.onLanguageModelCallEnd({
      callId: 'p1',
      modelId: 'zai.glm-4.7-flash',
      finishReason: 'stop',
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    t.onEnd({ callId: 'p1' });

    // Vendor-prefixed id resolves through the supplied entry.
    const chat = one('chat zai.glm-4.7-flash');
    expect(chat.attributes[GEN_AI.USAGE_COST_USD]).toBe(3);
    expect(chat.attributes[GEN_AI.USAGE_COST_PRICE_AS_OF]).toBe('2026-11-14');
    expect(chat.attributes[GEN_AI.USAGE_COST_UNPRICED_MODEL]).toBeUndefined();
  });

  it('names the unpriced model instead of leaving cost silently absent', () => {
    // An absent cost attribute is indistinguishable from a free call, so a
    // model with no price has to say so.
    const t = autotelTelemetry({ tracer });

    t.onStart({
      callId: 'p2',
      operationId: 'ai.generateText',
      provider: 'amazon-bedrock',
      modelId: 'zai.glm-4.7-flash',
    });
    t.onLanguageModelCallStart({
      callId: 'p2',
      provider: 'amazon-bedrock',
      modelId: 'zai.glm-4.7-flash',
    });
    t.onLanguageModelCallEnd({
      callId: 'p2',
      modelId: 'zai.glm-4.7-flash',
      finishReason: 'stop',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
    t.onEnd({ callId: 'p2' });

    const chat = one('chat zai.glm-4.7-flash');
    expect(chat.attributes[GEN_AI.USAGE_COST_USD]).toBeUndefined();
    expect(chat.attributes[GEN_AI.USAGE_COST_UNPRICED_MODEL]).toBe(
      'zai.glm-4.7-flash',
    );
    // Tokens are still there — only the price is unknown.
    expect(chat.attributes[GEN_AI.USAGE_INPUT_TOKENS]).toBe(100);
  });
});

describe('autotelTelemetry — root span content', () => {
  it('puts the operation prompt and final output on invoke_agent', () => {
    // A trace list shows roots. A root with no content reads as an empty
    // trace even when every child carries the conversation.
    const t = autotelTelemetry({ tracer, captureContent: true });

    t.onStart({
      callId: 'r1',
      operationId: 'ai.generateText',
      provider: 'amazon-bedrock',
      modelId: 'zai.glm-4.7-flash',
      functionId: 'demo-agent',
      messages: [
        { role: 'system', content: 'Be terse.' },
        { role: 'user', content: 'weather in London?' },
      ],
    });
    t.onLanguageModelCallStart({ callId: 'r1', modelId: 'zai.glm-4.7-flash' });
    t.onLanguageModelCallEnd({
      callId: 'r1',
      modelId: 'zai.glm-4.7-flash',
      finishReason: 'stop',
      content: [{ type: 'text', text: 'Cloudy, 18C.' }],
    });
    t.onEnd({
      callId: 'r1',
      finishReason: 'stop',
      content: [{ type: 'text', text: 'Cloudy, 18C.' }],
    });

    const agent = one('invoke_agent demo-agent');
    expect(String(agent.attributes[GEN_AI.INPUT_MESSAGES])).toContain(
      'weather in London?',
    );
    expect(String(agent.attributes[GEN_AI.OUTPUT_MESSAGES])).toContain(
      'Cloudy, 18C.',
    );
    // System messages are recorded separately, per the conventions.
    expect(String(agent.attributes[GEN_AI.SYSTEM_INSTRUCTIONS])).toContain(
      'Be terse.',
    );
  });

  it('leaves the root bare when content capture is off', () => {
    const t = autotelTelemetry({ tracer });

    t.onStart({
      callId: 'r2',
      operationId: 'ai.generateText',
      functionId: 'demo-agent',
      messages: [{ role: 'user', content: 'secret prompt' }],
    });
    t.onEnd({
      callId: 'r2',
      finishReason: 'stop',
      content: [{ type: 'text', text: 'secret answer' }],
    });

    const agent = one('invoke_agent demo-agent');
    expect(agent.attributes[GEN_AI.INPUT_MESSAGES]).toBeUndefined();
    expect(agent.attributes[GEN_AI.OUTPUT_MESSAGES]).toBeUndefined();
  });

  it('carries the final step on the root, not the tool-call preamble', () => {
    // On a tool loop `onEnd.content` is step one — "let me look that up".
    // The root is what a trace list shows, so it has to hold the answer.
    const t = autotelTelemetry({ tracer, captureContent: true });

    t.onStart({
      callId: 'r4',
      operationId: 'ai.generateText',
      functionId: 'demo-agent',
      messages: [{ role: 'user', content: 'weather in London?' }],
    });
    t.onEnd({
      callId: 'r4',
      finishReason: 'tool-calls',
      content: [{ type: 'text', text: 'Let me check the weather.' }],
      finalStep: {
        content: [{ type: 'text', text: 'Cloudy, 18C.' }],
        finishReason: 'stop',
      },
    });

    const output = String(
      one('invoke_agent demo-agent').attributes[GEN_AI.OUTPUT_MESSAGES],
    );
    expect(output).toContain('Cloudy, 18C.');
    expect(output).not.toContain('Let me check the weather.');
  });

  it('honours a per-call recordOutputs opt-out on the root', () => {
    const t = autotelTelemetry({ tracer, captureContent: true });

    t.onStart({
      callId: 'r3',
      operationId: 'ai.generateText',
      functionId: 'demo-agent',
      messages: [{ role: 'user', content: 'keep the question' }],
    });
    t.onEnd({
      callId: 'r3',
      finishReason: 'stop',
      content: [{ type: 'text', text: 'drop the answer' }],
      recordOutputs: false,
    });

    const agent = one('invoke_agent demo-agent');
    expect(String(agent.attributes[GEN_AI.INPUT_MESSAGES])).toContain(
      'keep the question',
    );
    expect(agent.attributes[GEN_AI.OUTPUT_MESSAGES]).toBeUndefined();
  });
});

describe('autotelTelemetry — instructions as the AI SDK emits them', () => {
  // `allowSystemInMessages` is off by default, so system content never reaches
  // `messages`: the SDK hands it over as `instructions` on the event, in any of
  // the three shapes `Instructions` allows.
  /** The AI SDK's own `Instructions` union, restated (no `ai` dependency). */
  type SystemMessage = { role: 'system'; content: string };
  type Instructions = string | SystemMessage | SystemMessage[];

  const generate = (
    t: ReturnType<typeof autotelTelemetry>,
    instructions: Instructions,
  ) => {
    const prompt = {
      messages: [{ role: 'user', content: 'Capital of France?' }],
      instructions,
    };
    t.onStart({
      callId: 'i1',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
      functionId: 'demo-agent',
      ...prompt,
    });
    t.onLanguageModelCallStart({ callId: 'i1', modelId: 'gpt-4o', ...prompt });
    t.onLanguageModelCallEnd({
      callId: 'i1',
      modelId: 'gpt-4o',
      finishReason: 'stop',
      content: [{ type: 'text', text: 'Paris.' }],
    });
    t.onEnd({ callId: 'i1' });
  };

  const systemOf = (span: ReadableSpan): JsonValue =>
    JSON.parse(String(span.attributes[GEN_AI.SYSTEM_INSTRUCTIONS]));

  it('records a plain string instruction on the root and the model span', () => {
    generate(autotelTelemetry({ tracer, captureContent: true }), 'Be terse.');

    const expected = [{ type: 'text', content: 'Be terse.' }];
    expect(systemOf(one('invoke_agent demo-agent'))).toEqual(expected);
    expect(systemOf(one('chat gpt-4o'))).toEqual(expected);
  });

  it('records a single system message instruction', () => {
    generate(autotelTelemetry({ tracer, captureContent: true }), {
      role: 'system',
      content: 'Be terse.',
    });

    expect(systemOf(one('invoke_agent demo-agent'))).toEqual([
      { type: 'text', content: 'Be terse.' },
    ]);
  });

  it('records every message of an array instruction, in order', () => {
    generate(autotelTelemetry({ tracer, captureContent: true }), [
      { role: 'system', content: 'Be terse.' },
      { role: 'system', content: 'Answer in English.' },
    ]);

    expect(systemOf(one('invoke_agent demo-agent'))).toEqual([
      { type: 'text', content: 'Be terse.' },
      { type: 'text', content: 'Answer in English.' },
    ]);
  });

  it('keeps the input messages free of the instructions', () => {
    generate(autotelTelemetry({ tracer, captureContent: true }), 'Be terse.');

    const input = JSON.parse(
      String(one('chat gpt-4o').attributes[GEN_AI.INPUT_MESSAGES]),
    );
    expect(input).toEqual([
      {
        role: 'user',
        parts: [{ type: 'text', content: 'Capital of France?' }],
      },
    ]);
  });

  it('records nothing for an instructions value of some other shape', () => {
    // Untyped JS or a JSON config can hand over `null`. This runs inside a
    // diagnostics_channel subscriber, where a throw takes the process with it.
    const t = autotelTelemetry({ tracer, captureContent: true });
    // SAFETY: deliberately off-type input; `null` shares no shape with
    // Instructions, so it takes the unknown hop to reach the runtime guard.
    expect(() => generate(t, null as unknown as Instructions)).not.toThrow();

    expect(
      one('invoke_agent demo-agent').attributes[GEN_AI.SYSTEM_INSTRUCTIONS],
    ).toBeUndefined();
  });

  it('skips a hole in an array of instructions', () => {
    generate(autotelTelemetry({ tracer, captureContent: true }), [
      // SAFETY: deliberately off-type input; `null` shares no shape with
      // SystemMessage, so it takes the unknown hop to reach the runtime guard.
      null as unknown as SystemMessage,
      { role: 'system', content: 'Be terse.' },
    ]);

    expect(systemOf(one('invoke_agent demo-agent'))).toEqual([
      { type: 'text', content: 'Be terse.' },
    ]);
  });

  it('obeys the privacy gate', () => {
    generate(autotelTelemetry({ tracer }), 'Be terse.');

    expect(
      one('invoke_agent demo-agent').attributes[GEN_AI.SYSTEM_INSTRUCTIONS],
    ).toBeUndefined();
    expect(
      one('chat gpt-4o').attributes[GEN_AI.SYSTEM_INSTRUCTIONS],
    ).toBeUndefined();
  });

  it('obeys a per-call recordInputs: false', () => {
    const t = autotelTelemetry({ tracer, captureContent: true });
    t.onStart({
      callId: 'i2',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
      functionId: 'quiet-agent',
      instructions: 'Be terse.',
      recordInputs: false,
    });
    t.onEnd({ callId: 'i2' });

    expect(
      one('invoke_agent quiet-agent').attributes[GEN_AI.SYSTEM_INSTRUCTIONS],
    ).toBeUndefined();
  });

  it('merges with system messages when allowSystemInMessages is on', () => {
    const t = autotelTelemetry({ tracer, captureContent: true });
    t.onStart({
      callId: 'i3',
      operationId: 'ai.generateText',
      modelId: 'gpt-4o',
      functionId: 'both-agent',
      instructions: 'Be terse.',
      messages: [
        { role: 'system', content: 'Answer in English.' },
        { role: 'user', content: 'Capital of France?' },
      ],
    });
    t.onEnd({ callId: 'i3' });

    // Instructions lead, exactly as the SDK assembles the prompt.
    expect(systemOf(one('invoke_agent both-agent'))).toEqual([
      { type: 'text', content: 'Be terse.' },
      { type: 'text', content: 'Answer in English.' },
    ]);
  });
});
