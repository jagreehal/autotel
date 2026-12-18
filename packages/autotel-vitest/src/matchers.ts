/**
 * autotel-vitest/matchers
 *
 * Assert what a system did with a message, from the spans its services sent.
 * Importing this module registers the matchers. They read plain span data, so
 * the services can use any OpenTelemetry SDK.
 *
 * @example
 * import 'autotel-vitest/matchers';
 * import { waitForDistributedTrace } from 'autotel-devtools/testing';
 *
 * const trace = await waitForDistributedTrace(traceId, { until: 'order.settled' });
 * expect(trace).toHavePublished('orders');
 * expect(trace).toHaveConsumed('orders', { service: 'billing', times: 1 });
 */

import { expect } from 'vitest';
import {
  evaluateScenario,
  formatScenarioResult,
  parseCardinality,
  type ScenarioSpec,
} from 'autotel-schema';

type AttributeValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Uint8Array
  | AttributeValue[]
  | { [key: string]: AttributeValue };

/** A finished span, as `autotel-devtools/testing` returns it. */
export interface ReceivedSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: 'INTERNAL' | 'SERVER' | 'CLIENT' | 'PRODUCER' | 'CONSUMER';
  attributes: Record<string, AttributeValue>;
  status: { code: 'OK' | 'ERROR' | 'UNSET' };
  links?: Array<{ traceId: string; spanId: string }>;
}

/**
 * A queue, topic, exchange or routing key, or the attributes that identify the
 * message where the consumer is not told the destination, as with EventBridge:
 * `{ 'aws.eventbridge.detail_type': 'OrderSettled' }`.
 */
export type MessageTarget = string | Record<string, string | number | boolean>;

export interface MessageExpectation {
  /** `service.name` of the process that sent or handled the message. */
  service?: string;
  /** Exact number of times. Omit for "at least once". */
  times?: number;
}

export interface RequestExpectation {
  method?: string;
  route?: string;
  status?: number;
  service?: string;
}

declare module 'vitest' {
  interface Matchers<
    R extends void | Promise<void> = void | Promise<void>,
    T = unknown,
  > {
    /** A message was sent to `target`. A send counts when it and the helper around it succeed. */
    toHavePublished(target: MessageTarget, options?: MessageExpectation): R;
    /**
     * A message from `target` was processed. A redelivery counts again; a batch
     * handled in one span counts once.
     */
    toHaveConsumed(target: MessageTarget, options?: MessageExpectation): R;
    /** An HTTP server handled a matching request. */
    toHaveReceivedRequest(request: RequestExpectation): R;
    /** The trace satisfies an `autotel-schema` scenario whose boundary has closed. */
    toConformTo(scenario: ScenarioSpec): R;
  }
}

type Operation = 'publish' | 'consume';

/** The first of `keys` the span carries: the current name, then older ones. */
function attribute(span: ReceivedSpan, ...keys: string[]): AttributeValue {
  return keys.map((key) => span.attributes[key]).find((v) => v !== undefined);
}

function operationNamed(name: string): Operation | undefined {
  if (/^(send|publish)/i.test(name)) return 'publish';
  return /^(process|deliver)$/.test(name) ? 'consume' : undefined;
}

/**
 * What the span did with a message; undefined for polling, deleting and
 * everything else. The type decides before the kind: the AWS SDK
 * instrumentation sends `ReceiveMessage` as a CONSUMER span.
 */
function operationOf(span: ReceivedSpan): Operation | undefined {
  const type = attribute(
    span,
    'messaging.operation.type',
    'messaging.operation',
  );
  if (type !== undefined) return operationNamed(String(type));
  if (span.kind === 'PRODUCER') return 'publish';
  if (span.kind === 'CONSUMER') return 'consume';
  return operationNamed(String(attribute(span, 'messaging.operation.name')));
}

/** Each fact about where a message goes, under its current name and an older one. */
const DESTINATION_FACTS = [
  ['messaging.destination.name', 'messaging.destination'],
  [
    'messaging.rabbitmq.destination.routing_key',
    'messaging.rabbitmq.routing_key',
  ],
];
const DESTINATIONS = DESTINATION_FACTS.flat();

function isFor(span: ReceivedSpan, target: MessageTarget): boolean {
  if (typeof target === 'string') {
    // A topic is named by its ARN or by the last part of it, on either side.
    return DESTINATIONS.map((key) => String(attribute(span, key) ?? '')).some(
      (name) =>
        name !== '' &&
        (name === target ||
          name.endsWith(`:${target}`) ||
          target.endsWith(`:${name}`)),
    );
  }
  return Object.entries(target).every(
    ([key, value]) => attribute(span, key) === value,
  );
}

/** The ARNs the span records as its destination. */
function destinationArns(span: ReceivedSpan): string[] {
  return ['aws.sns.topic.arn', ...DESTINATIONS]
    .map((key) => String(attribute(span, key) ?? ''))
    .filter((value) => value.startsWith('arn:'));
}

/** A span id is unique only within its trace. */
function keyOf({ traceId, spanId }: { traceId: string; spanId: string }) {
  return `${traceId}:${spanId}`;
}

function messageSpans(
  spans: ReceivedSpan[],
  operation: Operation,
  target: MessageTarget,
  service: string | undefined,
): ReceivedSpan[] {
  const byKey = new Map(spans.map((span) => [keyOf(span), span]));
  const serviceOf = (span: ReceivedSpan) => attribute(span, 'service.name');
  const operations = spans.filter((span) => operationOf(span) === operation);

  const parentOf = (span: ReceivedSpan) =>
    byKey.get(
      keyOf({ traceId: span.traceId, spanId: span.parentSpanId ?? '' }),
    );

  // A helper and the SDK call inside it record the same message: the nearest
  // span around it, in its service, that did anything with a message.
  const helperOf = (span: ReceivedSpan) => {
    const seen = new Set([span]);
    let outer = parentOf(span);
    while (
      outer &&
      !seen.has(outer) &&
      serviceOf(outer) === serviceOf(span) &&
      !operationOf(outer)
    ) {
      seen.add(outer);
      outer = parentOf(outer);
    }
    return outer &&
      serviceOf(outer) === serviceOf(span) &&
      operations.includes(outer)
      ? outer
      : undefined;
  };
  // The innermost span counts, so a helper that sends twice is two messages.
  const wrappers = new Set(operations.map((span) => helperOf(span)));
  // The span and the helpers around it, which describe one message together.
  const withHelpers = (span: ReceivedSpan) => {
    const chain: ReceivedSpan[] = [];
    let current: ReceivedSpan | undefined = span;
    while (current && !chain.includes(current)) {
      chain.push(current);
      current = helperOf(current);
    }
    return chain;
  };
  // The innermost span says where the message went; a helper fills in what it
  // leaves out, such as a batch count, a routing key or the destination.
  const describes = (chain: ReceivedSpan[]) => {
    const attributes: ReceivedSpan['attributes'] = Object.assign(
      {},
      ...chain.toReversed().map((span) => span.attributes),
    );
    for (const keys of DESTINATION_FACTS) {
      const value = chain
        .map((span) => attribute(span, ...keys))
        .find((found) => found !== undefined);
      // A helper's name for the same fact stays when it agrees.
      for (const key of keys) {
        if (attributes[key] !== value) attributes[key] = undefined;
      }
    }
    return isFor({ ...chain[0]!, attributes }, target);
  };
  // An ARN matches by name until a span records the destination's ARN.
  const arnMatches = (arns: string[] = []) =>
    arns.length === 0 ||
    !String(target).startsWith('arn:') ||
    arns.includes(String(target));
  return operations
    .filter((span) => !wrappers.has(span))
    .filter((span) => {
      const chain = withHelpers(span);
      return (
        describes(chain) &&
        // A send fails with the helper that made it, as when a queue rejects a batch.
        !(
          operation === 'publish' &&
          chain.some((s) => s.status.code === 'ERROR')
        ) &&
        arnMatches(
          chain.map((s) => destinationArns(s)).find((arns) => arns.length > 0),
        ) &&
        (service === undefined || serviceOf(span) === service)
      );
    });
}

/**
 * True when every span follows from one that arrived: its parent or a span it
 * links to. A span with no parent began the flow, unless it is a consumer
 * waiting on the producer it links to. Other links, such as a test's link to
 * Vitest's span, say nothing about the flow.
 */
function causesArrived(spans: ReceivedSpan[]): boolean {
  const received = new Set(spans.map((span) => keyOf(span)));
  return spans.every((span) => {
    const { traceId, parentSpanId, links = [] } = span;
    if (
      (parentSpanId &&
        received.has(keyOf({ traceId, spanId: parentSpanId }))) ||
      links.some((link) => received.has(keyOf(link)))
    ) {
      return true;
    }
    const consumer =
      span.kind === 'CONSUMER' || operationOf(span) === 'consume';
    return !parentSpanId && !(consumer && links.length > 0);
  });
}

/** The event that ends a scenario occurs at least once, whatever it declares. */
function terminal(declared: ScenarioSpec['events'][string] = {}) {
  const cardinality = parseCardinality(declared.cardinality ?? { min: 1 });
  return {
    ...declared,
    cardinality: { ...cardinality, min: Math.max(1, cardinality.min) },
  };
}

/** The matchers read what the receiver returns; `task.meta.otelSpans` has another shape. */
function assertReceived(spans: ReceivedSpan[]): void {
  if (!Array.isArray(spans) || spans.some((span) => !span.traceId)) {
    throw new TypeError(
      'Expected the spans waitForDistributedTrace() or findSpans() returned.',
    );
  }
}

function list(spans: ReceivedSpan[], label: string): string {
  if (spans.length === 0) return `\nThe trace has no ${label} spans.`;
  const lines = spans.map((span) => {
    const destination = attribute(span, ...DESTINATIONS);
    const status = span.status.code === 'ERROR' ? ' failed' : '';
    return `  ${attribute(span, 'service.name') ?? '?'}: ${span.name}${destination ? ` (${operationOf(span) ?? 'other'} ${destination})` : ''}${status}`;
  });
  return `\nThe trace has ${spans.length} ${label} span(s):\n${lines.join('\n')}`;
}

function countMessages(
  isNot: boolean,
  spans: ReceivedSpan[],
  operation: Operation,
  target: MessageTarget,
  { service, times }: MessageExpectation = {},
) {
  assertReceived(spans);
  const count = messageSpans(spans, operation, target, service).length;
  const name = typeof target === 'string' ? target : JSON.stringify(target);
  const verb = operation === 'publish' ? 'published' : 'consumed';
  const by = service ? ` by ${service}` : '';
  const wanted = times === undefined ? '' : ` ${times} time(s)`;
  return {
    pass: times === undefined ? count > 0 : count === times,
    message: () =>
      `expected "${name}"${isNot ? ' not' : ''} to be ${verb}${by}${wanted}, but it was ${verb} ${count} time(s).${list(
        spans.filter((span) => operationOf(span) !== undefined),
        'messaging',
      )}`,
  };
}

const SCENARIO_STATUS = { OK: 'ok', ERROR: 'error', UNSET: 'unset' } as const;

expect.extend({
  toHavePublished(
    spans: ReceivedSpan[],
    target: MessageTarget,
    options?: MessageExpectation,
  ) {
    return countMessages(this.isNot, spans, 'publish', target, options);
  },
  toHaveConsumed(
    spans: ReceivedSpan[],
    target: MessageTarget,
    options?: MessageExpectation,
  ) {
    return countMessages(this.isNot, spans, 'consume', target, options);
  },
  toHaveReceivedRequest(spans: ReceivedSpan[], request: RequestExpectation) {
    assertReceived(spans);
    const matches = (span: ReceivedSpan) =>
      [
        [request.method, 'http.request.method', 'http.method'],
        [request.route, 'http.route'],
        [request.status, 'http.response.status_code', 'http.status_code'],
        [request.service, 'service.name'],
      ].every(
        ([value, ...keys]) =>
          value === undefined || attribute(span, ...keys.map(String)) === value,
      );
    const servers = spans.filter((span) => span.kind === 'SERVER');
    return {
      pass: servers.some(matches),
      message: () =>
        `expected the trace${this.isNot ? ' not' : ''} to have a server request matching ${JSON.stringify(request)}.${list(servers, 'server')}`,
    };
  },
  toConformTo(spans: ReceivedSpan[], scenario: ScenarioSpec) {
    assertReceived(spans);
    const { completion, events } = scenario;
    const required =
      completion.mode === 'terminal-event'
        ? { ...events, [completion.event]: terminal(events[completion.event]) }
        : events;
    const result = evaluateScenario(
      { ...scenario, events: required },
      spans.map((span) => ({
        spanId: keyOf(span),
        parentSpanId:
          span.parentSpanId &&
          keyOf({ traceId: span.traceId, spanId: span.parentSpanId }),
        links: span.links?.map((link) => ({ spanId: keyOf(link) })),
        name: span.name,
        status: SCENARIO_STATUS[span.status.code],
      })),
      // The caller already waited for the trace, so an absent terminal event is
      // missing. A span whose cause never arrived leaves the scenario open, and
      // so does reconciliation that happens elsewhere.
      {
        name: scenario.description,
        ...(completion.mode === 'terminal-event' && { closed: true }),
        ...(completion.mode === 'root-span-closed' && {
          closed: spans.length > 0 && causesArrived(spans),
        }),
      },
    );
    return {
      pass: result.outcome === 'conformant',
      message: () => formatScenarioResult(result),
    };
  },
});
