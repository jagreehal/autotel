---
name: autotel-genai
description: >
  Use this skill when instrumenting AI/LLM/agent code with OpenTelemetry GenAI semantic conventions — traceGenAI() spans, token usage and cost, gen_ai.* attributes, GenAI metric views, content/evaluation events, the Vercel AI SDK bridge, or the agent identity/delegation/policy/audit governance layer. This is the canonical home for everything GenAI in autotel (the core `autotel` package is AI-free).
---

# autotel-genai

Gold-standard OpenTelemetry **GenAI** instrumentation: canonical `gen_ai.*`
semantic conventions (semconv **v1.42.0**) for LLM calls, tools, and agents.
Canonical-only. There is no legacy `gen.ai.*`, `prompt_tokens`/`completion_tokens`,
or non-registry `total_tokens` surface.

Core `autotel` provides `trace()`/`span()`/`init()`. `autotel-genai` adds the AI
layer on top.

## Setup

```bash
npm install autotel autotel-genai
# autotel is a peer; @opentelemetry/sdk-metrics is an optional peer (for metric views)
```

```typescript
import { NodeSDK } from '@opentelemetry/sdk-node';
import { genAiMetricViews } from 'autotel-genai/metrics';

// Re-bucket the GenAI histograms (per-family durations, time-to-first-chunk, per-operation tokens, cost)
const sdk = new NodeSDK({
  serviceName: 'my-agent',
  views: [...genAiMetricViews()],
});
sdk.start();
```

## Core Patterns

### Trace an LLM call: `traceGenAI`

Names the span per spec (`{operation} {model}` → `chat gpt-4o`) and sets the
request attributes up front. Record the response + usage when the call returns.

```typescript
import {
  traceGenAI,
  recordGenAiResponse,
  recordGenAiUsage,
} from 'autotel-genai/trace';

export const chat = traceGenAI({
  provider: 'openai', // gen_ai.provider.name
  model: 'gpt-4o', // gen_ai.request.model + span name
  operation: 'chat', // gen_ai.operation.name
  temperature: 0.2,
})((ctx) => async (prompt: string) => {
  const res = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: prompt }],
  });

  recordGenAiResponse(ctx, {
    model: res.model,
    id: res.id,
    finishReasons: res.choices.map((c) => c.finish_reason), // gen_ai.response.finish_reasons
  });
  // gen_ai.usage.input_tokens / output_tokens + estimated gen_ai.usage.cost.usd
  recordGenAiUsage(ctx, 'gpt-4o', {
    inputTokens: res.usage?.prompt_tokens,
    outputTokens: res.usage?.completion_tokens,
    cacheReadInputTokens: res.usage?.prompt_tokens_details?.cached_tokens,
  });

  return res.choices[0].message.content;
});
```

`operation` drives both the span name's trailing identifier and which metadata
matters: `execute_tool` → `tool.name`;
`create_agent`/`invoke_agent`/`plan` → `agent.name`; `invoke_workflow` →
the workflow name, recorded as `gen_ai.agent.name`; retrieval and memory ops →
bare operation name. Pass `agent`/`tool`/`workflow` config to set the matching
`gen_ai.*` attributes and name the span. Inference and embeddings are CLIENT
spans; the outermost `invoke_agent`/`invoke_workflow` carries
`gen_ai.agent.invocation.root`.

Metrics follow the operation: inference records
`gen_ai.client.inference.duration` plus
`gen_ai.client.inference.operation.input_tokens` / `output_tokens` (`0` when
usage is missing, `error.type` on failure); embeddings record
`gen_ai.client.embeddings.duration` and
`gen_ai.client.embeddings.operation.input_tokens`; agents and workflows record
`gen_ai.invoke_agent.duration`; tools `gen_ai.execute_tool.duration`; retrieval
`gen_ai.retrieval.duration`; anything else `gen_ai.client.operation.duration`.

### Cost

```typescript
import { estimateLLMCost, recordLLMCost } from 'autotel-genai/cost';

estimateLLMCost('gpt-4o', { inputTokens: 1000, outputTokens: 500 }); // 0.0075
// recordLLMCost sets ONLY gen_ai.usage.cost.usd (use when tokens are already on the span)
recordLLMCost(ctx, 'claude-sonnet-4', {
  inputTokens: 4000,
  cacheReadInputTokens: 3500,
  serverToolCalls: { web_search: 12 }, // billed per call, outside the tokens
  tokenSource: 'observed', // labels autotel.evidence.tokens
});
```

**Server-side tools are money too.** Web search and file search are billed per
call, outside the token counts — an agent that searches on every step can spend
more there than on tokens, and a cost built from tokens alone never shows it.
A model's `serverToolPer1K` prices **only per-call-billed tools**; a tool billed
per container session (OpenAI's code interpreter) or by execution time
(Anthropic's) has no per-call price. Never give it one:
100 calls inside a single session priced per call overstates the bill by two
orders of magnitude, and a confident wrong number is harder to catch than a
missing one. Unpriced tools surface as `gen_ai.usage.cost.unpriced_tools`.

**Cache accounting.** Cache reads default to a _subset_ of `inputTokens` (what
OpenAI and Anthropic report directly) and cache writes to additive. Where a
gateway or normalised usage object reports them separately, pass
`cacheTokensExclusive: true` — getting it backwards subtracts a pool that was
never in the input, understating exactly the calls that cost the most.

`estimateLLMCost` returns `undefined` when no pricing entry matches the model.
Rather than leave the cost attribute unset, where an unpriced call and a free
one look identical to a dashboard and to a cost ceiling, `recordGenAiUsage` and
the agent runtime set `gen_ai.usage.cost.unpriced_model` to the model id. Treat
a non-empty value as "this model needs a price before any cost number is
trustworthy".

**autotel ships no prices.** Every price comes from the application:
`registerModelPricing({...})` once for the process, `createGenAiObserver({ pricing })`
or `autotelTelemetry({ pricing })` for one observer, or `{ pricing }` per call.
Give each price `asOf` (the date it was read) and `source`; the date is
recorded as `gen_ai.usage.cost.price_as_of`, so a stale price is visible.
An app with no prices registered records no costs, only
`gen_ai.usage.cost.unpriced_model`.

Hosted ids resolve to the model they name. Bedrock, Vertex and the cross-region
inference profiles namespace rather than rename —
`anthropic.claude-3-5-haiku-20241022-v1:0`, `eu.anthropic.claude-...`,
`publishers/anthropic/models/claude-...` — so the vendor segment is peeled off
until a key matches, least-stripped first. A segment carrying a digit is left
alone, since model families put their version in the name (`gpt-4.1-mini`).

### Typed attribute builders

When you control the span directly, build canonical maps and merge them:

```typescript
import { genAiRequestAttributes, genAiUsageAttributes } from 'autotel-genai';

ctx.setAttributes({
  ...genAiRequestAttributes({
    operation: 'chat',
    provider: 'openai',
    model: 'gpt-4o',
    topK: 40,
  }),
  ...genAiUsageAttributes({ inputTokens: 412, outputTokens: 87 }),
});
```

Builders omit absent fields, coerce int-typed attributes (`top_k`, `seed`,
`choice.count`), and JSON-serialise structured attributes (`tool.call.arguments`,
`memory.records`). Also: `genAiResponseAttributes`, `genAiAgentAttributes`,
`genAiToolAttributes`, `genAiRetrievalAttributes`, `genAiMemoryAttributes`,
`genAiWorkflowAttributes`.

### Content + evaluation events

```typescript
import {
  setGenAiContent,
  recordInferenceDetails,
  recordEvaluationResult,
  recordModelWarnings,
} from 'autotel-genai/events';

// Opt-in content on the span. Gate input/output independently; inline binary is
// replaced by a placeholder and the result is capped at 200KB — see below.
setGenAiContent(
  ctx,
  { inputMessages, outputMessages },
  { recordInputs: false },
);
// gen_ai.client.inference.operation.details event (decoupled from the span)
recordInferenceDetails(ctx, {
  operation: 'chat',
  requestModel: 'gpt-4o',
  inputTokens: 412,
});
// gen_ai.evaluation.result event
recordEvaluationResult(ctx, { name: 'relevance', scoreValue: 0.92 });
// gen_ai.client.warnings event — surface provider warnings vendors only log
recordModelWarnings(ctx, [{ type: 'unsupported-setting', setting: 'topK' }]);
```

### Conversation signals

`runConversationSignals(model, { turns })` asks five independent yes/no
questions (`user_frustrated`, `user_follow_up`, `user_disagrees`,
`outcome_resolved`, `agent_corrected`) over one conversation state through an
AI SDK decision model such as TypeSafe Jev. Each answer lands as a
`gen_ai.evaluation.result` event labelled `yes`/`no` from per-signal
`thresholds` (default 0.7). For your own questions, pass
`booleanThresholds` to `wrapDecisionModel`.

```typescript
import { runConversationSignals } from 'autotel-genai';

const { results } = await runConversationSignals(
  typeSafeAi.decisionModel('jev-1.13.0'),
  { turns },
  { thresholds: { user_frustrated: 0.8 } },
);
```

**Binary is redacted, never recorded.** A multimodal prompt carries images and
audio inline as base64; serialised verbatim, one call is a megabyte-scale
attribute that collectors truncate mid-string and nobody reads. Payloads become
`[base64 image/png redacted]`. Recognition is contextual — a bare base64-shaped
string needs 1KB before it is suspected, 64 bytes under a key that means binary
(`data`, `image_url`, `inline_data`) or beside a `mediaType`/`format` hint, and
an explicit `text/*` media type suppresses it. Pass `redactBinary: false` only
when the payload itself is under investigation.

**Content is capped at `DEFAULT_MAX_CONTENT_BYTES` (200KB)** and always stays
**valid JSON**: long string leaves are cut first, keeping every message, role and
part where it was, and only then do trailing entries go. Never suggest slicing a
serialised attribute — a byte-offset cut lands mid-token and consumers drop the
whole thing. Both losses are declared: `<key>.original_size` plus
`autotel.evidence.input` / `.output` as `truncated` or `redacted`. A custom
`maxContentBytes` is recorded as `<key>.max_size`, and autotel's redactor keeps
the content within it.

Both are exported for payloads that never reach a span — an event body, a log
line, your own exporter:

```typescript
import { redactBinaryContent, serializeWithinBudget } from 'autotel-genai';

const safe = redactBinaryContent(messages); // placeholders, not base64
const { text, truncated, originalBytes } = serializeWithinBudget(safe, 200_000);
```

**Prompt versions.** `gen_ai.prompt.name` alone cannot tell you which edit moved
the numbers. Pass `promptVersion`, `promptLabel` and `promptHash` through
`traceGenAI({ workflow: {...} })` so cost, latency and evaluation score become
splittable by prompt change.

### Request judgments: `autotel-genai/signals` (experimental)

`defineSignal` declares a yes/no, pick-one or rubric question about a finished
request span, with a `when` predicate and optional `keep` (a function, or a confidence
threshold such as `0.8` on a yes/no) and `cacheKey` (`errorFingerprint` groups
repeats of one error). `knownError([catalog])` matches uncataloged errors to
your `defineErrorCatalog` entries, or to `new`.
`createSignals({ model, signals })` batches the signals due for one request into
one call to an AI SDK decision model you supply (no default model or key).
Register it in `spanEnrichers` so pending answers drain before export; with your
own `NodeSDK`, wrap it as `new EnrichedSpanProcessor([signals], [exporter])`.

```typescript
import { createSignals, defineSignal } from 'autotel-genai/signals';

const fault = defineSignal({
  name: 'fault',
  when: (e) => (e.status ?? 0) >= 500,
  ask: 'Who is responsible for this failure?',
  choice: { client: 'Bad input', app: 'Our code', upstream: 'A dependency' },
});

init({ spanEnrichers: [createSignals({ model, signals: [fault] })] });
```

Answers land as `signals.<name>.value`, `.confidence`, `.score` and `.kept`:
fresh ones on a `signals {request}` child span, cached ones on the request span.
Attributes are redacted before they reach the model; `state` narrows what is
sent. `stats()` reports calls, skipped, errors, refused, cached, kept and
`inputTokens`. Use
`scriptedDecisionModel` in tests.

### Streaming performance: `autotel-genai/streaming`

Streaming latency is two numbers: **time to first chunk** (the wait) and
**throughput** (how fast tokens then arrive). `createStreamTimer` captures both.

```typescript
import { createStreamTimer, recordStreamTiming } from 'autotel-genai/streaming';

const timer = createStreamTimer();
let text = '';
for await (const chunk of stream) {
  timer.chunk(); // first call also marks time-to-first-chunk
  text += chunk;
}
// gen_ai.response.time_to_first_chunk (spec) + .time_to_finish /
// .output_tokens_per_second / .time_per_output_chunk (autotel extensions, seconds)
recordStreamTiming(ctx, timer.finish({ outputTokens }));
```

`computeStreamTiming(...)` is the pure function underneath; it also returns the
inter-chunk gap distribution `{ min, p10, median, avg, p90, max }`.

### Budgets & guardrails: `autotel-genai/guard`

An inline kill-switch that runs _during_ a run. Feed it each step; it accumulates
cost / tokens / loop state and halts when a rule crosses its threshold. Aborting
an `AbortSignal` and (by default) throwing a `GEN_AI_GUARD_STOP` structured
error. Deterministic, no LLM in the loop.

```typescript
import {
  createGenAiBudget,
  createGenAiGuard,
  parseGuardRules,
} from 'autotel-genai/guard';

// Preset: cost / token / tool-call / duration ceilings
const budget = createGenAiBudget({ maxCostUsd: 5, warnAtUsd: 4 });
budget.record({ kind: 'llm', usage: { costUsd } }, ctx); // throws once cost > $5

// Or build rules from a shorthand string (or typed factories)
const guard = createGenAiGuard({
  rules: parseGuardRules('budget:$2,loop:3/10,max-tools:50,timeout:5m'),
  onStop: 'abort', // 'throw' (default) | 'abort' (signal only) | 'silent'
});
guard.record({ kind: 'tool', name: 'search', signature: JSON.stringify(args) });
```

Rule factories: `costCeiling`, `tokenCeiling`, `maxToolCalls`, `maxSteps`,
`maxDuration`, `spinLoop`, `errorLoop`, `contextBudget`. Each fires once. Records
`gen_ai.guard.*` events + `gen_ai.session.*` accumulators when given a `ctx`.

### Vercel AI SDK bridge

The primary AI SDK path is `autotelTelemetry()` from `autotel-genai/observer`.
Register it once and every `generateText` / `streamText` / `embed` /
`experimental_decide` call emits a live canonical `gen_ai.*` span tree with cost, streaming timing, nested tool
execution, and nested provider HTTP spans:

```typescript
import { registerTelemetry } from 'ai';
import { autotelTelemetry, subscribeAiTelemetry } from 'autotel-genai/observer';

registerTelemetry(autotelTelemetry());

const unsubscribe = subscribeAiTelemetry(); // fallback: zero-config ai:telemetry channel
```

`telemetry: { functionId }` is the agent name; without it the root is an unnamed
`invoke_agent` span (the model id is never used as the name). Both paths record
the GenAI metrics (durations, token histograms, usage counters) and set
`error.type` on failed spans.

Use `subscribeAiTelemetry()` when you cannot add a registration call. It emits
the same `invoke_agent > chat > execute_tool` tree with usage and cost, but not
the per-call streaming timing that only the lifecycle integration sees.

Both paths record `experimental_decide` as a `decide {model}` span with a
`gen_ai.evaluation.result` event per answer. Use `wrapDecisionModel` when one
model needs `booleanThresholds` or its own attributes. A wrapped model keeps one
span per call.

For `LegacyOpenTelemetry`/older versions, or to enrich spans another
integration already emitted, use the legacy bridge:

```typescript
import {
  autotelEnrich,
  mapAiSdkAttributes,
  recordAiSdkCost,
} from 'autotel-genai/ai-sdk';

const canonical = mapAiSdkAttributes(span.attributes); // ai.* → gen_ai.*
recordAiSdkCost(ctx, span.attributes); // sets gen_ai.usage.cost.usd
```

`autotelEnrich()` is for `@ai-sdk/otel`'s `enrichSpan` hook when you want
autotel provenance and `runtimeContext` fields on spans, but it cannot add
cost because the hook gets no usage/model payload.

### Agent governance: `autotel-genai/agent`

Identity, delegation, policy, and audit for agentic workflows (the former
`autotel-agent` package). Records `agent.*`/`delegation.*`/`tool.*`/`policy.*`
governance attributes plus canonical `gen_ai.*` when `ai` metadata is present.

A tool call runs in its own `execute_tool {name}` span: `withAgentToolCall` and
`defineAgentToolCall` start one rather than recording onto whatever span is
open, so two calls in the same parent each keep their own duration instead of
overwriting each other. Pass `options.ctx` to state where the call belongs and
keep the old placement. The wide event names each tool fact once, in snake_case
(`tool.input_hash`, `tool.output_hash`, `tool.call_id`, `tool.execution_ms`),
matching the span attributes. A denial from `recordHumanApproval` sets
`tool.status: 'blocked'`, because `tool.name` on the span no longer means the
tool ran.

```typescript
import { withScopedTool } from 'autotel-genai/agent';

await withScopedTool(
  {
    action: 'agent.refund.execute',
    agent: { id: 'refund-specialist' },
    tool: { name: 'stripe_refund_v3' },
    requiredScopes: ['refund:write'],
    delegation: { parentIdentity: 'usr_99824', scope: ['refund:write'] },
    policy: { decision: 'permit', policyId: 'refund-scope-v2' },
    ai: { model: 'gpt-4o', operation: 'execute_tool' },
  },
  { refundId: 're_123' },
  async () => stripe.refunds.create(req),
);
```

The plan-risk classifier and the sequence, shared-channel and honey-token detectors emit security
events with the outcome `detected`. Filter alerts on that value.

## Canonical attribute reference (don't deviate)

- Provider: `gen_ai.provider.name`: **not** the deprecated `gen_ai.system`.
- Tokens: `gen_ai.usage.input_tokens` / `output_tokens` / `reasoning.output_tokens`
  / `cache_read.input_tokens` / `cache_write.input_tokens`. **never**
  `prompt_tokens` / `completion_tokens` / `total_tokens`.
- Token metrics: per-operation histograms plus the
  `gen_ai.client.inference.usage.*` counters (`GEN_AI_USAGE_METRIC`), strictly
  positive counts only, `gen_ai.token.modality` `unknown` unless known.
- A tool result that reports a failure without throwing: `error.type`
  `_OTHER` and ERROR status (`recordGenAiErrorResult(ctx)` in `traceGenAI`).
- Message `role` only as the API supplied it; never default one.
- Finish reasons: `gen_ai.response.finish_reasons` (plural, string array).
- Cost (autotel extension): `gen_ai.usage.cost.usd`, or
  `gen_ai.usage.cost.unpriced_model` when no pricing entry matched.
- Other autotel extensions (clearly non-spec, namespaced under `gen_ai.*`):
  `gen_ai.guard.*` + `gen_ai.session.*` (guard), `gen_ai.response.time_to_finish`
  / `output_tokens_per_second` / `time_per_output_chunk` (streaming),
  `gen_ai.client.warnings` (event). `gen_ai.response.time_to_first_chunk` is spec.
- Providers: `mistral` (not `mistral_ai`), `ollama`, and the rest of the
  `GEN_AI_PROVIDER` enum.
- `gen_ai.request.top_k` is an int (`gen_ai.retrieval.top_k` on retrieval); `gen_ai.agent.id` is dropped on internal
  `invoke_agent`/`plan` spans (the spec requires it; `traceGenAI` handles
  this).

The `GEN_AI` / `GEN_AI_OPERATION` / `GEN_AI_PROVIDER` constants in
`autotel-genai/semconv` are the source of truth. Use them instead of string
literals.

## Readiness review

Whether an AI path's telemetry is enough to explain an incident (one span owner
per operation, trace shape under streaming and callbacks, failure classes,
context-pressure signals, content-capture modes, incident pattern → signal) is
in [`references/genai-readiness.md`](references/genai-readiness.md).

## Boundaries

- ✅ Always: canonical `gen_ai.*` names from `autotel-genai/semconv`; reuse core
  `trace()` / `TraceContext`; pass `genAiMetricViews()` to your MeterProvider.
- 🚫 Never: legacy `gen.ai.*`, `prompt_tokens`/`completion_tokens`/`total_tokens`,
  `gen_ai.system`, `gen_ai.cost.usd`; never add GenAI code back to core `autotel`.
