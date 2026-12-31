# autotel-kafka

## 1.0.24

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0

## 1.0.23

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0

## 1.0.22

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0

## 1.0.21

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0

## 1.0.20

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0

## 1.0.19

### Patch Changes

- Updated dependencies [681412f]
  - autotel@9.11.1

## 1.0.18

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0

## 1.0.17

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1

## 1.0.16

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 1.0.15

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0

## 1.0.14

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0

## 1.0.13

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2

## 1.0.12

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1

## 1.0.11

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0

## 1.0.10

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1

## 1.0.9

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0

## 1.0.8

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0

## 1.0.7

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2

## 1.0.6

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1

## 1.0.5

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0

## 1.0.4

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0

## 1.0.3

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0

## 1.0.2

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0

## 1.0.1

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0

## 1.0.0

### Major Changes

- 039f92c: Adopt OpenTelemetry JS SDK 3 and add state transitions.

  **SDK 3:** upgrade to Node.js 22.15+ and `@opentelemetry/api` 1.10.

  - Import `@opentelemetry/sdk-trace` in place of `sdk-trace-base`, `sdk-trace-node` and `sdk-trace-web`, and `@opentelemetry/api` in place of `api-logs`.
  - Use `TracerProvider` for the Basic, Node and Web providers, and `trace.setGlobalTracerProvider()` for `register()`.
  - Pass processors an options object: `new BatchSpanProcessor({ exporter })`.
  - Rename `SdkLogRecord` to `ReadWriteLogRecord`. `SpanAttributeValue` in `autotel-subscribers` is now `unknown`.
  - Send to Jaeger over OTLP.
  - `init()` reads `OTEL_BSP_*`, `OTEL_SPAN_*` and `OTEL_ATTRIBUTE_*`.

  **State transitions:**

  - **autotel:** `transition()` counts `autotel.state.transitions` after a persisted write, whatever the sampling decision. `init()` warns when another tracer provider holds the global, and sets `deployment.environment` and `deployment.environment.name` to one value, taken from `environment`, then either key in `OTEL_RESOURCE_ATTRIBUTES` or `resourceAttributes`, then `NODE_ENV`.
  - **autotel-subscribers:** `ArchitectureSnapshotSubscriber` adds aggregated `transitions`.
  - **autotel-mongoose:** prototype `watchTransitions()` records transitions from a change stream.
  - **autotel-mcp:** `get_state_transitions` and `get_entity_history` read them. `getMetricSeries` takes `groupBy`, the collector keeps metric temporality and start times, and Loki attribute filters reach structured metadata.

  `autotel-aws/durable` has an install command in its README.

### Patch Changes

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0

## 0.1.1

### Patch Changes

- Updated dependencies [8feeb23]
  - autotel@8.8.1

## 0.1.0

### Minor Changes

- 89cb674: `autotel`:

  - `createMemoryExporter()` records span links on `RecordedSpan.links`.
  - `traceConsumer` reads lag from the message's own partition, and `messaging.kafka.consumer_lag` counts the messages after the current one, matching `kafka-consumer-groups`.
  - `ordering.detectOutOfOrder` marks a message that arrived after a later one with `messaging.ordering.out_of_order`, and a skip ahead with `messaging.ordering.gap_count`. `ordering.detectDuplicates` tracks each consumer group on its own.
  - Producer and consumer spans add `messaging.destination.partition.id` and `messaging.kafka.offset`, and a failing handler sets `error.type` and calls `onError`.
  - `ConsumerConfig.onDLQ` is deprecated: call your own code after `ctx.recordDLQ()`.
  - `traceStep` records each step's position in its workflow as `workflow.step.index`, from 0 in run order.

  `autotel-aws`: `SQSConsumer.processMessages` runs each message under a CONSUMER span named `process <queue>` (it was `sqs.process`), linked to its producer, with `recordRetry`, `recordDLQ` and `recordReplay` on the handler's context. A failing message records its error on its span and stays on the queue for redelivery, the rest of the batch runs, and `processMessages` resolves with the number of messages that succeeded.

  New package `autotel-kafka`: the Kafka instrumentation from `autotel-plugins/kafka`, with the same API. Spans and metrics report the instrumentation scope `autotel-kafka`. `instrumentConsumerEvents` reads KafkaJS group, member, leader and partition-count payloads, records each event as a span when you give no `lifecycleSpan` (and requires one for `mode: 'events'`), and records `consumer.disconnect` as a lifecycle event. A `consumer.crash` records the error KafkaJS sends with it.

  `autotel-plugins`: `autotel-plugins/kafka` and the root entry's Kafka exports re-export `autotel-kafka` and are deprecated. Import from `autotel-kafka`. The package no longer depends on `@opentelemetry/instrumentation` or `@opentelemetry/semantic-conventions`.

  `autotel-subscribers`: the architecture snapshot records what each observed consumer did with its deliveries (`failed`, `retried`, `deadLettered`, `replayed` and the top ten `deadLetterReasons`), and a `workflows` map of each `traceWorkflow` run by end status and each step's failures, skips and compensations. The consumer join reads `messaging.destination.template` when a span sets it, so per-run topics count as one channel.

### Patch Changes

- Updated dependencies [89cb674]
  - autotel@8.8.0
