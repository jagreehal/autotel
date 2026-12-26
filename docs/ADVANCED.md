# Advanced Features (v2.25.4+)

Features for power users.

## Deterministic Trace IDs

Generate consistent trace IDs from seeds for correlation with external systems:

```typescript
import { createDeterministicTraceId } from 'autotel/trace-helpers';

// Generate trace ID from external request ID
const requestId = req.headers['x-request-id'];
const traceId = await createDeterministicTraceId(requestId);

// Use for correlation in support tickets, external systems, etc.
console.log(`View traces: https://your-backend.com/traces/${traceId}`);
```

**Implementation:** Uses SHA-256 hashing to generate consistent 128-bit trace IDs. Works in Node.js and edge runtimes (via crypto.subtle).

**Use cases:**

- Correlate external request IDs with OTel traces
- Link support tickets to trace data
- Associate business entities (orders, sessions) with observability data

## Metadata Flattening

Flatten nested objects into dot-notation span attributes:

```typescript
import { flattenMetadata } from 'autotel/trace-helpers';
import { trace, withTracing } from 'autotel';

export const processOrder = withTracing({})((ctx) => async (order: Order) => {
  const metadata = flattenMetadata({
    user: { id: order.userId, tier: 'premium' },
    payment: { method: 'card', processor: 'stripe' },
    items: order.items.length,
  });

  ctx.setAttributes(metadata);
  // Results in: metadata.user.id, metadata.user.tier, metadata.payment.method, etc.
});
```

**Features:**

- Descends into nested objects and `Map`s alike, giving dot-notation keys
- Reads a `Set` as the array it carries
- Auto-serializes remaining non-string values to JSON
- Filters out null/undefined values
- Handles circular references (→ `<circular-reference>`)
- Customizable prefix (default: `'metadata'`)

## Isolated Tracer Provider

For library authors who want to use Autotel without interfering with the application's global OTel setup:

```typescript
import { TracerProvider } from '@opentelemetry/sdk-trace';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { setAutotelTracerProvider } from 'autotel/tracer-provider';

// Create isolated provider (don't call provider.register())
const exporter = new OTLPTraceExporter({
  url: 'https://your-backend.com/v1/traces',
});
const provider = new TracerProvider({
  spanProcessors: [new BatchSpanProcessor({ exporter })],
});

// Set as Autotel's provider (isolated from global OTel)
setAutotelTracerProvider(provider);

// Now all trace(), span(), instrument() calls use this provider
```

**Important limitations:**

- Isolates span processing and export only
- OpenTelemetry context (trace IDs, parent spans) is still shared globally
- Spans from isolated provider may inherit context from global spans
- The provider's own sampler decides. Wrap it in `keepMarkedSpans(sampler)` from `autotel` so spans that report a failure of a dropped operation, such as a Lambda timeout, are kept. A sampler that is always off stays off

**Use cases:**

- Library code with embedded Autotel
- SDKs that need observability without forcing users to configure OTel
- Separate span processing for different subsystems
- Testing with isolated trace collection

## Semantic Convention Helpers

Pre-configured trace helpers following OpenTelemetry semantic conventions:

```typescript
import { traceDB, traceHTTP, traceMessaging } from 'autotel/semantic-helpers';
import { traceGenAI, recordGenAiUsage } from 'autotel-genai/trace';

// LLM operations (Gen AI semantic conventions) — live in autotel-genai
export const generateText = traceGenAI({
  model: 'gpt-4-turbo',
  operation: 'chat',
  provider: 'openai',
})((ctx) => async (prompt: string) => {
  const response = await openai.chat.completions.create({/* ... */});
  // Records gen_ai.usage.input_tokens / gen_ai.usage.output_tokens
  recordGenAiUsage(ctx, 'gpt-4-turbo', {
    inputTokens: response.usage.prompt_tokens,
    outputTokens: response.usage.completion_tokens,
  });
  return response.choices[0].message.content;
});

// Database operations (DB semantic conventions)
export const getUser = traceDB({
  system: 'postgresql',
  operation: 'SELECT',
  database: 'app_db',
  collection: 'users',
  querySummary: 'SELECT users',
})((ctx) => async (userId: string) => {
  return await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
});

// HTTP client operations (HTTP semantic conventions)
export const fetchUser = traceHTTP({
  method: 'GET',
  urlTemplate: '/users/{id}',
})((ctx) => async (userId: string) => {
  const url = `https://api.example.com/users/${userId}`;
  ctx.setAttribute('url.full', url);
  const response = await fetch(url);
  ctx.setAttribute('http.response.status_code', response.status);
  return response.json();
});

// Messaging operations (Messaging semantic conventions)
export const publishEvent = traceMessaging({
  system: 'kafka',
  operation: 'publish',
  destination: 'user-events',
})((ctx) => async (event: Event) => {
  await producer.send({ topic: 'user-events', messages: [event] });
  ctx.setAttribute('messaging.message.id', event.id);
});
```

**Benefits:**

- Automatic semantic attributes following OTel specs
- Stable low-cardinality span names and correct client/producer/consumer kinds
- Direct `traceDB(config, fn)` / `traceHTTP(config, fn)` forms when context is not needed
- Type-safe configuration interfaces
- Reduces boilerplate by 60-70%
- Links to official OTel semantic convention docs in JSDoc

**Available helpers:**

- `traceGenAI()` (from `autotel-genai/trace`) - Gen AI operations (chat, completion, embedding)
- `traceDB()` - Database operations (SQL, NoSQL, Redis)
- `traceHTTP()` - HTTP client requests
- `traceMessaging()` - Queue/messaging operations (Kafka, RabbitMQ, SQS)

## Event-Driven Observability

Instrument message-based systems with `traceProducer` and `traceConsumer` helpers:

```typescript
import { traceProducer, traceConsumer } from 'autotel/messaging';

// Producer - auto-sets SpanKind.PRODUCER and semantic attributes
export const publishEvent = traceProducer({
  system: 'kafka', // kafka | sqs | rabbitmq | custom
  destination: 'user-events',
  messageIdFrom: (args) => args[0].id, // Extract message ID
})((ctx) => async (event: Event) => {
  const headers = ctx.getTraceHeaders(); // W3C traceparent/tracestate
  await producer.send({
    topic: 'user-events',
    messages: [{ value: event, headers }],
  });
});

// Consumer - auto-sets SpanKind.CONSUMER, extracts links from headers
export const processEvent = traceConsumer({
  system: 'kafka',
  destination: 'user-events',
  consumerGroup: 'event-processor',
  headersFrom: (msg) => msg.headers, // Extract trace headers
  batchMode: true, // For batch consumers
})((ctx) => async (messages) => {
  // Links to producer spans automatically created
  for (const msg of messages) await process(msg);
});
```

For **KafkaJS `eachBatch`**, use `withBatchConsumer` from `autotel-kafka` for batch-level and optional per-message spans with trace continuation from headers (see the [autotel-kafka README](../packages/autotel-kafka/README.md#batch-consumer)).

**Key implementation details:**

- Uses `SpanKind.PRODUCER` / `SpanKind.CONSUMER` for proper trace visualization
- `ctx.getTraceHeaders()` returns `{ traceparent, tracestate? }` for header injection
- `ctx.recordDLQ(reason, dlqName?, { reasonCategory, attemptCount, originalError })` records why a message went to the dead-letter queue; `ctx.recordReplay({ originalDLQSpanContext, dlqDwellTimeMs, replayAttempt })` links a replayed message to the attempt that dead-lettered it ([SQS example](../apps/example-sqs-dlq))
- Supports lag metrics via `lagMetrics.getCurrentOffset` / `getEndOffset(msg)`; `getEndOffset` receives the message, so it can return the end offset of that message's partition
- `ordering` flags out-of-order events per key (`detectOutOfOrder`) and redeliveries per consumer group (`detectDuplicates`) ([Kafka example](../apps/example-kafka))
- Automatic semantic attributes: `messaging.system`, `messaging.destination.name`, `messaging.destination.partition.id`, `messaging.kafka.offset`, `error.type` on failure, `messaging.operation.type`, `messaging.consumer.group.name`

## Experiments and Cohorts

An experiment needs a guess and a way to check it. Instrumentation is already
the check. `experiment()` records the guess, so the two groups you want to
compare come out of the telemetry instead of being reconstructed from deploy
timestamps:

```typescript
import { experiment, trace } from 'autotel';

export const checkout = trace('checkout', async () => {
  experiment({
    name: 'checkout-cache',
    variant: useCache ? 'cached' : 'direct',
    expect: 'cached should cut p95 by 200ms',
  });

  return processCheckout();
});
```

The call stamps `experiment.name`, `experiment.variant` and
`experiment.expectation` on the active span, and writes the first two to
baggage, so child spans started afterwards and the services this request goes on
to reach carry the same answer. Bare keys need
`init({ baggage: { keys: ['experiment.name', 'experiment.variant'] } })`;
`baggage: true` prefixes them.

An experiment covers a request, not one function inside it. Call `experiment()`
at any depth in a traced body: it reads the ambient span, and does nothing when
no trace is running. The expectation travels with the result, so a reader a
month later sees the claim next to what happened.

### Bucket numbers before you compare them

`compareCohorts` skips fields whose values never repeat, and a raw duration is
such a field. `bucket()` turns one into a label a cohort can be named by:

```typescript
import { bucket } from 'autotel/analysis';

log.set({
  'payload.size_bucket': bucket(size, [1024, 65_536]),
  // '<1024' | '1024-65536' | '>=65536'
});
```

Boundaries are sorted, so an unordered list still produces the ranges you meant.
A non-finite value and an empty boundary list both give `'unknown'`. Filing a
NaN duration under the slowest bucket would invent a cohort that never ran.

Devtools reads these attributes back: its Compare view lists the experiments in
the store, offers the arms of the one you pick, and ranks what separates them.
See [tools/devtools](https://autotel.dev/tools/devtools/#compare-two-cohorts).

## Keeping a Trace the Sampler Would Drop

Two escape hatches, and the difference between them is who decides.

`forceKeep()` decides in code. Reach for it where a trace is worth more than the
sampling budget: a payment, an audit-relevant action, a request you are
debugging now.

```typescript
import { forceKeep, trace } from 'autotel';

export const capture = trace('payment.capture', async () => {
  forceKeep();
  return psp.capture(order);
});
```

The tail sampler writes its verdict once the body has returned, which is after
any `forceKeep()` inside it. A forced span is marked as claimed, and the wrapper
leaves a claimed span alone, so the verdict cannot overwrite the override.

`autotel.debug` baggage decides at the edge, with nothing deployed. Baggage is a
wire format, so it follows the request into every service behind the first one:

```bash
curl -H 'baggage: autotel.debug=1' https://api.example.com/orders
```

Set it at a gateway, from a feature flag, or by hand. Any value other than an
empty string or `0` turns it on. `AUTOTEL_DEBUG_BAGGAGE_KEY` is exported for
callers who would rather not spell the key.

## Safe Baggage Propagation

Type-safe baggage schemas with built-in guardrails for cross-service context:

```typescript
import {
  createSafeBaggageSchema,
  BusinessBaggage,
} from 'autotel/business-baggage';

// Pre-built schema for common fields
BusinessBaggage.set(ctx, {
  tenantId: 'acme',
  userId: 'user-123',
  priority: 'high',
});
const { tenantId, priority } = BusinessBaggage.get(ctx);

// Custom schema with validation and guardrails
const OrderBaggage = createSafeBaggageSchema(
  {
    orderId: { type: 'string', maxLength: 36 },
    customerId: { type: 'string', hash: true }, // Auto-hash for privacy
    tier: { type: 'enum', values: ['free', 'pro', 'enterprise'] as const },
  },
  {
    prefix: 'order', // Keys: order.orderId, order.tier
    redactPII: true, // Auto-redact email/phone/SSN patterns
    hashHighCardinality: true, // Hash UUIDs/timestamps
  },
);
```

**Guardrails:**

- **Where writes go**: inside a trace (`trace.run`, `trace()`, `span()`, `@Trace()`), a write lasts for the rest of the request and goes out on every outgoing call. Inside another OpenTelemetry scope, such as an auto-instrumented request, it lasts for that scope. At the root the schema writes nothing and reports `no_trace` to `onError`.
- **Size limits**: `maxKeyLength` (default 64) and `maxValueLength` (default 256; a longer value is cut at a whole character). `maxTotalSize` (default and maximum 8192) counts the outgoing `baggage` header in bytes, the way OpenTelemetry sends it. The schema rejects a write the propagator would leave out with a `size` error, and keeps the most writes of a batch that fit.
- **PII detection**: `redactPII` hashes values that match email, phone, SSN and card patterns.
- **Hashing**: `hash: true` fields, and values `hashHighCardinality` matches (UUIDs, timestamps), go out as FNV-1a hashes. `fromHeaders()` keeps a hash the sender made, so a hashed ID stays the same at every hop.
- **Validation**: types, enum values and your `validate` function check each value. A failure goes to `onError`; a write never throws.

## Workflow & Saga Tracing

Track distributed workflows with compensation support:

```typescript
import { traceWorkflow, traceStep } from 'autotel/workflow';

export const orderSaga = traceWorkflow({
  name: 'OrderSaga',
  workflowId: (order) => order.id,
})((ctx) => async (order) => {
  await traceStep({
    name: 'ReserveInventory',
    compensate: async (ctx, error) => {
      await inventoryService.release(order.items); // Rollback
    },
  })((ctx) => async () => {
    await inventoryService.reserve(order.items);
  })();

  await traceStep({
    name: 'ChargePayment',
    linkToPrevious: true, // Link to ReserveInventory span
    compensate: async (ctx, error) => {
      await paymentService.refund(order.id);
    },
  })((ctx) => async () => {
    await paymentService.charge(order);
  })();
});
// If ChargePayment fails, compensations run in reverse order
```

**Key features:**

- `traceWorkflow` creates root span with `workflow.name`, `workflow.id` attributes
- `traceStep` creates child spans with `workflow.step.name`, `workflow.step.index`
- `linkToPrevious: true` creates span links for step sequencing
- Compensations run in reverse order on failure
- Workflow context: `ctx.getWorkflowId()`, `ctx.getWorkflowName()`
- Step context: `ctx.getStepName()`, `ctx.getStepIndex()`, `ctx.getWorkflowContext()`
- WeakMap-based state isolation tied to span lifecycle
