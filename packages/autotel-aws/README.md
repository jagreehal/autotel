# autotel-aws

OpenTelemetry instrumentation for AWS services - ergonomic, vendor-agnostic observability.

> **AWS X-Ray SDK Deprecation Notice**: AWS X-Ray SDKs enter maintenance mode on February 25, 2026 and reach end of support on February 25, 2027. AWS recommends migrating to OpenTelemetry. This package provides an ergonomic migration path.

## Features

- **Lambda Handler Instrumentation** - Automatic tracing with cold start detection
- **AWS SDK v3 Auto-Instrumentation** - Global patching or per-client wrapping
- **Service-Specific Semantic Helpers** - S3, DynamoDB, SQS, SNS, Kinesis, Step Functions, EventBridge
- **SQS Producer/Consumer Classes** - Built-in trace context propagation
- **SNS Publisher Class** - Automatic context injection for distributed tracing
- **Kinesis Producer/Consumer Classes** - Stream processing with context propagation
- **Step Functions Executor/Worker** - State machine orchestration with distributed tracing
- **EventBridge Publisher** - Event-driven architecture tracing
- **Lambda Durable Functions** - One trace per durable execution, across every invocation and replay
- **X-Ray Compatibility** - Annotation/metadata helpers for X-Ray users
- **Middy Middleware** - Full span lifecycle management for Middy users
- **Lambda Layer** - Pre-built layer for easy deployment
- **Vendor Agnostic** - Works with any OTLP backend (X-Ray, Honeycomb, Datadog, etc.)
- **Tree-Shakeable** - Per-service entry points for minimal bundle size

## Installation

```bash
npm install autotel-aws autotel
# or
pnpm add autotel-aws autotel
```

> **Note:** `autotel` is the core tracing library that provides `init()`, `trace()`, and other foundational APIs. `autotel-aws` extends it with AWS-specific instrumentation.

## Quick Start

### Lambda Handler

```typescript
import { init } from 'autotel';
import { wrapHandler } from 'autotel-aws/lambda';

init({
  service: 'my-lambda',
  endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
});

export const handler = wrapHandler(async (event, context) => {
  // Your handler code - automatically traced, and telemetry is flushed
  // before Lambda freezes the sandbox (pass { flush: false } to opt out).
  return { statusCode: 200 };
});
```

### Timeouts

A handler still running 500 ms before the Lambda timeout has its span ended as an
error (`lambda.near_timeout: true`, `error.type: timeout`) and exported. The
handler carries on and can still return its result.

- `timeoutMargin` sets the margin in milliseconds; `false` turns it off. An
  invocation that starts with less than twice the margin left uses half of what is left.
- The timeout export runs with `flush: false` too.
- An invocation that a head sampler dropped gets its span at that point, without
  child spans. `NeverSampler` and `always_off` stay off.
- Child spans still open at that point are not part of the export.
- Lambda gives no warning before an out-of-memory kill, and a blocked event loop
  runs no timer, so neither produces a near-timeout span.

### API or queue?

The wrapper delivers telemetry before it returns, so a slow event subscriber adds
to the invocation's duration. Choose by who is waiting. `tracingMiddleware` always
caps the wait at about 2 seconds; for `wrapHandler` and `traceLambda` you decide:

| Workload                   | Setting                     | Behaviour                                                  |
| -------------------------- | --------------------------- | ---------------------------------------------------------- |
| Queues, streams, schedules | default                     | Waits for events to be delivered, up to the timeout margin |
| APIs with a caller waiting | `flushOnRootSpanEnd: false` | Waits about 2 seconds at most, then returns                |

```typescript
init({
  service: 'orders-api',
  flushOnRootSpanEnd: false,
});
```

With the cap, events still queued stay in memory and go out during the next
invocation of the same instance. If Lambda retires the instance first, they are
not sent.

### Trace Context From the Payload

`extractTraceContext` reads API Gateway headers (in any case), SQS/SNS message attributes, the SNS notification SQS delivers as the body when raw message delivery is off, EventBridge `detail._traceContext`, and X-Ray from `X-Amzn-Trace-Id` or SQS's `AWSTraceHeader` by default. W3C context wins over X-Ray. When the caller's W3C context travels in the payload, such as MCP's `params._meta`, pass a function that returns the carrier. Return `undefined` to fall back to the built-in extraction. Baggage flows into the invocation and downstream calls.

```typescript
import { wrapHandler } from 'autotel-aws/lambda';
import type { APIGatewayProxyEvent } from 'aws-lambda';

export const handler = wrapHandler(
  async (event: APIGatewayProxyEvent) => ({ statusCode: 200 }),
  {
    extractTraceContext: (event) =>
      event.body ? JSON.parse(event.body).params?._meta : undefined,
  },
);
```

`traceLambda` and the Middy `tracingMiddleware` accept the same option.

### Zero-Config Mode

```typescript
// IMPORTANT: Import this FIRST, before any AWS SDK imports
import 'autotel-aws/lambda/auto';

// Reads from OTEL_SERVICE_NAME, OTEL_EXPORTER_OTLP_ENDPOINT
export const handler = async (event, context) => {
  return { statusCode: 200 };
};
```

> **Note:** The auto-import must be at the top of your file to ensure instrumentation is set up before any AWS SDK clients are created.

### AWS Resource Detection

Install `@opentelemetry/resource-detector-aws` and set `autoDetectResources` to add EC2, ECS, EKS and Lambda attributes such as `faas.name` to your telemetry:

```typescript
import { init } from 'autotel-aws';

await init({
  service: 'my-lambda',
  autoDetectResources: { ec2: false, ecs: false, eks: false },
});
```

Pass `true` to run all four detectors. To call `init()` from `autotel`, pass `resourceDetectors: await getAWSResourceDetectors()`, which takes the same switches.

### AWS SDK Auto-Instrumentation

```typescript
import { autoInstrumentAWS } from 'autotel-aws/sdk';

// Call at the top level of your file - all SDK clients are automatically traced
autoInstrumentAWS();

// All subsequent clients are instrumented
const s3 = new S3Client({ region: 'us-east-1' });
const dynamodb = new DynamoDBClient({ region: 'us-east-1' });
```

`autoInstrumentAWS()` finds the SDK's base Client beside each installed `@aws-sdk/client-*`, so it works with npm, Yarn and pnpm's isolated installs, and patches each Smithy version your clients use. A bundle that inlines the SDK keeps no `node_modules` to search; use `instrumentSDK(client)` there.

### Per-Client Instrumentation

```typescript
import { instrumentSDK, createTracedClient } from 'autotel-aws/sdk';
import { S3Client } from '@aws-sdk/client-s3';

// Option A: Wrap existing client
const s3 = instrumentSDK(new S3Client({ region: 'us-east-1' }));

// Option B: Create pre-instrumented client
const s3 = createTracedClient(S3Client, { region: 'us-east-1' });
```

### What Each SDK Span Records

Every call gets `rpc.service`, `rpc.method`, `aws.request_id`, the HTTP status, and `aws.sdk.attempts` / `aws.sdk.total_retry_delay_ms`, which are set on failures too so a timeout after three retries reads as one. On top of that, each span records the resource the call touched, using the [OpenTelemetry AWS SDK conventions](https://opentelemetry.io/docs/specs/semconv/cloud-providers/aws-sdk/):

| Service                       | Attributes                                                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S3                            | `aws.s3.bucket`, `aws.s3.key`, `aws.s3.copy_source`, `aws.s3.upload_id`, `aws.s3.part_number`; for `DeleteObjects`, `aws.s3.delete.count` and `aws.s3.delete.error_count` (S3 reports per-key failures with a 200) |
| DynamoDB (and DocumentClient) | `db.system.name`, `db.operation.name`, `aws.dynamodb.table_names` (every table in batch and transact calls), `index_name`, `limit`, `projection`, `consistent_read`, `consumed_capacity`, `count`, `scanned_count` |
| SQS                           | `aws.sqs.queue.url`, `messaging.destination.name`, `messaging.message.id`, `messaging.batch.message_count`                                                                                                         |
| SNS                           | `aws.sns.topic.arn`, `messaging.destination.name`, `messaging.message.id`                                                                                                                                          |
| Kinesis                       | `aws.kinesis.stream_name`                                                                                                                                                                                          |
| Lambda                        | `faas.invoked_name`                                                                                                                                                                                                |
| Step Functions                | `aws.step_functions.state_machine.arn`, `aws.step_functions.activity.arn`                                                                                                                                          |
| EventBridge                   | `aws.eventbridge.event_bus`, `aws.eventbridge.failed_entry_count`                                                                                                                                                  |
| Secrets Manager               | `aws.secretsmanager.secret.arn`                                                                                                                                                                                    |

Only identifiers and counts are read. Item values, message bodies and object contents never reach a span.

## SQS Producer/Consumer

The producer injects trace context into each message's attributes. The
consumer runs each message under its own CONSUMER span, linked to the
producer's span, and hands your handler the `autotel/messaging` consumer
helpers:

```typescript
import { SQSProducer, SQSConsumer } from 'autotel-aws/sqs';
import { SQSClient } from '@aws-sdk/client-sqs';

const sqs = new SQSClient({ region: 'us-east-1' });
const queueUrl = 'https://sqs.us-east-1.amazonaws.com/123456789/orders';

const producer = new SQSProducer(sqs, { queueUrl });
await producer.send({ body: JSON.stringify({ orderId: '12345' }) });
await producer.sendBatch([
  { body: JSON.stringify({ orderId: '1' }) },
  { body: JSON.stringify({ orderId: '2' }) },
]);

const consumer = new SQSConsumer(sqs, { queueUrl });

// Deletes each message whose handler succeeds. A handler that throws marks
// its span as an error and leaves the message for SQS to redeliver; the rest
// of the batch still runs.
await consumer.processMessages(async (message, ctx) => {
  const attempt = Number(message.systemAttributes.ApproximateReceiveCount);
  try {
    await processOrder(JSON.parse(message.body));
  } catch (error) {
    if (attempt >= 3) {
      ctx.recordDLQ(error.message, 'orders-dlq', { attemptCount: attempt });
    } else {
      ctx.recordRetry(attempt, 3);
    }
    throw error;
  }
});

// Continuous polling until aborted
const controller = new AbortController();
void consumer.poll(async (message) => processOrder(JSON.parse(message.body)), {
  signal: controller.signal,
});
```

See [`apps/example-sqs-dlq`](../../apps/example-sqs-dlq) for a DLQ that
records why each message failed and links replays back to the failure.

## SNS Publisher

```typescript
import { SNSPublisher } from 'autotel-aws/sns';
import { SNSClient } from '@aws-sdk/client-sns';

const sns = new SNSClient({ region: 'us-east-1' });
const publisher = new SNSPublisher(sns, {
  topicArn: 'arn:aws:sns:us-east-1:123456789:my-topic',
});

// Single publish - trace context is automatically injected
await publisher.publish({
  message: JSON.stringify({ event: 'ORDER_COMPLETED' }),
  subject: 'Order Notification',
});

// Batch publish
await publisher.publishBatch([
  { message: JSON.stringify({ event: 'EVENT_1' }) },
  { message: JSON.stringify({ event: 'EVENT_2' }) },
  { message: JSON.stringify({ event: 'EVENT_3' }) },
]);
```

## Kinesis Producer/Consumer

Stream processing with automatic trace context propagation:

```typescript
import { KinesisProducer, KinesisConsumer } from 'autotel-aws/kinesis';
import { KinesisClient } from '@aws-sdk/client-kinesis';

const kinesis = new KinesisClient({ region: 'us-east-1' });

// Producer - injects trace context into record data
const producer = new KinesisProducer(kinesis, {
  streamName: 'my-stream',
});

await producer.putRecord({
  data: { orderId: '123', action: 'created' },
  partitionKey: 'order-123',
});

// Batch put
await producer.putRecords([
  { data: { id: '1' }, partitionKey: 'pk-1' },
  { data: { id: '2' }, partitionKey: 'pk-2' },
]);

// Consumer - extracts trace context from records
const consumer = new KinesisConsumer(kinesis, {
  streamName: 'my-stream',
});

const shardIterator = await consumer.getShardIterator(
  'shardId-000000000000',
  'TRIM_HORIZON',
);

await consumer.processRecords(shardIterator, async (record, ctx) => {
  ctx.setAttribute('order.id', record.orderId);
  await processRecord(record);
});
```

## Step Functions

Orchestrate workflows with distributed tracing across state machines:

```typescript
import {
  StepFunctionsExecutor,
  StepFunctionsActivityWorker,
} from 'autotel-aws/step-functions';
import { SFNClient } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({ region: 'us-east-1' });

// Executor - starts workflows with trace context injection
const executor = new StepFunctionsExecutor(sfn, {
  stateMachineArn:
    'arn:aws:states:us-east-1:123456789:stateMachine:OrderProcessor',
});

// Start async execution
const result = await executor.startExecution({
  input: { orderId: '123', items: ['item1', 'item2'] },
  name: 'order-123-execution',
});

// Start sync execution (Express workflows)
const syncResult = await executor.startSyncExecution({
  input: { orderId: '456' },
});

// Activity worker - processes tasks with trace context extraction
const worker = new StepFunctionsActivityWorker(sfn, {
  activityArn: 'arn:aws:states:us-east-1:123456789:activity:ProcessPayment',
  workerName: 'payment-worker-1',
});

await worker.poll(async (input, taskToken, ctx) => {
  ctx.setAttribute('payment.amount', input.amount);
  const result = await processPayment(input);
  return result;
});
```

### Lambda Invoked by Step Functions

```typescript
import {
  extractStepFunctionsContext,
  stripTraceContext,
} from 'autotel-aws/step-functions';
import { wrapHandler } from 'autotel-aws/lambda';

export const handler = wrapHandler(async (event) => {
  // Extract parent trace context from Step Functions input
  const parentContext = extractStepFunctionsContext(event);

  // Process without trace context fields
  const { orderId, items } = stripTraceContext(event);
  await processOrder(orderId, items);

  return { status: 'completed' };
});
```

## EventBridge

Event-driven architecture with trace context propagation:

```typescript
import { EventBridgePublisher } from 'autotel-aws/eventbridge';
import { EventBridgeClient } from '@aws-sdk/client-eventbridge';

const eventBridge = new EventBridgeClient({ region: 'us-east-1' });
const publisher = new EventBridgePublisher(eventBridge, {
  eventBusName: 'my-event-bus',
  source: 'com.myapp.orders',
});

// Single event - trace context injected into detail
await publisher.putEvent({
  detailType: 'OrderCreated',
  detail: { orderId: '123', customerId: 'abc' },
});

// Batch events
await publisher.putEvents([
  { detailType: 'OrderCreated', detail: { orderId: '1' } },
  { detailType: 'OrderCreated', detail: { orderId: '2' } },
  { detailType: 'OrderCreated', detail: { orderId: '3' } },
]);
```

### Lambda Invoked by EventBridge

```typescript
import { stripEventBridgeContext } from 'autotel-aws/eventbridge';
import { wrapHandler } from 'autotel-aws/lambda';

// wrapHandler joins the publisher's trace from the event detail
export const handler = wrapHandler(async (event) => {
  // Process without trace context fields
  const cleanDetail = stripEventBridgeContext(event.detail);
  await processEvent(cleanDetail);

  return { statusCode: 200 };
});
```

## Lambda Durable Functions

> **OpenTelemetry SDK 3:** AWS's plugin targets SDK 2 and runs beside autotel on SDK 3 with a single `@opentelemetry/api`. It needs `@aws/durable-execution-sdk-js` 3 and plugin 2.1 or later. Install it with npm's peer check off:
>
> ```bash
> npm install --legacy-peer-deps @aws/durable-execution-sdk-js@^3.0.0 @aws/durable-execution-sdk-js-otel@^2.1.0 \
>   @opentelemetry/api@1.10.0 @opentelemetry/core@2.12.0 @opentelemetry/sdk-trace-node@2.12.0
> ```

AWS's [OpenTelemetry plugins](https://docs.aws.amazon.com/durable-execution/) (`@aws/durable-execution-sdk-js-otel`) trace durable executions: a workflow span, an invocation span per Lambda invocation, and operation and attempt spans, all in one trace. `autotel-aws/durable` adds what they need when autotel owns the tracer provider:

```typescript
import { init } from 'autotel';
import { withDurableExecution } from '@aws/durable-execution-sdk-js';
import { createOtelPluginFactory } from '@aws/durable-execution-sdk-js-otel';
import { autotelContextExtractor, durableFlush } from 'autotel-aws/durable';

init({ service: 'orders' });

export const handler = withDurableExecution(
  async (event, ctx) => {
    const reserved = await ctx.step('reserve-inventory', () => reserve(event));
    await ctx.wait({ seconds: 300 });
    return ctx.step('charge', () => charge(reserved));
  },
  {
    plugins: [
      createOtelPluginFactory({ contextExtractor: autotelContextExtractor }),
      durableFlush(),
    ],
  },
);
```

- **`durableFlush()`** flushes autotel at the end of each invocation, before Lambda freezes the environment. It covers everything autotel holds: events, spans, logs and metrics. The SDK awaits the two plugins' end-of-invocation hooks together, so their order in `plugins` does not matter.
- **`autotelContextExtractor`** keeps the trace and parent from Lambda's X-Ray header and lets autotel's sampler decide. Lambda sends `Sampled=0` unless X-Ray active tracing is on.

**Function and workflow names.** Add `awsLambdaDetector` from `@opentelemetry/resource-detector-aws` to put `faas.name`, `faas.version`, `faas.instance` and `aws.log.group.names` on your spans. Set `workflowSpanName` to name the workflow span:

```typescript
import { awsLambdaDetector } from '@opentelemetry/resource-detector-aws';

init({ service: 'orders', resourceDetectors: [awsLambdaDetector] });

createOtelPluginFactory({
  contextExtractor: autotelContextExtractor,
  workflowSpanName: 'place-order',
});
```

Spans you create inside a step (`span()`, `trace()`, instrumented clients) nest under its attempt span. `createOtelPluginFactory({ mode: 'invocation', ... })` selects AWS's invocation view and works the same way. Register one view only: loading another through `DURABLE_EXECUTION_PLUGINS` as well fails validation.

**Sampling.** AWS's plugin installs its ID generator and sampler on autotel's tracer, so a durable execution keeps one trace across invocations. A resumed execution asks the sampler again in each invocation, so use a policy that decides by trace ID (the default, or `traceidratio`). A tail-sampling preset such as `sampling: 'production'` decides per invocation and can keep only part of an execution.

**Chained invokes.** An execution started by `ctx.invoke()` has its own trace. Wrap the payload, and with `autotelContextExtractor` on the target, it joins the caller's trace:

```typescript
import { withInvokeTraceContext } from 'autotel-aws/durable';

await ctx.invoke(
  'validate-customer',
  'arn:aws:lambda:eu-north-1:123456789012:function:customer-service:1',
  withInvokeTraceContext({ customerId }),
);
```

A plain Lambda target joins it with `wrapHandler(fn, { extractTraceContext: (e) => e._traceContext })`. The field is the one Step Functions uses, so `stripTraceContext` from `autotel-aws/step-functions` removes it.

**Status-change consumers.** The `Durable Execution Status Change` event names the execution but not its trace. `durableExecutionContext(event)` reads the trace Lambda stored with it (`lambda:GetDurableExecution` on the consumer's role), so the consumer's spans join the execution's:

```typescript
import { context } from '@opentelemetry/api';
import { wrapHandler } from 'autotel-aws/lambda';
import {
  durableExecutionContext,
  isDurableExecutionStatusChange,
} from 'autotel-aws/durable';

const traced = wrapHandler(async (event) => notify(event.detail));

export const handler = async (event, lambdaContext) =>
  isDurableExecutionStatusChange(event)
    ? context.with(await durableExecutionContext(event), () =>
        traced(event, lambdaContext),
      )
    : traced(event, lambdaContext);
```

## Middy Middleware

Full span lifecycle management for Middy users:

```typescript
import middy from '@middy/core';
import { tracingMiddleware } from 'autotel-aws/lambda';

const baseHandler = async (event, context) => {
  return { statusCode: 200 };
};

export const handler = middy(baseHandler).use(
  tracingMiddleware({ captureResponse: true }),
);
```

## Service-Specific Semantic Helpers

```typescript
import { traceS3 } from 'autotel-aws/s3';
import { traceDynamoDB } from 'autotel-aws/dynamodb';
import { traceKinesis } from 'autotel-aws/kinesis';
import { traceStepFunction } from 'autotel-aws/step-functions';
import { traceEventBridge } from 'autotel-aws/eventbridge';

// S3 operations with semantic attributes
export const uploadFile = traceS3({
  bucket: 'my-bucket',
  operation: 'PutObject',
})(ctx => async (key: string, body: Buffer) => {
  ctx.setAttribute('s3.key', key);
  return await s3.send(new PutObjectCommand({ Bucket: 'my-bucket', Key: key, Body: body }));
});

// DynamoDB operations with semantic attributes
export const getUser = traceDynamoDB({
  table: 'users',
  operation: 'GetItem',
})(ctx => async (userId: string) => {
  return await dynamodb.send(new GetItemCommand({
    TableName: 'users',
    Key: { id: { S: userId } }
  }));
});

// Kinesis with semantic attributes
export const publishEvent = traceKinesis({
  streamName: 'events',
  operation: 'PutRecord',
})(ctx => async (event: Event) => {
  ctx.setAttribute('event.type', event.type);
  return await kinesis.send(new PutRecordCommand({...}));
});
```

## CloudWatch native OTLP endpoints

As of late 2025 / early 2026, CloudWatch accepts OTLP/HTTP directly. No collector required. Three SigV4-authed endpoints:

| Signal  | Endpoint                                               | Lands in                                         |
| ------- | ------------------------------------------------------ | ------------------------------------------------ |
| Traces  | `https://xray.<region>.amazonaws.com/v1/traces`        | X-Ray + Application Signals + Transaction Search |
| Logs    | `https://logs.<region>.amazonaws.com/v1/logs`          | CloudWatch Logs (Logs Insights / LiveTail)       |
| Metrics | `https://monitoring.<region>.amazonaws.com/v1/metrics` | CloudWatch Metrics (PromQL-queryable)            |

`autotel-aws/cloudwatch` ships SpanExporter / LogRecordExporter / PushMetricExporter implementations that serialize OTLP/JSON, sign with SigV4, and POST via `globalThis.fetch`. Usable directly from a Lambda or any Node 24+ runtime, no sidecar.

### Enable Transaction Search once per account and region

Point X-Ray's trace segment destination at CloudWatch Logs before you export traces. The setting covers storage and billing for all traces in the account and region, so agree it with the teams who use X-Ray there. First give CloudWatch Logs a resource policy that lets `xray.amazonaws.com` write to `aws/spans` and `/aws/application-signals/data`, as the [AWS guide](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Enable-TransactionSearch.html) shows.

```bash
aws xray get-trace-segment-destination   # expect "CloudWatchLogs"
aws xray update-trace-segment-destination --destination CloudWatchLogs
```

The exporters warn once in the console when CloudWatch rejects an export.

### Install the optional peers

```bash
pnpm add autotel-aws autotel \
  @smithy/signature-v4 @aws-crypto/sha256-js \
  @aws-sdk/credential-providers \
  @opentelemetry/sdk-trace \
  @opentelemetry/sdk-logs \
  @opentelemetry/sdk-metrics \
  @opentelemetry/otlp-transformer
```

Only the peers you actually use are needed (e.g. drop `sdk-logs` / `sdk-metrics` if you only export traces).

### Traces

```typescript
import { init } from 'autotel';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import { CloudWatchTraceExporter } from 'autotel-aws/cloudwatch';

init({
  service: 'my-service',
  spanProcessors: [
    new BatchSpanProcessor({
      exporter: new CloudWatchTraceExporter({ region: 'eu-west-1' }),
    }),
  ],
});
```

In Lambda, call `provider.forceFlush()` before the handler returns, or use `SimpleSpanProcessor` for synchronous export. Otherwise the runtime freezes the process before the batch ships.

### Logs

The logs exporter needs an existing CloudWatch log group + stream. In Lambda the runtime provisions both and exposes them as `AWS_LAMBDA_LOG_GROUP_NAME` / `AWS_LAMBDA_LOG_STREAM_NAME` (read by default).

```typescript
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from '@opentelemetry/sdk-logs';
import { CloudWatchLogExporter } from 'autotel-aws/cloudwatch';

const provider = new LoggerProvider({
  processors: [
    new BatchLogRecordProcessor({ exporter: new CloudWatchLogExporter() }),
  ],
});
```

### Metrics

```typescript
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { CloudWatchMetricExporter } from 'autotel-aws/cloudwatch';

const provider = new MeterProvider({
  readers: [
    new PeriodicExportingMetricReader({
      exporter: new CloudWatchMetricExporter({ region: 'eu-west-1' }),
      exportIntervalMillis: 60_000,
    }),
  ],
});
```

### Direct vs ADOT collector layer

You have two integration paths:

|                 | In-process (`autotel-aws/cloudwatch`)   | ADOT Lambda extension layer |
| --------------- | --------------------------------------- | --------------------------- |
| Sidecar         | None                                    | Yes (extension layer)       |
| Export latency  | In the billed handler time              | Outside billed time         |
| Cold start cost | Bundle size + SigV4 init                | Layer init                  |
| Best for        | Low-volume functions, custom transports | Higher-throughput functions |

Pick one. Running both ships duplicate spans.

### ADOT collector config (SigV4)

If you prefer the ADOT Lambda extension layer, configure the collector with
`sigv4auth` and signal-specific endpoints:

```yaml
extensions:
  sigv4auth:
    region: us-west-2
    service: xray

receivers:
  otlp:
    protocols:
      http:

exporters:
  otlphttp/traces:
    endpoint: https://xray.us-west-2.amazonaws.com/v1/traces
    auth:
      authenticator: sigv4auth

service:
  extensions: [sigv4auth]
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [otlphttp/traces]
```

For logs/metrics use the same pattern with:

- logs endpoint `https://logs.<region>.amazonaws.com/v1/logs`, service `logs`
- metrics endpoint `https://monitoring.<region>.amazonaws.com/v1/metrics`, service `monitoring`

### Production checklist

- Set `AWS_REGION` explicitly and keep endpoint region + signer region aligned.
- Grant IAM permissions for every signal you export (X-Ray, Logs, Metrics).
- For logs endpoint, ensure log group + stream exist (`CloudWatchLogExporter` can read Lambda defaults).
- Flush before Lambda return (or use ADOT mode) so buffered spans/logs/metrics are not dropped on freeze.
- Monitor 4xx/429 responses and tune batch size / export interval to stay within quotas.
- Choose one export path per signal (direct exporters or ADOT collector), not both.
- Keep payload sizes within endpoint limits and use gzip where appropriate.
- Keep runtime clocks in sync (timestamp windows are enforced).

### Limits to remember

- **Traces**: 5 MB / request, 10 000 spans / batch, 200 KB / span, timestamps within `[-14d, +2h]`.
- **Logs**: 1 MB / request (20 MB in some regions for LLO-backed events). 1 MB / log event before truncation.
- **Metrics**: 500 TPS / account, 150 labels / datapoint, 1 MB / request, 1 000 datapoints / request.

### Payload format note

`autotel-aws/cloudwatch` currently sends OTLP over HTTP using JSON payloads. CloudWatch endpoints also accept protobuf payloads, but protobuf transport is not currently wired in these exporters.

Full details: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch-OTLPEndpoint.html

## X-Ray Annotations

For users sending traces to AWS X-Ray, annotations are indexed for filtering:

```typescript
import { setXRayAnnotation, setXRayMetadata } from 'autotel-aws/xray';

export const handler = wrapHandler(async (event, context) => {
  // Indexed in X-Ray (for filtering)
  setXRayAnnotation('user.id', event.userId);
  setXRayAnnotation('order.status', 'completed');

  // Not indexed (for detailed data)
  setXRayMetadata('request.payload', event);

  return { statusCode: 200 };
});
```

## Lambda Layer

Build and deploy a Lambda Layer with autotel-aws and all dependencies:

```bash
# Build the layer
pnpm --filter autotel-aws build:layer

# Deploy with AWS CLI
aws lambda publish-layer-version \
  --layer-name autotel-aws \
  --zip-file fileb://dist/layer/autotel-aws-layer.zip \
  --compatible-runtimes nodejs24.x \
  --compatible-architectures x86_64 arm64
```

Then attach the layer to your Lambda function and import as normal:

```typescript
import { init } from 'autotel';
import { wrapHandler } from 'autotel-aws/lambda';

init({ service: 'my-service' });

export const handler = wrapHandler(async (event) => {
  return { statusCode: 200 };
});
```

---

## Migration from AWS X-Ray SDK

### Why Migrate?

- X-Ray SDKs enter **maintenance mode** on February 25, 2026
- X-Ray SDKs reach **end of support** on February 25, 2027
- OpenTelemetry is AWS's recommended observability standard
- Vendor-agnostic: same instrumentation works with X-Ray, Honeycomb, Datadog, etc.

### Before (X-Ray SDK)

```typescript
import AWSXRay from 'aws-xray-sdk';

AWSXRay.config([AWSXRay.plugins.EC2Plugin]);
const s3 = AWSXRay.captureAWSv3Client(new S3Client({}));

export const handler = async (event, context) => {
  const segment = AWSXRay.getSegment();
  segment.addAnnotation('userId', event.userId);

  await s3.send(new GetObjectCommand({ Bucket: 'x', Key: 'y' }));
  return { statusCode: 200 };
};
```

### After (autotel-aws)

```typescript
import { init } from 'autotel';
import { wrapHandler, setXRayAnnotation } from 'autotel-aws/lambda';
import { instrumentSDK } from 'autotel-aws/sdk';

init({ service: 'my-service' });
const s3 = instrumentSDK(new S3Client({}));

export const handler = wrapHandler(async (event, context) => {
  setXRayAnnotation('userId', event.userId);

  await s3.send(new GetObjectCommand({ Bucket: 'x', Key: 'y' }));
  return { statusCode: 200 };
});
```

### Key Migration Points

| X-Ray SDK                              | autotel-aws                                      | Notes                                   |
| -------------------------------------- | ------------------------------------------------ | --------------------------------------- |
| `AWSXRay.captureAWSv3Client(client)`   | `instrumentSDK(client)` or `autoInstrumentAWS()` | Global auto-instrumentation available   |
| `AWSXRay.getSegment().addAnnotation()` | `setXRayAnnotation()`                            | Same X-Ray filtering capability         |
| `AWSXRay.getSegment().addMetadata()`   | `setXRayMetadata()`                              | Same X-Ray metadata storage             |
| `new AWSXRay.Segment()`                | `trace('name', ...)` or `wrapHandler()`          | Automatic span management               |
| X-Ray daemon                           | Any OTLP collector                               | X-Ray, CloudWatch Agent, or third-party |

### Environment Variables

```bash
# For X-Ray via CloudWatch Agent or ADOT Collector
OTEL_SERVICE_NAME=my-service
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318

# For Honeycomb
OTEL_SERVICE_NAME=my-service
OTEL_EXPORTER_OTLP_ENDPOINT=https://api.honeycomb.io
OTEL_EXPORTER_OTLP_HEADERS=x-honeycomb-team=YOUR_API_KEY

# For Datadog
OTEL_SERVICE_NAME=my-service
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
DD_API_KEY=YOUR_API_KEY
```

---

## API Reference

### Entry Points

| Import                       | Description                                      |
| ---------------------------- | ------------------------------------------------ |
| `autotel-aws/lambda`         | Lambda handler wrappers + Middy middleware       |
| `autotel-aws/lambda/auto`    | Zero-config Lambda auto-init                     |
| `autotel-aws/sdk`            | AWS SDK v3 instrumentation                       |
| `autotel-aws/s3`             | S3 semantic helpers                              |
| `autotel-aws/dynamodb`       | DynamoDB semantic helpers                        |
| `autotel-aws/sqs`            | SQS helpers + Producer/Consumer                  |
| `autotel-aws/sns`            | SNS helpers + Publisher                          |
| `autotel-aws/kinesis`        | Kinesis helpers + Producer/Consumer              |
| `autotel-aws/step-functions` | Step Functions Executor/Worker + context helpers |
| `autotel-aws/eventbridge`    | EventBridge Publisher + context helpers          |
| `autotel-aws/durable`        | Additions to AWS's durable functions OTel plugin |
| `autotel-aws/xray`           | X-Ray annotation/metadata helpers                |
| `autotel-aws/testing`        | Test utilities for Lambda                        |
| `autotel-aws/attributes`     | Semantic attribute builders                      |

### Semantic Attributes

All instrumentation follows [OpenTelemetry AWS Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/cloud-providers/aws-sdk/):

**Lambda:**

- `faas.name`, `faas.version`, `faas.invocation.id`
- `faas.coldstart`, `faas.trigger`
- `cloud.provider`, `cloud.region`, `cloud.account.id`
- An SQS, SNS or EventBridge event makes the invocation a `CONSUMER` span with `messaging.*` attributes. A batch joins the trace of its first message.

**AWS SDK:**

- `rpc.system.name` (aws-api), `rpc.service`, `rpc.method`
- `aws.request_id`, `http.response.status_code`

**Messaging (SQS/SNS/Kinesis):**

- `messaging.system`, `messaging.destination.name`
- `messaging.operation.type`, `messaging.message.id`
- `messaging.batch.message_count` (for batch operations)

**Database (DynamoDB):**

- `db.system.name`, `db.operation.name`, `db.namespace`
- `aws.dynamodb.table_names`

**Step Functions:**

- `aws.stepfunctions.state_machine_arn`
- `aws.stepfunctions.execution_arn`
- `aws.stepfunctions.activity_arn`

**EventBridge:**

- `aws.eventbridge.event_bus`
- `aws.eventbridge.source`
- `aws.eventbridge.detail_type`

## Testing

Integration tests require LocalStack:

```bash
# Start LocalStack
docker run -d -p 4566:4566 localstack/localstack

# Run integration tests
LOCALSTACK_ENDPOINT=http://localhost:4566 pnpm test:integration
```

## License

Apache-2.0
