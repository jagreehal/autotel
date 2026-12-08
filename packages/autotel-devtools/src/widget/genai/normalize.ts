import type { SpanData } from '../types';
import type {
  GenAiGuard,
  GenAiMessage,
  GenAiMessagePart,
  GenAiReportedContext,
  GenAiSession,
  GenAiSpan,
  GenAiStreaming,
  GenAiToolCall,
  GenAiToolDef,
  GenAiUsage,
  GenAiWarning,
} from './types';
import { priceCall } from './prices';
import {
  asBoolean as bool,
  asNumber as num,
  asString as str,
  asStringArray as strArray,
} from '../attrs.js';
import type { SpanAttributes } from '../types.js';
import { asObject } from '../utils/json-fields.js';
// A span's attributes, before this file has decided what any of them mean.
import type { JsonObject as Attrs } from '../utils/json-fields.js';

// Safe JSON parse — many instrumentations stringify their structured attrs.
function parseJson<T = unknown>(v: unknown): T | undefined {
  const text = str(v);
  if (text === undefined) {
    // SAFETY: T names the shape the caller expects of this attribute. An
    // attribute that already arrived structured is handed back as it is, and
    // a stringified one is parsed - neither can be checked here, which is why
    // every caller reads the result field by field rather than trusting it.
    return asObject(v) || Array.isArray(v) ? (v as T) : undefined;
  }
  try {
    // SAFETY: see above.
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

// Tool payloads are usually JSON strings, but a plain-text result is still worth showing.
function jsonOrRaw(v: unknown): unknown {
  return v == null ? undefined : (parseJson(v) ?? v);
}

interface RawMessage {
  role: string;
  content?: unknown;
  parts?: Array<{ type?: string; content?: unknown }>;
  tool_calls?: Array<{
    id?: string;
    function?: { name?: string; arguments?: unknown };
    type?: string;
  }>;
  tool_call_id?: string;
  finish_reason?: string;
}

interface VercelContentPart {
  type?: string;
  text?: string;
  // image/file parts may carry a URL or data ref
  image?: string;
  data?: string;
  mimeType?: string;
}

function normalizeMessageParts(raw: RawMessage): GenAiMessagePart[] {
  // Newer semconv: parts[].type/content.
  if (Array.isArray(raw.parts)) {
    return raw.parts.map((p): GenAiMessagePart => {
      const type = p.type ?? 'text';
      if (type === 'text')
        return { kind: 'text', text: String(p.content ?? '') };
      if (type === 'image')
        return {
          kind: 'image',
          mediaType: 'image/*',
          dataRef: String(p.content ?? ''),
        };
      if (type === 'audio')
        return {
          kind: 'audio',
          mediaType: 'audio/*',
          dataRef: String(p.content ?? ''),
        };
      return { kind: 'json', value: p.content };
    });
  }
  // Vercel AI SDK shape: content is an array of `{type, text|image|...}`.
  if (Array.isArray(raw.content)) {
    // SAFETY: the branch above already took the canonical shape, so an array
    // here is the Vercel one. Each part is still read field by field below,
    // and a part that matches nothing falls through to the raw-JSON bubble.
    return (raw.content as VercelContentPart[]).map((p): GenAiMessagePart => {
      if (p.type === 'text' || p.text !== undefined) {
        return { kind: 'text', text: String(p.text ?? '') };
      }
      if (p.type === 'image') {
        return {
          kind: 'image',
          mediaType: p.mimeType ?? 'image/*',
          dataRef: String(p.image ?? p.data ?? ''),
        };
      }
      if (p.type === 'audio') {
        return {
          kind: 'audio',
          mediaType: p.mimeType ?? 'audio/*',
          dataRef: String(p.data ?? ''),
        };
      }
      return { kind: 'json', value: p };
    });
  }
  // Legacy: content as plain string.
  const legacyText = str(raw.content);
  if (legacyText !== undefined) return [{ kind: 'text', text: legacyText }];
  if (raw.content != null) return [{ kind: 'json', value: raw.content }];
  return [];
}

interface AiSdkContentPart {
  type?: string;
  text?: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  output?: { type?: string; value?: unknown } | unknown;
}

// Canonical gen_ai semconv part (autotel-genai): tool calls/results live in
// `name`/`arguments`/`response`, not `content`.
interface CanonicalPart {
  type?: string;
  content?: unknown;
  id?: string;
  name?: string;
  arguments?: unknown;
  response?: { type?: string; value?: unknown } | unknown;
}

// A tool-loop part, classified into the shape `buildToolMessage` consumes. The
// two raw encodings (Vercel `tool-call`/`tool-result` and canonical
// `tool_call`/`tool_call_response`) differ only in field names; each has a
// classifier that maps its parts onto this union, then shares the builder.
type ToolPart =
  | { kind: 'call'; call: GenAiToolCall }
  | { kind: 'result'; result: { id?: string; value: unknown } }
  | { kind: 'text'; text: string };

/** The readable value inside an MCP `CallToolResult`: `structuredContent` when
 *  present, else its text parts (JSON-parsed when they hold JSON). Anything
 *  else is returned as-is. An error result keeps the flag as `{ error }`. */
export function unwrapMcpToolResult(result: unknown): unknown {
  const r = asObject(result);
  if (!r || !Array.isArray(r.content)) return result;
  if (r.content.length === 0 && r.structuredContent === undefined)
    return result;
  const texts: unknown[] = [];
  for (const part of r.content) {
    const p = asObject(part);
    const text = str(p?.text);
    if (p?.type !== 'text' || text === undefined) return result;
    texts.push(jsonOrRaw(text));
  }
  const value = r.structuredContent ?? (texts.length === 1 ? texts[0] : texts);
  return r.isError === true ? { error: value } : value;
}

// Unwrap a tool-result payload: both encodings may wrap the value as
// `{ type, value }`, so pull `.value` out when present, else use it as-is.
function unwrapToolResult(payload: unknown): unknown {
  const wrapper = asObject(payload);
  return wrapper && 'value' in wrapper ? wrapper.value : payload;
}

function classifyAiSdkPart(part: AiSdkContentPart): ToolPart | null {
  if (part.type === 'tool-call')
    return {
      kind: 'call',
      call: {
        id: part.toolCallId,
        name: part.toolName ?? '',
        arguments: parseJson(part.input) ?? part.input ?? {},
      },
    };
  if (part.type === 'tool-result')
    return {
      kind: 'result',
      result: { id: part.toolCallId, value: unwrapToolResult(part.output) },
    };
  if (part.type === 'text' || part.text !== undefined)
    return { kind: 'text', text: String(part.text ?? '') };
  return null;
}

function classifyCanonicalPart(part: CanonicalPart): ToolPart | null {
  if (part.type === 'tool_call')
    return {
      kind: 'call',
      call: {
        id: part.id,
        name: part.name ?? '',
        arguments: parseJson(part.arguments) ?? part.arguments ?? {},
      },
    };
  if (part.type === 'tool_call_response')
    return {
      kind: 'result',
      result: { id: part.id, value: unwrapToolResult(part.response) },
    };
  if (part.type === 'text' || part.type == null)
    return { kind: 'text', text: String(part.content ?? '') };
  return null;
}

// Build a GenAiMessage from classified tool-loop parts. Tool calls and results
// move into the structured fields so they render as tool chips/results instead
// of empty or raw-JSON bubbles. When a tool message bundles MULTIPLE results,
// return the `_toolResults` expansion sentinel — `expandMessage` (below) splits
// it into one synthetic tool message per result so each lines up with its call.
function buildToolMessage(
  role: GenAiMessage['role'],
  classified: ToolPart[],
  finishReason: string | undefined,
): GenAiMessage {
  const toolCalls: GenAiToolCall[] = [];
  const textParts: GenAiMessagePart[] = [];
  const toolResults: Array<{ id?: string; value: unknown }> = [];
  for (const part of classified) {
    if (part.kind === 'call') toolCalls.push(part.call);
    else if (part.kind === 'result') toolResults.push(part.result);
    else textParts.push({ kind: 'text', text: part.text });
  }
  if (toolResults.length > 1) {
    const msg: GenAiMessage = { role, parts: [] };
    // SAFETY: `_toolResults` is this file's own carrier, read back at the end
    // of toGenAiSpan to expand one bundled message into one message per
    // result. It is not part of GenAiMessage because nothing outside sees it.
    (msg as GenAiMessage & { _toolResults?: typeof toolResults })._toolResults =
      toolResults;
    return msg;
  }
  const msg: GenAiMessage = { role, parts: textParts };
  if (toolCalls.length > 0) msg.toolCalls = toolCalls;
  if (toolResults.length === 1) {
    msg.toolCallId = toolResults[0].id;
    msg.parts = [{ kind: 'json', value: toolResults[0].value }];
  }
  if (finishReason) msg.finishReason = finishReason;
  return msg;
}

function normalizeMessage(raw: RawMessage): GenAiMessage {
  // SAFETY: an unrecognised role renders as its own label rather than being
  // dropped - the alternative is losing the message, which is worse than
  // showing a role the union has not heard of.
  const role = (raw.role as GenAiMessage['role']) ?? 'user';

  // Vercel AI SDK encodes tool calls and results as `content[]` parts with
  // `type: 'tool-call'` / `type: 'tool-result'`; canonical gen_ai semconv
  // (autotel-genai) uses `parts[]` with `type: 'tool_call'` /
  // `type: 'tool_call_response'`. Both get classified onto the shared `ToolPart`
  // union and built by `buildToolMessage`, so tool turns render as chips/results
  // rather than raw-JSON or empty bubbles.
  if (Array.isArray(raw.content)) {
    // SAFETY: read as the Vercel part shape only to ask whether any part is a
    // tool call; classifyAiSdkPart re-checks every field it uses.
    const content = raw.content as AiSdkContentPart[];
    if (
      content.some((p) => p.type === 'tool-call' || p.type === 'tool-result')
    ) {
      const classified = content
        .map(classifyAiSdkPart)
        .filter((p): p is ToolPart => p !== null);
      return buildToolMessage(role, classified, raw.finish_reason);
    }
  }

  if (Array.isArray(raw.parts)) {
    // SAFETY: as above, but for the canonical gen_ai `parts[]` shape.
    const parts = raw.parts as CanonicalPart[];
    if (
      parts.some(
        (p) => p.type === 'tool_call' || p.type === 'tool_call_response',
      )
    ) {
      const classified = parts
        .map(classifyCanonicalPart)
        .filter((p): p is ToolPart => p !== null);
      return buildToolMessage(role, classified, raw.finish_reason);
    }
  }

  const msg: GenAiMessage = { role, parts: normalizeMessageParts(raw) };
  if (Array.isArray(raw.tool_calls) && raw.tool_calls.length > 0) {
    msg.toolCalls = raw.tool_calls.map((tc): GenAiToolCall => ({
      id: tc.id,
      name: tc.function?.name ?? '',
      arguments:
        parseJson(tc.function?.arguments) ?? tc.function?.arguments ?? {},
      type: tc.type,
    }));
  }
  if (raw.tool_call_id) msg.toolCallId = raw.tool_call_id;
  if (raw.finish_reason) msg.finishReason = raw.finish_reason;
  return msg;
}

function readMessagesAttribute(
  attrs: Attrs,
  key: string,
): GenAiMessage[] | undefined {
  const value = parseJson<RawMessage[]>(attrs[key]);
  if (!Array.isArray(value)) return undefined;
  return value.map(normalizeMessage);
}

interface SpanEvent {
  name: string;
  timestamp: number;
  attributes?: SpanAttributes;
}

function messagesFromEvents(events: SpanEvent[] | undefined): GenAiMessage[] {
  if (!events || events.length === 0) return [];
  const out: GenAiMessage[] = [];
  for (const ev of events) {
    const attrs = ev.attributes ?? {};
    // `gen_ai.choice` carries the assistant output; older legacy shape.
    if (ev.name === 'gen_ai.choice') {
      // SAFETY: normalizeMessage reads `role` and `content` defensively, so
      // an event whose message is some other shape renders as raw JSON.
      const unparsedMessage = attrs.message as RawMessage | undefined;
      const message = parseJson<RawMessage>(attrs.message) ?? unparsedMessage;
      const finishReason = str(attrs.finish_reason);
      if (message) {
        const normalized = normalizeMessage(message);
        if (finishReason) normalized.finishReason = finishReason;
        out.push(normalized);
      }
      continue;
    }
    // gen_ai.{system,user,assistant,tool}.message
    const m = ev.name.match(/^gen_ai\.(system|user|assistant|tool)\.message$/);
    if (!m) continue;
    // SAFETY: the regex above captured one of the four roles by construction.
    const role = m[1] as GenAiMessage['role'];
    const content = attrs.content;
    const contentText = str(content);
    const parsed =
      contentText === undefined
        ? content
        : (parseJson(contentText) ?? contentText);
    out.push(
      normalizeMessage({
        role,
        content: parsed,
        tool_calls: parseJson(attrs.tool_calls),
        tool_call_id: str(attrs.id) ?? str(attrs.tool_call_id),
      }),
    );
  }
  return out;
}

function readToolDefinitions(attrs: Attrs): GenAiToolDef[] | undefined {
  const raw = parseJson<
    Array<{
      name?: string;
      description?: string;
      type?: string;
      schema?: unknown;
      parameters?: unknown;
    }>
  >(
    attrs['gen_ai.tool.definitions'] ??
      attrs['gen_ai.orchestrator.agent.definitions'],
  );
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((d) => str(d.name) !== undefined)
    .map((d) => ({
      // SAFETY: the filter above kept only definitions whose name is a string.
      name: d.name as string,
      description: d.description,
      type: d.type,
      schema: d.schema ?? d.parameters,
    }));
}

function readUsage(attrs: Attrs): GenAiUsage {
  const inputTokens =
    num(attrs['gen_ai.usage.input_tokens']) ??
    num(attrs['gen_ai.usage.prompt_tokens']) ??
    num(attrs['llm.usage.prompt_tokens']) ??
    num(attrs['ai.usage.inputTokens']);
  const outputTokens =
    num(attrs['gen_ai.usage.output_tokens']) ??
    num(attrs['gen_ai.usage.completion_tokens']) ??
    num(attrs['llm.usage.completion_tokens']) ??
    num(attrs['ai.usage.outputTokens']);
  const cacheReadInputTokens =
    num(attrs['gen_ai.usage.cache_read.input_tokens']) ??
    num(attrs['cache_read_tokens']);
  const cacheCreationInputTokens =
    num(attrs['gen_ai.usage.cache_write.input_tokens']) ??
    // Name before the semconv rename; still present in stored traces.
    num(attrs['gen_ai.usage.cache_creation.input_tokens']) ??
    num(attrs['cache_creation_tokens']);
  // Claude Code spans (`claude_code.llm_request`) use flat names, and their
  // `input_tokens` is the *uncached* remainder, where semconv's total includes
  // the cached tokens. Fold them back in so the cost split stays non-negative.
  const ccInput = num(attrs['input_tokens']);
  return {
    inputTokens:
      inputTokens ??
      (ccInput === undefined
        ? undefined
        : ccInput +
          (cacheReadInputTokens ?? 0) +
          (cacheCreationInputTokens ?? 0)),
    outputTokens: outputTokens ?? num(attrs['output_tokens']),
    reasoningOutputTokens: num(attrs['gen_ai.usage.reasoning.output_tokens']),
    cacheReadInputTokens,
    cacheCreationInputTokens,
  };
}

// autotel-genai streaming-performance attributes (`gen_ai.response.*`, seconds).
function readStreaming(attrs: Attrs): GenAiStreaming | undefined {
  const ttftMs = num(attrs['ttft_ms']); // Claude Code
  const timeToFirstChunkS =
    num(attrs['gen_ai.response.time_to_first_chunk']) ??
    (ttftMs === undefined ? undefined : ttftMs / 1000);
  const timeToFinishS = num(attrs['gen_ai.response.time_to_finish']);
  const outputTokensPerSecond = num(
    attrs['gen_ai.response.output_tokens_per_second'],
  );
  const timePerOutputChunkS = num(
    attrs['gen_ai.response.time_per_output_chunk'],
  );
  if (
    timeToFirstChunkS === undefined &&
    timeToFinishS === undefined &&
    outputTokensPerSecond === undefined &&
    timePerOutputChunkS === undefined
  ) {
    return undefined;
  }
  return {
    timeToFirstChunkS,
    timeToFinishS,
    outputTokensPerSecond,
    timePerOutputChunkS,
  };
}

// autotel-genai guard session accumulators (`gen_ai.session.*`).
function readSession(attrs: Attrs): GenAiSession | undefined {
  const costUsd = num(attrs['gen_ai.session.cost.usd']);
  const inputTokens = num(attrs['gen_ai.session.input_tokens']);
  const outputTokens = num(attrs['gen_ai.session.output_tokens']);
  const stepCount = num(attrs['gen_ai.session.step.count']);
  const toolCallCount = num(attrs['gen_ai.session.tool_call.count']);
  const errorCount = num(attrs['gen_ai.session.error.count']);
  if (
    costUsd === undefined &&
    inputTokens === undefined &&
    outputTokens === undefined &&
    stepCount === undefined &&
    toolCallCount === undefined &&
    errorCount === undefined
  ) {
    return undefined;
  }
  return {
    costUsd,
    inputTokens,
    outputTokens,
    stepCount,
    toolCallCount,
    errorCount,
  };
}

// Guard activity + provider warnings. The `gen_ai.guard.stopped` flag is a span
// attribute; the firing rule's details (`gen_ai.guard.*`) ride on the
// `gen_ai.guard.stop` / `.warning` events, and provider warnings on the
// `gen_ai.client.warnings` event. A `stop` always wins over a `warn`.
// Read the guard rule details from one attribute bag (span attributes or an
// event's attributes — the keys are identical). A `stop` always wins over a
// `warn`, so a later warn never overwrites a recorded stop.
function readGuardDetails(
  a: Attrs,
  defaultAction?: GenAiGuard['action'],
): GenAiGuard | undefined {
  const rule = str(a['gen_ai.guard.rule']);
  if (!rule) return undefined;
  return {
    rule,
    action:
      // SAFETY: a guard action this build does not know renders as its own
      // label; dropping it would hide that a guard fired at all.
      (str(a['gen_ai.guard.action']) as GenAiGuard['action']) ?? defaultAction,
    message: str(a['gen_ai.guard.message']),
    observed: num(a['gen_ai.guard.observed']),
    limit: num(a['gen_ai.guard.limit']),
  };
}

/** What a span's guard attributes and events say, read together. */
interface GuardAndWarnings {
  guard?: GenAiGuard;
  warnings?: GenAiWarning[];
}

function readGuardAndWarnings(
  attrs: Attrs,
  events: SpanEvent[] | undefined,
): GuardAndWarnings {
  const stopped = bool(attrs['gen_ai.guard.stopped']);
  const warnings: GenAiWarning[] = [];
  let guard = readGuardDetails(attrs);

  const apply = (next?: GenAiGuard) => {
    if (next && (!guard || next.action === 'stop')) guard = next;
  };
  for (const ev of events ?? []) {
    const a = ev.attributes ?? {};
    if (ev.name === 'gen_ai.guard.stop') apply(readGuardDetails(a, 'stop'));
    else if (ev.name === 'gen_ai.guard.warning')
      apply(readGuardDetails(a, 'warn'));
    else if (ev.name === 'gen_ai.client.warnings') {
      const parsed = parseJson<GenAiWarning[]>(a['gen_ai.warnings']);
      if (Array.isArray(parsed)) warnings.push(...parsed);
    }
  }

  if (stopped !== undefined || guard) {
    guard = { ...guard, stopped: stopped ?? guard?.action === 'stop' };
  }
  return { guard, warnings: warnings.length > 0 ? warnings : undefined };
}

// `openai.*` and `gen_ai.openai.*` are the OpenAI-only names the spec
// replaced with `gen_ai.{request,response}.service_tier`.
function readServiceTier(
  attrs: Attrs,
): { request?: string; response?: string } | undefined {
  const tier = (side: string) =>
    str(attrs[`gen_ai.${side}.service_tier`]) ??
    str(attrs[`openai.${side}.service_tier`]) ??
    str(attrs[`gen_ai.openai.${side}.service_tier`]);
  const request = tier('request');
  const response = tier('response');
  return request || response ? { request, response } : undefined;
}

function normalizeProviderName(raw: string): string {
  const p = raw.toLowerCase();
  if (p === 'az.ai.openai' || p === 'azure_openai') return 'openai';
  // Spec value before the rename to `mistral`; older instrumentations send it.
  if (p === 'mistral_ai') return 'mistral';
  if (
    p === 'gcp.vertex_ai' ||
    p === 'vertex_ai' ||
    p === 'gcp.gemini' ||
    p === 'google-gla' || // Logfire / Pydantic AI naming for Google GenAI library
    p === 'google_genai' ||
    p === 'gemini'
  ) {
    return 'google';
  }
  return p;
}

const KNOWN_TOP_LEVEL_KEYS = new Set([
  'gen_ai.system',
  'gen_ai.provider.name',
  'gen_ai.operation.name',
  'gen_ai.request.model',
  'gen_ai.response.model',
  'gen_ai.response.id',
  'gen_ai.response.finish_reasons',
  'gen_ai.request.temperature',
  'gen_ai.request.top_p',
  'gen_ai.request.top_k',
  'gen_ai.request.max_tokens',
  'gen_ai.request.stop_sequences',
  'gen_ai.request.seed',
  'gen_ai.request.frequency_penalty',
  'gen_ai.request.presence_penalty',
  'gen_ai.request.choice.count',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  'gen_ai.usage.prompt_tokens',
  'gen_ai.usage.completion_tokens',
  'gen_ai.usage.reasoning.output_tokens',
  'gen_ai.usage.cache_read.input_tokens',
  'gen_ai.usage.cache_write.input_tokens',
  'gen_ai.usage.cache_creation.input_tokens',
  'gen_ai.usage.cost.usd',
  'gen_ai.response.time_to_first_chunk',
  'gen_ai.response.time_to_finish',
  'gen_ai.response.output_tokens_per_second',
  'gen_ai.response.time_per_output_chunk',
  'gen_ai.guard.stopped',
  'gen_ai.guard.rule',
  'gen_ai.guard.action',
  'gen_ai.guard.message',
  'gen_ai.guard.observed',
  'gen_ai.guard.limit',
  'gen_ai.session.cost.usd',
  'gen_ai.session.input_tokens',
  'gen_ai.session.output_tokens',
  'gen_ai.session.step.count',
  'gen_ai.session.tool_call.count',
  'gen_ai.session.error.count',
  'gen_ai.input.messages',
  'gen_ai.output.messages',
  'gen_ai.input.messages.ref',
  'gen_ai.output.messages.ref',
  'gen_ai.system_instructions',
  'gen_ai.tool.definitions',
  'gen_ai.orchestrator.agent.definitions',
  'gen_ai.agent.id',
  'gen_ai.agent.name',
  'gen_ai.agent.description',
  'gen_ai.tool.name',
  'gen_ai.tool.call.id',
  'gen_ai.tool.call.arguments',
  'gen_ai.tool.call.result',
  'gen_ai.handoff.from_agent',
  'gen_ai.handoff.to_agent',
  'gen_ai.guardrail.name',
  'gen_ai.guardrail.triggered',
  'gen_ai.conversation.id',
  'gen_ai.evaluation.name',
  'gen_ai.evaluation.score.value',
  'gen_ai.evaluation.score.label',
  'gen_ai.evaluation.explanation',
  'gen_ai.audio.input.format',
  'gen_ai.audio.output.format',
  'gen_ai.speech.voice',
  'gen_ai.speech.input_text',
  'gen_ai.transcription.text',
  'gen_ai.embeddings.dimension.count',
  'gen_ai.request.service_tier',
  'gen_ai.response.service_tier',
  'gen_ai.openai.request.service_tier',
  'gen_ai.openai.response.service_tier',
  'gen_ai.openai.response.system_fingerprint',
  'gen_ai.openai.request.response_format',
  'openai.request.service_tier',
  'openai.response.service_tier',
  'openai.response.system_fingerprint',
  'openai.request.response_format',
]);

/**
 * The context window as Chrome's built-in AI reports it. A call span carries
 * usage after the call and what remains; a create span carries the window and
 * what the system prompt cost. Either gives both numbers.
 */
function readReportedContext(attrs: Attrs): GenAiReportedContext | undefined {
  const after = num(attrs['builtin_ai.context.usage_after']);
  const remaining = num(attrs['builtin_ai.context.remaining']);
  const window = num(attrs['builtin_ai.context.window']);
  const atCreate = num(attrs['builtin_ai.context.usage_at_create']);
  const compacted = attrs['builtin_ai.context.compacted'] === true;
  if (after !== undefined && remaining !== undefined) {
    return { used: after, window: after + remaining, compacted };
  }
  if (window !== undefined && atCreate !== undefined) {
    return { used: atCreate, window, compacted };
  }
  return undefined;
}

export function toGenAiSpan(span: SpanData): GenAiSpan {
  // SAFETY: SpanAttributes is what the wire delivered; Attrs is the same bag
  // named for what this file does with it - read one key at a time.
  const attrs = (span.attributes ?? {}) as Attrs;

  const rawProvider =
    str(attrs['gen_ai.provider.name']) ??
    str(attrs['gen_ai.system']) ??
    // Vercel AI SDK wrapper spans expose only `ai.model.provider`.
    str(attrs['ai.model.provider']) ??
    'unknown';
  const provider = normalizeProviderName(rawProvider);
  const operation = str(attrs['gen_ai.operation.name']) ?? 'chat';
  const requestModel =
    str(attrs['gen_ai.request.model']) ??
    str(attrs['llm.request.model']) ??
    // Pydantic AI's `agent run` parent span carries `model_name` but not
    // `gen_ai.request.model`. Same pattern for any host-language convention
    // that mirrors gen_ai.* loosely.
    str(attrs['model_name']) ??
    str(attrs['ai.model.id']) ??
    // Chrome's built-in AI exposes no model id; the API that answered
    // (`LanguageModel`, `Summarizer`) is the nearest thing a reader can act on.
    // Not for a tool run: the model did not answer it, and a span with no
    // model is what gets titled by its tool name.
    (operation === 'execute_tool' ? undefined : str(attrs['builtin_ai.api'])) ??
    'unknown';
  const responseModel =
    str(attrs['gen_ai.response.model']) ??
    str(attrs['llm.response.model']) ??
    str(attrs['ai.response.model']);

  // Messages: prefer attribute payloads (newer), fall back to span events (older).
  const inputMessages =
    readMessagesAttribute(attrs, 'gen_ai.input.messages') ?? [];
  const outputMessages =
    readMessagesAttribute(attrs, 'gen_ai.output.messages') ?? [];
  // `gen_ai.system_instructions` carries an array of parts (not messages with
  // roles) — wrap into a single synthetic system message. Some instrumentations
  // emit it as full messages; readMessagesAttribute handles that shape already,
  // so detect-and-wrap only if the parsed value is part-shaped.
  let systemInstructions: GenAiMessage[] = [];
  const rawSystem = parseJson<unknown>(attrs['gen_ai.system_instructions']);
  if (Array.isArray(rawSystem) && rawSystem.length > 0) {
    const first = asObject(rawSystem[0]);
    if (first && 'role' in first) {
      // SAFETY: the first entry carries a role, so this is the messages shape
      // rather than the parts one. normalizeMessage still reads each field.
      systemInstructions = rawSystem.map((m) =>
        normalizeMessage(m as RawMessage),
      );
    } else {
      // Parts-shaped: wrap as one system message.
      // SAFETY: the else branch of the same test - parts, not messages. A
      // part matching neither test below becomes a raw-JSON bubble.
      const parts: GenAiMessagePart[] = (
        rawSystem as Array<{ type?: string; content?: unknown }>
      ).map((p) =>
        p.type === 'text' || p.content !== undefined
          ? { kind: 'text', text: String(p.content ?? '') }
          : { kind: 'json', value: p },
      );
      systemInstructions = [{ role: 'system', parts }];
    }
  }
  let messages: GenAiMessage[] =
    inputMessages.length || outputMessages.length || systemInstructions.length
      ? [...systemInstructions, ...inputMessages, ...outputMessages]
      : messagesFromEvents(span.events);

  // If a provider externalized payloads via `.ref`, surface a clear placeholder
  // — but only for a direction with no real content from ANY source (attribute
  // payload, span events, or legacy indexed keys). Otherwise during semconv
  // migration we'd render duplicate transcript turns.
  const inputRef = str(attrs['gen_ai.input.messages.ref']);
  const outputRef = str(attrs['gen_ai.output.messages.ref']);
  const hasInputContent = messages.some(
    (m) => m.role === 'system' || m.role === 'user',
  );
  const hasOutputContent = messages.some((m) => m.role === 'assistant');
  if (inputRef && !hasInputContent) {
    messages.push({
      role: 'user',
      parts: [{ kind: 'ref', ref: inputRef, direction: 'input' }],
    });
  }
  if (outputRef && !hasOutputContent) {
    messages.push({
      role: 'assistant',
      parts: [{ kind: 'ref', ref: outputRef, direction: 'output' }],
    });
  }

  // Vercel AI SDK shape: `ai.prompt.messages` JSON array + `ai.response.text`
  // bare string. The AI SDK emits a subset of gen_ai.* attributes but keeps
  // the conversation payload in its own `ai.*` namespace.
  if (messages.length === 0) {
    const aiPrompt = parseJson<RawMessage[]>(attrs['ai.prompt.messages']);
    if (Array.isArray(aiPrompt)) {
      messages.push(...aiPrompt.map(normalizeMessage));
    } else {
      // Wrapper span (`ai.generateText`) carries `ai.prompt` as `{system, prompt}`.
      const aiPromptBlob = parseJson<{
        system?: string;
        prompt?: string;
        messages?: RawMessage[];
      }>(attrs['ai.prompt']);
      if (aiPromptBlob) {
        if (Array.isArray(aiPromptBlob.messages)) {
          messages.push(...aiPromptBlob.messages.map(normalizeMessage));
        } else {
          if (aiPromptBlob.system) {
            messages.push({
              role: 'system',
              parts: [{ kind: 'text', text: aiPromptBlob.system }],
            });
          }
          if (aiPromptBlob.prompt) {
            messages.push({
              role: 'user',
              parts: [{ kind: 'text', text: aiPromptBlob.prompt }],
            });
          }
        }
      }
    }
    // Tool calls live on `ai.response.toolCalls` (args only) — promote them
    // onto the assistant message so they render inline with the transcript.
    const aiResponseToolCalls = parseJson<
      Array<{
        toolCallId?: string;
        toolName?: string;
        input?: unknown;
        args?: unknown;
      }>
    >(attrs['ai.response.toolCalls']);
    const assistantToolCalls: GenAiToolCall[] | undefined = Array.isArray(
      aiResponseToolCalls,
    )
      ? aiResponseToolCalls
          .filter((c) => str(c.toolName) !== undefined)
          .map((c) => ({
            id: c.toolCallId,
            // SAFETY: the filter above kept only calls with a string name.
            name: c.toolName as string,
            arguments: parseJson(c.input ?? c.args) ?? c.input ?? c.args ?? {},
          }))
      : undefined;
    const aiResponseText = str(attrs['ai.response.text']);
    if (
      aiResponseText ||
      (assistantToolCalls && assistantToolCalls.length > 0)
    ) {
      const finishReason =
        strArray(attrs['gen_ai.response.finish_reasons'])?.[0] ??
        str(attrs['ai.response.finishReason']);
      const msg = normalizeMessage({
        role: 'assistant',
        content: aiResponseText ?? '',
      });
      if (finishReason) msg.finishReason = finishReason;
      if (assistantToolCalls && assistantToolCalls.length > 0)
        msg.toolCalls = assistantToolCalls;
      messages.push(msg);
    }
  }

  // Pydantic AI shape: `pydantic_ai.all_messages` JSON array on the parent
  // `agent run` span carries the full transcript in canonical parts shape.
  // Without this fallback, the parent span shows an empty conversation
  // even though all the data is right there on the attribute.
  if (messages.length === 0) {
    const pydanticMessages = parseJson<RawMessage[]>(
      attrs['pydantic_ai.all_messages'],
    );
    if (Array.isArray(pydanticMessages)) {
      messages.push(...pydanticMessages.map(normalizeMessage));
    }
  }

  // OpenLLMetry legacy `llm.prompts.{n}.{role,content}` keys.
  if (messages.length === 0) {
    const legacy: GenAiMessage[] = [];
    for (let i = 0; i < 32; i++) {
      const role =
        str(attrs[`gen_ai.prompt.${i}.role`]) ??
        str(attrs[`llm.prompts.${i}.role`]);
      const content =
        attrs[`gen_ai.prompt.${i}.content`] ??
        attrs[`llm.prompts.${i}.content`];
      if (!role) break;
      legacy.push(normalizeMessage({ role, content }));
    }
    for (let i = 0; i < 32; i++) {
      const role =
        str(attrs[`gen_ai.completion.${i}.role`]) ??
        str(attrs[`llm.completions.${i}.role`]);
      const content =
        attrs[`gen_ai.completion.${i}.content`] ??
        attrs[`llm.completions.${i}.content`];
      const finishReason = str(attrs[`gen_ai.completion.${i}.finish_reason`]);
      if (!role) break;
      const msg = normalizeMessage({ role, content });
      if (finishReason) msg.finishReason = finishReason;
      legacy.push(msg);
    }
    if (legacy.length > 0) messages = legacy;
  }

  // Expand any tool-role messages that bundled multiple tool-results into
  // one message per result, so each gets its own tool_call_id chip.
  messages = messages.flatMap((m) => {
    // SAFETY: reading back the carrier buildToolMessage attached above.
    const bundled = (
      m as GenAiMessage & {
        _toolResults?: Array<{ id?: string; value: unknown }>;
      }
    )._toolResults;
    if (!bundled) return [m];
    return bundled.map((r) => ({
      role: 'tool' as const,
      parts: [{ kind: 'json' as const, value: r.value }],
      toolCallId: r.id,
    }));
  });

  // Tool calls aggregated from assistant messages.
  const toolCalls: GenAiToolCall[] = [];
  for (const m of messages) if (m.toolCalls) toolCalls.push(...m.toolCalls);

  // Back-fill tool results by matching tool-role messages (which carry
  // `tool_call_id`) against the call list. Result becomes the text content
  // of the tool message, or parsed JSON when content is structured.
  if (toolCalls.length > 0) {
    const callsById = new Map<string, GenAiToolCall>();
    for (const tc of toolCalls) if (tc.id) callsById.set(tc.id, tc);
    for (const m of messages) {
      if (m.role !== 'tool' || !m.toolCallId) continue;
      const target = callsById.get(m.toolCallId);
      if (!target || target.result !== undefined) continue;
      const textPart = m.parts.find((p) => p.kind === 'text');
      const jsonPart = m.parts.find((p) => p.kind === 'json');
      if (textPart && textPart.kind === 'text') {
        target.result = parseJson(textPart.text) ?? textPart.text;
      } else if (jsonPart && jsonPart.kind === 'json') {
        target.result = jsonPart.value;
      }
    }
  }

  const usage = readUsage(attrs);
  const tableCost = priceCall({
    provider,
    model: responseModel ?? requestModel,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadInputTokens: usage.cacheReadInputTokens,
    cacheCreationInputTokens: usage.cacheCreationInputTokens,
  });
  // Prefer the instrumentation-reported cost (`gen_ai.usage.cost.usd`, e.g.
  // autotel-genai's recordLLMCost) over our client-side table estimate; keep
  // the table's per-bucket breakdown for context where we have it.
  const reportedCost = num(attrs['gen_ai.usage.cost.usd']);
  const cost =
    reportedCost !== undefined
      ? {
          currency: 'USD' as const,
          input: tableCost?.input ?? 0,
          output: tableCost?.output ?? 0,
          cacheRead: tableCost?.cacheRead ?? 0,
          cacheWrite: tableCost?.cacheWrite ?? 0,
          total: reportedCost,
          source: 'reported' as const,
        }
      : tableCost;

  const streaming = readStreaming(attrs);
  const session = readSession(attrs);
  const { guard, warnings } = readGuardAndWarnings(attrs, span.events);

  const finishReasons = strArray(attrs['gen_ai.response.finish_reasons']);

  const agentName = str(attrs['gen_ai.agent.name']);
  const agentId = str(attrs['gen_ai.agent.id']);
  const agentDescription = str(attrs['gen_ai.agent.description']);
  const toolName = str(attrs['gen_ai.tool.name']);
  const toolCallId = str(attrs['gen_ai.tool.call.id']);
  const toolArgs = jsonOrRaw(attrs['gen_ai.tool.call.arguments']);
  const toolResult = jsonOrRaw(attrs['gen_ai.tool.call.result']);
  const handoffFrom = str(attrs['gen_ai.handoff.from_agent']);
  const handoffTo = str(attrs['gen_ai.handoff.to_agent']);
  const guardrailName = str(attrs['gen_ai.guardrail.name']);
  const guardrailTriggered = bool(attrs['gen_ai.guardrail.triggered']);
  const evalName = str(attrs['gen_ai.evaluation.name']);
  const evalScoreValue = num(attrs['gen_ai.evaluation.score.value']);
  const evalScoreLabel = str(attrs['gen_ai.evaluation.score.label']);
  const evalExplanation = str(attrs['gen_ai.evaluation.explanation']);

  const audioIn = str(attrs['gen_ai.audio.input.format']);
  const audioOut = str(attrs['gen_ai.audio.output.format']);
  const speechVoice = str(attrs['gen_ai.speech.voice']);
  const speechInputText = str(attrs['gen_ai.speech.input_text']);
  const transcriptionText = str(attrs['gen_ai.transcription.text']);
  const embeddingDims = num(attrs['gen_ai.embeddings.dimension.count']);

  const consentOutcome = str(attrs['agent.consent.outcome']);
  const policyDecision = str(attrs['policy.decision']);
  const injectionVerdict = str(attrs['mcp.security.injection.verdict']);
  const actionRiskClass = str(attrs['agent.action.risk_class']);
  const inputProvenance = str(attrs['agent.input.provenance']);
  const planStepIndex = num(attrs['agent.plan.step_index']);
  const securityEvent = str(attrs['security.event']);
  const guardStoppedAttr = bool(attrs['gen_ai.guard.stopped']);
  const agentSecurity =
    consentOutcome ||
    policyDecision ||
    injectionVerdict ||
    actionRiskClass ||
    inputProvenance ||
    planStepIndex !== undefined ||
    securityEvent ||
    guardStoppedAttr !== undefined ||
    guard?.stopped
      ? {
          ...(consentOutcome && { consentOutcome }),
          ...(policyDecision && { policyDecision }),
          ...(injectionVerdict && { injectionVerdict }),
          ...(actionRiskClass && { actionRiskClass }),
          ...(inputProvenance && { inputProvenance }),
          ...(planStepIndex !== undefined && { planStepIndex }),
          ...(securityEvent && { securityEvent }),
          guardStopped: guard?.stopped ?? guardStoppedAttr,
        }
      : undefined;

  const raw: SpanAttributes = {};
  for (const [k, v] of Object.entries(span.attributes ?? {})) {
    if (KNOWN_TOP_LEVEL_KEYS.has(k)) continue;
    if (k.startsWith('gen_ai.prompt.') || k.startsWith('gen_ai.completion.'))
      continue;
    if (k.startsWith('llm.prompts.') || k.startsWith('llm.completions.'))
      continue;
    raw[k] = v;
  }

  return {
    traceId: span.traceId,
    spanId: span.spanId,
    parentSpanId: span.parentSpanId,
    name: span.name,
    startMs: span.startTime,
    endMs: span.endTime,
    status:
      span.status?.code === 'OK'
        ? 'ok'
        : span.status?.code === 'ERROR'
          ? 'error'
          : 'unset',
    errorMessage: span.status?.message,

    provider,
    operation,
    requestModel,
    responseModel,

    params: {
      temperature: num(attrs['gen_ai.request.temperature']),
      topP: num(attrs['gen_ai.request.top_p']),
      topK: num(attrs['gen_ai.request.top_k']),
      maxTokens: num(attrs['gen_ai.request.max_tokens']),
      stopSequences: strArray(attrs['gen_ai.request.stop_sequences']),
      seed: num(attrs['gen_ai.request.seed']),
      frequencyPenalty: num(attrs['gen_ai.request.frequency_penalty']),
      presencePenalty: num(attrs['gen_ai.request.presence_penalty']),
      choiceCount: num(attrs['gen_ai.request.choice.count']),
    },

    messages,
    toolDefinitions: readToolDefinitions(attrs),
    toolCalls,

    usage,
    cost,
    context: readReportedContext(attrs),
    streaming,
    guard,
    session,
    warnings,

    finishReasons,
    responseId: str(attrs['gen_ai.response.id']),

    agent:
      agentId || agentName || agentDescription
        ? { id: agentId, name: agentName, description: agentDescription }
        : undefined,
    tool:
      toolName || toolCallId
        ? {
            name: toolName,
            callId: toolCallId,
            arguments: toolArgs,
            result: toolResult,
          }
        : undefined,
    handoff:
      handoffFrom || handoffTo
        ? { fromAgent: handoffFrom, toAgent: handoffTo }
        : undefined,
    guardrail:
      guardrailName || guardrailTriggered !== undefined
        ? { name: guardrailName, triggered: guardrailTriggered }
        : undefined,
    conversationId: str(attrs['gen_ai.conversation.id']),
    agentSecurity,
    evaluation:
      evalName ||
      evalScoreValue !== undefined ||
      evalScoreLabel ||
      evalExplanation
        ? {
            name: evalName,
            scoreValue: evalScoreValue,
            scoreLabel: evalScoreLabel,
            explanation: evalExplanation,
          }
        : undefined,

    modality:
      audioIn ||
      audioOut ||
      speechVoice ||
      speechInputText ||
      transcriptionText ||
      embeddingDims
        ? {
            audioInputFormat: audioIn,
            audioOutputFormat: audioOut,
            speechVoice,
            speechInputText,
            transcriptionText,
            embeddingDimensions: embeddingDims,
          }
        : undefined,

    extras: {
      serviceTier: readServiceTier(attrs),
      openaiSystemFingerprint:
        str(attrs['gen_ai.openai.response.system_fingerprint']) ??
        str(attrs['openai.response.system_fingerprint']),
      openaiResponseFormat:
        str(attrs['gen_ai.openai.request.response_format']) ??
        str(attrs['openai.request.response_format']),
      raw,
    },
  };
}
