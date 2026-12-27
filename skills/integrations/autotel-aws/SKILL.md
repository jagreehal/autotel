---
name: autotel-aws
description: >
  Use this skill when instrumenting AWS with OpenTelemetry — Lambda handlers, durable functions, SDK v3 clients, S3, DynamoDB, SQS, SNS, Kinesis, Step Functions, and X-Ray, built on autotel.
---

# autotel-aws

Vendor-agnostic OpenTelemetry instrumentation for AWS. Works with any OTLP backend. Provides:

- Lambda handler wrapping with automatic cold-start detection, trigger-type detection, and distributed trace context extraction
- AWS SDK v3 auto-instrumentation (per-client, pre-built, or global)
- Service-specific semantic helpers following OTel semantic conventions: S3, DynamoDB, SQS, SNS, Kinesis, Step Functions
- Lambda durable functions: additions to AWS's OpenTelemetry plugin (`autotel-aws/durable`)
- X-Ray compatibility layer (propagator, ID generator)
- AWS resource detectors (EC2, ECS, EKS, Lambda)
- CloudWatch OTLP exporters with SigV4 signing (`autotel-aws/cloudwatch`)

## Setup

```bash
pnpm add autotel-aws autotel
# Add only the AWS SDK clients you actually use
pnpm add @aws-sdk/client-s3 @aws-sdk/client-dynamodb
```

Initialize at the top of your entry point (before any handlers or SDK usage):

```typescript
import { init } from 'autotel-aws';

await init({
  service: 'my-service',
  endpoint: process.env.OTLP_ENDPOINT,
  region: process.env.AWS_REGION,
});
```

`init` delegates to `autotel`'s `init()` and sets `cloud.provider: 'aws'` and `cloud.region` automatically.

## Configuration / Core Patterns

### Lambda handler instrumentation

**Simple wrap (no trace context access):**

```typescript
import { wrapHandler } from 'autotel-aws/lambda';

export const handler = wrapHandler(async (event, context) => {
  return { statusCode: 200, body: JSON.stringify({ ok: true }) };
});
```

Automatically sets: `faas.name`, `faas.version`, `faas.invocation.id`, `faas.coldstart`, `faas.trigger`, `cloud.provider`, `cloud.region`, `cloud.account.id`. An SQS, SNS or EventBridge event makes it a `CONSUMER` span with `messaging.*` attributes, in the producer's trace.

**With trace context access (`traceLambda`):**

```typescript
import { traceLambda } from 'autotel-aws/lambda';

export const handler = traceLambda((ctx) => async (event, lambdaContext) => {
  ctx.setAttribute('user.id', event.userId);
  const result = await processOrder(event);
  ctx.setAttribute('order.status', result.status);
  return { statusCode: 200 };
});
```

**LambdaInstrumentationConfig options:**

| Option                | Default | Description                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `captureResponse`     | `false` | Serialise response into `lambda.response` attribute (capped at 4 096 bytes)                                                                                                                                                                                                                                                                            |
| `extractTraceContext` | `true`  | Extract W3C / X-Ray trace context: API Gateway headers in any case, SQS/SNS message attributes, the SNS envelope in an SQS body, EventBridge `detail._traceContext`, `X-Amzn-Trace-Id` and SQS `AWSTraceHeader`. Pass `(event) => carrier` to read it from elsewhere (e.g. MCP `_meta` in the body); `undefined` falls back to the built-in extraction |
| `service`             | —       | Override service name                                                                                                                                                                                                                                                                                                                                  |

**Timeouts:** 500 ms before the Lambda timeout, a handler still running has its span ended as an error (`lambda.near_timeout: true`, `error.type: timeout`) and exported. Alert on `lambda.near_timeout`. Set the margin with `timeoutMargin` (ms), or `false` to turn it off. Applies to `wrapHandler`, `traceLambda` and `tracingMiddleware`.

**API or queue:** the wrapper waits for event subscribers before it returns. For an API with a caller waiting, pass `flushOnRootSpanEnd: false` to `init()`: the wait stops at about 2 seconds, and queued events go out during the next invocation of the same instance. Keep the default for queues, streams and schedules, where delivery matters more than latency.

### AWS SDK v3 instrumentation

Three approaches. Pick one:

**A. Instrument an existing client:**

```typescript
import { instrumentSDK } from 'autotel-aws/sdk';
import { S3Client } from '@aws-sdk/client-s3';

const s3 = instrumentSDK(new S3Client({ region: 'us-east-1' }));
// All s3.send() calls are now traced automatically
```

**B. Create a pre-instrumented client:**

```typescript
import { createTracedClient } from 'autotel-aws/sdk';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';

const dynamo = createTracedClient(DynamoDBClient, { region: 'us-east-1' });
```

**C. Global auto-instrumentation (call once at startup):**

```typescript
import { autoInstrumentAWS } from 'autotel-aws/sdk';

autoInstrumentAWS();

// All subsequently created clients are instrumented automatically
const s3 = new S3Client({});
```

Each SDK span records the resource the call touched under the OpenTelemetry AWS SDK conventions (`aws.s3.bucket`, `aws.dynamodb.table_names`, `messaging.destination.name`, `faas.invoked_name` and more), plus `aws.sdk.attempts` and `aws.sdk.total_retry_delay_ms`. Identifiers and counts only, never payloads. A custom service name renames the span and keeps these attributes.

It finds the SDK's base Client beside each installed `@aws-sdk/client-*`, which covers pnpm's isolated installs, and patches each Smithy copy it finds. A bundle that inlines the SDK keeps no `node_modules` to search, so use `instrumentSDK()` there. Disable with `disableAutoInstrumentAWS()`. Check status with `isAutoInstrumentEnabled()`.

### Service-specific semantic tracing helpers

All service helpers follow the same curried factory pattern:

```
traceXxx(config)(ctx => async (...args) => { ... })
```

**S3:**

```typescript
import { traceS3 } from 'autotel-aws/s3';

const getFile = traceS3({ operation: 'GetObject', bucket: 'my-bucket' })(
  (ctx) => async (key: string) => {
    ctx.setAttribute('aws.s3.key', key);
    return await s3.send(
      new GetObjectCommand({ Bucket: 'my-bucket', Key: key }),
    );
  },
);

await getFile('path/to/file.txt');
```

Auto-sets: `aws.s3.bucket`. Span name: `s3.GetObject`.

**DynamoDB:**

```typescript
import { traceDynamoDB } from 'autotel-aws/dynamodb';

const getUser = traceDynamoDB({ operation: 'GetItem', table: 'users' })(
  (ctx) => async (userId: string) => {
    ctx.setAttribute('db.statement', 'GetItem WHERE id = :id');
    const result = await dynamodb.send(
      new GetItemCommand({
        TableName: 'users',
        Key: { id: { S: userId } },
      }),
    );
    if (result.ConsumedCapacity?.CapacityUnits) {
      ctx.setAttribute(
        'aws.dynamodb.consumed_capacity',
        result.ConsumedCapacity.CapacityUnits,
      );
    }
    return result.Item;
  },
);
```

Auto-sets: `db.system.name` ('aws.dynamodb'), `db.operation.name`, `db.namespace`, `aws.dynamodb.table_names`. Span name: `dynamodb.GetItem`.

**SQS / SNS / Kinesis / Step Functions / EventBridge**. Follow the same `traceXxx({ operation, ... })` pattern via their respective subpaths (`autotel-aws/sqs`, `autotel-aws/sns`, etc.).

### Lambda durable functions

AWS's `@aws/durable-execution-sdk-js-otel` plugin emits the durable spans (workflow, invocation, operation, attempt). Register it with autotel's two additions:

```typescript
import { init } from 'autotel';
import { withDurableExecution } from '@aws/durable-execution-sdk-js';
import { createOtelPluginFactory } from '@aws/durable-execution-sdk-js-otel';
import { autotelContextExtractor, durableFlush } from 'autotel-aws/durable';

init({ service: 'orders' });

export const handler = withDurableExecution(workflow, {
  plugins: [
    createOtelPluginFactory({ contextExtractor: autotelContextExtractor }),
    durableFlush(),
  ],
});
```

- `durableFlush()` flushes autotel's events, spans, logs and metrics at the end of each invocation, before Lambda freezes the environment.
- Needs `@aws/durable-execution-sdk-js` 3 and plugin 2.1+: `plugins` takes factories, and `ExecutionOtelPlugin` / `InvocationOtelPlugin` are gone. `mode: 'invocation'` selects the invocation view.
- `autotelContextExtractor` keeps the trace from Lambda's X-Ray header and lets autotel's sampler decide. It also puts an execution started by `ctx.invoke(name, fn, withInvokeTraceContext(payload))` in the caller's trace.
- `durableExecutionContext(event)` gives a consumer of `Durable Execution Status Change` events the execution's trace (needs `lambda:GetDurableExecution`).

### X-Ray compatibility

```typescript
import { configureXRay } from 'autotel-aws/xray';

// Enable X-Ray propagator and ID generator before init()
configureXRay({ propagator: true, idGenerator: true });

await init({ service: 'my-service' });
```

### AWS resource detectors

```typescript
import { getAWSResourceDetectors } from 'autotel-aws';

// All four detectors by default; switch off the ones you don't need.
const resourceDetectors = await getAWSResourceDetectors({ ec2: false });
```

Install `@opentelemetry/resource-detector-aws` first. With `init()` from `autotel-aws`, pass the same switches as `autoDetectResources` (`true` for all four). In Lambda, use `{ ec2: false, ecs: false, eks: false }`.

### CloudWatch OTLP export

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

Traces need X-Ray's segment destination set to CloudWatch Logs: check with `aws xray get-trace-segment-destination`. The setting covers the whole account and region, so ask the user before changing it. The exporters warn once in the console when CloudWatch rejects an export.

## Common Mistakes

### HIGH: Calling init() after creating SDK clients

```typescript
// WRONG: SDK clients created before SDK is initialised
import { S3Client } from '@aws-sdk/client-s3';
const s3 = new S3Client({});
await init({ service: 'my-service' }); // too late
```

```typescript
// CORRECT: init() first, clients after
await init({ service: 'my-service' });
const s3 = instrumentSDK(new S3Client({}));
```

### HIGH: Using traceLambda but forgetting to call the inner handler

```typescript
// WRONG: factory must return an async function; the function is what gets invoked
export const handler = traceLambda((ctx) => {
  ctx.setAttribute('foo', 'bar'); // ctx.setAttribute called eagerly — wrong timing
  return { statusCode: 200 }; // returning a value, not a handler function
});
```

```typescript
// CORRECT: the factory returns the handler function
export const handler = traceLambda((ctx) => async (event, lambdaContext) => {
  ctx.setAttribute('foo', 'bar');
  return { statusCode: 200 };
});
```

### MEDIUM: Forgetting to await init() before the first invocation

Lambda cold start code runs synchronously before the handler. If `init()` is not awaited, the first invocation may execute before the SDK is ready.

```typescript
// WRONG (at module level, unawaited)
init({ service: 'my-service' }); // returns a Promise, not awaited
```

```typescript
// CORRECT: await at module level using top-level await, or guard the handler
await init({ service: 'my-service' });
export const handler = wrapHandler(async (event) => { ... });
```

### MEDIUM: Enabling captureResponse on large payloads

`captureResponse: true` serialises the full response to a span attribute. Payloads over 4 096 bytes are replaced with `lambda.response.truncated = true` and `lambda.response.size`, but the serialisation still happens. Avoid on high-throughput or large-payload handlers.

### HIGH: Using `new ExecutionOtelPlugin()` with SDK 3

Core SDK 3 takes plugin factories (`{ createPlugin }`), and plugin 2.x removed the classes. Use `createOtelPluginFactory()`, plus `durableFlush()` (order does not matter).

### MEDIUM: Tail sampling a durable execution

Each invocation of a resumed execution asks the sampler again. A tail-sampling preset decides per invocation and can keep only part of an execution; use a policy that decides by trace ID.

### MEDIUM: Using AWS's default extractor without active tracing

Lambda marks durable executions `Sampled=0` unless X-Ray active tracing is on, and AWS's default extractor follows that flag. Pass `contextExtractor: autotelContextExtractor` so autotel's sampler decides.

### MEDIUM: Using global autoInstrumentAWS() in tests

`autoInstrumentAWS()` patches the SDK globally and persists across test files. Always call `disableAutoInstrumentAWS()` in test teardown, or prefer `instrumentSDK()` / `createTracedClient()` for isolated instrumentation.

## Version

Targets autotel-aws. AWS SDK v3 peer deps: `@aws-sdk/client-*` ^3.1014.0 (all optional). Requires `autotel` as a direct dependency. See also: `autotel-backends` (vendor configs), `autotel-adapters` (HTTP framework adapters).
