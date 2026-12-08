# example-genai-metrics

The app records no metrics. It emits `gen_ai.*` spans, and the collector turns
them into the canonical GenAI metrics with the `signal_to_metrics` connector.

That covers most of what a hosted AI observability product shows you: cost per
model, error rate, time to first token, token usage, tool usage. All of it from
spans you were already sending, on a stack you run yourself.

## Prerequisites

- Docker and Docker Compose
- pnpm

## Run it

```bash
cd apps/example-genai-metrics
docker compose up -d          # collector + Grafana LGTM
pnpm install
pnpm start                    # 40 agent conversations
```

Open [Grafana](http://localhost:3000) (admin / admin) and import
[`grafana-llm.json`](../../packages/autotel-mcp/src/resources/dashboards/grafana-llm.json).
Every panel fills from the derived metrics.

To query without the UI:

```bash
curl -sG http://localhost:9090/api/v1/query \
  --data-urlencode 'query=sum by (gen_ai_request_model) (gen_ai_client_cost_usd_total)'
```

A 40-conversation run produces roughly this:

| Metric                                                | Value                         |
| ----------------------------------------------------- | ----------------------------- |
| `gen_ai_client_cost_usd_total`                        | $0.24, claude 30x gpt-4o-mini |
| `gen_ai_client_inference_operation_input_tokens_sum`  | 59k                           |
| `gen_ai_client_inference_operation_output_tokens_sum` | 15k                           |
| `gen_ai_execute_tool_duration_seconds_count`          | ~12 per tool                  |
| p95 `gen_ai_client_inference_time_to_first_chunk`     | ~0.95s                        |
| error rate                                            | ~6%                           |

Stop everything:

```bash
docker compose down
```

## Why the app switches its own metrics off

`traceGenAI` records these instruments itself, so this example passes
`metrics: false` and lets the collector do the work. Run both and you double
count.

Pick the SDK when you own the code: the metrics carry `gen_ai.response.model`
and land whether or not a collector is in the path. Pick the collector when you
do not: another language, a vendor SDK, or any service emitting `gen_ai.*` spans
you cannot change.

## What the app emits

`traceGenAI` from `autotel-genai` writes the canonical attributes, and the
helpers fill in the rest when the call returns:

```typescript
recordGenAiUsage(ctx, model, { inputTokens, outputTokens });
recordStreamTiming(ctx, { timeToFirstChunk, timeToFinish });
```

`recordGenAiUsage` prices the call as well as recording the counts, so it writes
`gen_ai.usage.input_tokens`, `output_tokens` and `cost.usd` between them. Reach
for `recordLLMCost` separately only when you passed `recordCost: false` because
the provider returned a real figure and an estimate would be wrong.

That leaves these on the span, and the connector reads them:

| Span attribute                        | Becomes                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| duration of a `chat` span             | `gen_ai.client.inference.duration`                                 |
| duration of an `invoke_agent` span    | `gen_ai.invoke_agent.duration`                                     |
| duration of an `execute_tool` span    | `gen_ai.execute_tool.duration`, whose count is the tool call count |
| `gen_ai.usage.input_tokens`           | `gen_ai.client.inference.operation.input_tokens`                   |
| `gen_ai.usage.output_tokens`          | `gen_ai.client.inference.operation.output_tokens`                  |
| `gen_ai.usage.cost.usd`               | `gen_ai.client.cost.usd`                                           |
| `gen_ai.response.time_to_first_chunk` | `gen_ai.client.inference.time_to_first_chunk`                      |
| `error.type`                          | a label on the duration and token metrics                          |

## Details worth stealing

**One metric per operation family.** The spec gives inference, agents and
tools their own duration metrics, so each declaration matches on
`gen_ai.operation.name`. A span matches when any one of its conditions holds:

```yaml
- name: gen_ai.client.inference.duration
  conditions:
    - span.attributes["gen_ai.operation.name"] == "chat"
    - span.attributes["gen_ai.operation.name"] == "generate_content"
    - span.attributes["gen_ai.operation.name"] == "text_completion"
```

**Failed calls and tokens.** `traceGenAI` records the token histograms for
every inference, `0` when no usage came back. The connector cannot read a
missing attribute as `0`, so on this path a call that failed before reporting
usage has no token data point.

**Delta breaks Prometheus.** `signal_to_metrics` emits delta temporality and
Prometheus stores cumulative, so every write fails until you put
`deltatocumulative` in the metrics pipeline. The failures are silent from the
sending side: your collector reports a clean export while Grafana's collector
counts them in `otelcol_exporter_send_failed_metric_points_total`.

**Bucket boundaries match the SDK.** Every boundary list comes from
`GEN_AI_DURATION_BUCKETS_SECONDS`, `GEN_AI_AGENT_DURATION_BUCKETS_SECONDS` or
`GEN_AI_TOKEN_USAGE_BUCKETS` in `autotel-genai/metrics`, which hold the spec's
advice. A service emitting its own
histograms and one relying on the collector then land in the same buckets and
chart together. Truncate a list and they stop agreeing at the tail: drop the
token boundaries above `1048576` and a million-token context window falls into
the overflow bucket on one path but not the other.

**Unit suffixes change the metric name.** `unit: s` makes Prometheus store
`gen_ai_client_inference_duration_seconds_bucket`, not
`gen_ai_client_inference_duration_bucket`. The shipped dashboard matches both
with `{__name__=~"gen_ai_client_inference_duration(_seconds)?_bucket"}`, and
falls back to `gen_ai.client.operation.duration` and
`gen_ai.client.token.usage` for services on older conventions.

## What this does not give you

Cost, latency and tool usage are metrics. Whether the agent answered well is
not. Judging output quality needs a judge: another model scoring the
conversation, or a heuristic over the response. `autotel-genai` carries the
result once you have it, through `recordEvaluationResult` and the
`gen_ai.evaluation.*` attributes, so the score lands on the same trace as the
call it judges. Running the judge is your code.
