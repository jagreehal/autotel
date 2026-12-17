/**
 * The matchers over spans read back from a real devtools receiver, as a test
 * that drives services in other processes sees them.
 */
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { attachDevtoolsRoutes, DevtoolsServer } from 'autotel-devtools/server';
import { waitForDistributedTrace } from 'autotel-devtools/testing';
import type { ScenarioSpec } from 'autotel-schema';

import './matchers';

const KIND = { INTERNAL: 1, SERVER: 2, CLIENT: 3, PRODUCER: 4, CONSUMER: 5 };

interface Sent {
  traceId: string;
  spanId: string;
  name: string;
  service: string;
  kind?: keyof typeof KIND;
  parent?: string;
  linkTo?: { traceId: string; spanId: string };
  attributes?: Record<string, string | number>;
  failed?: boolean;
}

const id = (bytes: number) => randomBytes(bytes).toString('hex');

let devtools: DevtoolsServer;
let endpoint: string;

beforeAll(async () => {
  const server: Server = createServer();
  devtools = new DevtoolsServer({ server });
  attachDevtoolsRoutes(server, devtools);
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  // SAFETY: a server listening on a host and port has an AddressInfo.
  const address = server.address() as AddressInfo;
  endpoint = `http://127.0.0.1:${address.port}`;
});

/** Requests sent from a timer, which the receiver must answer before it closes. */
const background: Promise<unknown>[] = [];

afterAll(async () => {
  await Promise.all(background);
  await devtools.close();
});

async function send(span: Sent): Promise<Sent> {
  const attributes = Object.entries(span.attributes ?? {}).map(
    ([key, value]) => ({
      key,
      value: Number.isInteger(value)
        ? { intValue: value }
        : { stringValue: value },
    }),
  );
  await fetch(`${endpoint}/v1/traces`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: span.service } },
            ],
          },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: span.traceId,
                  spanId: span.spanId,
                  parentSpanId: span.parent,
                  name: span.name,
                  kind: KIND[span.kind ?? 'INTERNAL'],
                  startTimeUnixNano: '1000000000',
                  endTimeUnixNano: '2000000000',
                  attributes,
                  links: span.linkTo ? [span.linkTo] : [],
                  status: { code: span.failed ? 2 : 0 },
                },
              ],
            },
          ],
        },
      ],
    }),
  });
  return span;
}

const orders = { 'messaging.destination.name': 'orders' };

/** The SDK call inside a publishing helper. */
const sdkSend = {
  name: 'SQS.SendMessage',
  kind: 'CLIENT',
  attributes: { ...orders, 'messaging.operation.name': 'SendMessage' },
} as const;

function publish(traceId: string, overrides: Partial<Sent> = {}) {
  return send({
    traceId,
    spanId: id(8),
    name: 'publish orders',
    service: 'api',
    kind: 'PRODUCER',
    attributes: orders,
    ...overrides,
  });
}

function consume(from: Sent, overrides: Partial<Sent> = {}) {
  return send({
    traceId: from.traceId,
    spanId: id(8),
    parent: from.spanId,
    name: 'process orders',
    service: 'billing',
    kind: 'CONSUMER',
    attributes: orders,
    ...overrides,
  });
}

const wait = (traceId: string, until?: string) =>
  waitForDistributedTrace(traceId, {
    endpoint,
    until,
    settleMs: 400,
    timeoutMs: 1500,
    intervalMs: 20,
  });

describe('toHavePublished and toHaveConsumed', () => {
  test('a consumer in the same trace', async () => {
    const sent = await publish(id(16));
    await consume(sent);
    const trace = await wait(sent.traceId);
    expect(trace).toHavePublished('orders', { service: 'api', times: 1 });
    expect(trace).toHaveConsumed('orders', { service: 'billing', times: 1 });
    expect(trace).not.toHaveConsumed('orders', { service: 'shipping' });
    expect(trace).not.toHaveConsumed('refunds');
  });

  test('a consumer in its own trace, linked to the producer', async () => {
    const sent = await publish(id(16));
    const consumer = await consume(sent, {
      traceId: id(16),
      parent: undefined,
      linkTo: { traceId: sent.traceId, spanId: sent.spanId },
    });
    await send({
      traceId: consumer.traceId,
      spanId: id(8),
      parent: consumer.spanId,
      name: 'order.settled',
      service: 'billing',
    });
    const trace = await wait(sent.traceId, 'order.settled');
    expect(trace).toHaveConsumed('orders', { times: 1 });
  });

  test('a poll loop does not bring in the other messages it handled', async () => {
    const [mine, other] = [await publish(id(16)), await publish(id(16))];
    const loop = await send({
      traceId: id(16),
      spanId: id(8),
      name: 'poll',
      service: 'billing',
    });
    for (const sent of [mine, other]) {
      await consume(loop, {
        linkTo: { traceId: sent.traceId, spanId: sent.spanId },
      });
    }
    expect(await wait(mine.traceId)).toHaveConsumed('orders', { times: 1 });
  });

  test('another trace that repeats a span id stays out', async () => {
    const [mine, other] = [await publish(id(16)), await publish(id(16))];
    const spanId = id(8);
    for (const sent of [mine, other]) {
      const handler = await consume(sent, { spanId });
      await consume(handler, { kind: 'INTERNAL', name: 'bill' });
    }
    const trace = await wait(mine.traceId);
    expect(trace).toHaveLength(3);
    expect(trace).toHaveConsumed('orders', { times: 1 });
  });

  test('a redelivery counts again, and the failure lists both attempts', async () => {
    const sent = await publish(id(16));
    await consume(sent, { failed: true });
    await consume(sent);
    const trace = await wait(sent.traceId);
    expect(trace).toHaveConsumed('orders', { times: 2 });
    expect(() => expect(trace).toHaveConsumed('orders', { times: 1 })).toThrow(
      /consumed 1 time\(s\), but it was consumed 2 time\(s\)[^]*billing: process orders \(consume orders\) failed/,
    );
  });

  test('a helper and the SDK call inside it are one message', async () => {
    const sent = await publish(id(16));
    await consume(sent, { ...sdkSend, service: 'api' });
    expect(await wait(sent.traceId)).toHavePublished('orders', { times: 1 });
  });

  test('a publish can match metadata recorded only by its helper', async () => {
    const helper = await publish(id(16), {
      name: 'sqs.sendBatch',
      attributes: {
        ...orders,
        'messaging.operation.type': 'send',
        'messaging.sqs.successful_count': 2,
      },
    });
    await consume(helper, {
      ...sdkSend,
      name: 'aws.SQS.SendMessageBatch',
      service: 'api',
      attributes: { ...orders, 'messaging.operation.name': 'SendMessageBatch' },
    });

    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished('orders', { times: 1 });
    expect(trace).toHavePublished(
      { 'messaging.sqs.successful_count': 2 },
      { times: 1 },
    );
  });

  test.each(['messaging.operation.type', 'messaging.operation'])(
    'receiving from SQS is not consuming, by %s',
    async (key) => {
      const sent = await publish(id(16));
      const attributes = { ...orders, [key]: 'receive' };
      await consume(sent, { name: 'orders receive', attributes });
      expect(await wait(sent.traceId)).not.toHaveConsumed('orders');
      await consume(sent, { attributes: { ...orders, [key]: 'process' } });
      expect(await wait(sent.traceId)).toHaveConsumed('orders', { times: 1 });
    },
  );

  test('a helper that sends twice is two messages', async () => {
    const helper = await publish(id(16));
    await consume(helper, { ...sdkSend, service: 'api' });
    await consume(helper, { ...sdkSend, service: 'api' });
    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished('orders', { times: 2 });
  });

  test('a failed send does not count, and its retry does', async () => {
    const helper = await publish(id(16));
    await consume(helper, { ...sdkSend, service: 'api', failed: true });
    expect(await wait(helper.traceId)).not.toHavePublished('orders');
    await consume(helper, { ...sdkSend, service: 'api' });
    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished('orders', { times: 1 });
  });

  test('an HTTP 200 SDK call with every batch entry rejected does not count', async () => {
    const helper = await publish(id(16), {
      name: 'sqs.sendBatch',
      failed: true,
      attributes: {
        ...orders,
        'messaging.operation.type': 'send',
        'messaging.sqs.successful_count': 0,
        'messaging.sqs.failed_count': 2,
      },
    });
    await consume(helper, {
      ...sdkSend,
      name: 'aws.SQS.SendMessageBatch',
      service: 'api',
      attributes: { ...orders, 'messaging.operation.name': 'SendMessageBatch' },
    });
    expect(await wait(helper.traceId)).toHavePublished('orders', { times: 0 });
  });

  test('a failed publish does not hide a separate publish across a consumer', async () => {
    const failed = await publish(id(16), { failed: true });
    const handled = await consume(failed, { service: 'api' });
    await consume(handled, { ...sdkSend, service: 'api' });

    expect(await wait(failed.traceId)).toHavePublished('orders', { times: 1 });
  });

  test('counts a Kinesis record handler as a consume', async () => {
    const sent = await publish(id(16));
    await consume(sent, {
      name: 'kinesis.process',
      kind: 'INTERNAL',
      attributes: {
        ...orders,
        'messaging.system': 'aws_kinesis',
        'messaging.operation.name': 'process',
        'messaging.operation.type': 'process',
      },
    });
    expect(await wait(sent.traceId)).toHaveConsumed('orders', { times: 1 });
  });

  test('a service that republishes beneath another is counted itself', async () => {
    const sent = await publish(id(16));
    const work = await consume(sent, { kind: 'INTERNAL', attributes: {} });
    await consume(work, { kind: 'PRODUCER' });
    const trace = await wait(sent.traceId);
    expect(trace).toHavePublished('orders', { service: 'billing', times: 1 });
    expect(trace).toHavePublished('orders', { service: 'api', times: 1 });
  });

  test('RabbitMQ, by exchange or routing key', async () => {
    const attributes = {
      'messaging.destination': 'shop',
      'messaging.rabbitmq.routing_key': 'orders',
    };
    const sent = await consume(await publish(id(16)), {
      kind: 'PRODUCER',
      attributes,
    });
    await consume(sent, {
      attributes: { ...attributes, 'messaging.operation': 'process' },
    });
    const trace = await wait(sent.traceId);
    expect(trace).toHaveConsumed('orders', { times: 1 });
    expect(trace).toHavePublished('shop', { times: 1 });
  });

  test('a publish retains the routing key recorded by its helper', async () => {
    const helper = await publish(id(16), {
      attributes: {
        'messaging.destination.name': 'shop',
        'messaging.rabbitmq.destination.routing_key': 'orders',
      },
    });
    await consume(helper, {
      kind: 'PRODUCER',
      service: 'api',
      attributes: { 'messaging.destination.name': 'shop' },
    });

    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished('shop', { times: 1 });
    expect(trace).toHavePublished('orders', { times: 1 });
  });

  test('matches a helper’s legacy destination attribute when the SDK agrees', async () => {
    const helper = await publish(id(16), {
      attributes: { 'messaging.destination': 'orders' },
    });
    await consume(helper, { ...sdkSend, service: 'api' });

    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished('orders', { times: 1 });
    expect(trace).toHavePublished(
      { 'messaging.destination': 'orders' },
      { times: 1 },
    );
  });

  test('spans recorded in the test process are refused', () => {
    const spans = [{ spanId: 'a', name: 'publish orders', kind: 'producer' }];
    expect(() => expect(spans).not.toHavePublished('orders')).toThrow(
      /Expected the spans waitForDistributedTrace/,
    );
  });

  test('a topic ARN, and attributes where there is no destination', async () => {
    const sent = await publish(id(16));
    await consume(sent, {
      attributes: {
        'messaging.destination.name': 'arn:aws:sns:eu-west-1:1:orders',
      },
    });
    await consume(sent, {
      attributes: { 'aws.eventbridge.detail_type': 'OrderSettled' },
    });
    const trace = await wait(sent.traceId);
    expect(trace).toHaveConsumed('orders', { times: 1 });
    expect(trace).toHaveConsumed(
      { 'aws.eventbridge.detail_type': 'OrderSettled' },
      { times: 1 },
    );
  });

  test.each([
    ['with only topic attributes', {}],
    [
      'with a same-named Lambda resource',
      {
        'cloud.resource_id':
          'arn:aws:lambda:eu-west-1:123456789012:function:orders',
      },
    ],
    [
      'with a same-named upstream SNS topic',
      {
        'app.source_topic_arn': 'arn:aws:sns:eu-west-1:987654321098:orders',
      },
    ],
  ])(
    'matches a published SNS topic by its full ARN %s',
    async (_, resource) => {
      const arn = 'arn:aws:sns:eu-west-1:123456789012:orders';
      const helper = await publish(id(16), {
        name: 'sns.publish',
        kind: 'INTERNAL',
        attributes: {
          ...resource,
          ...orders,
          'messaging.system': 'aws_sns',
          'messaging.operation.type': 'publish',
        },
      });
      await consume(helper, {
        name: 'aws.SNS.Publish',
        kind: 'INTERNAL',
        service: 'api',
        attributes: {
          ...orders,
          'messaging.system': 'aws_sns',
          'messaging.operation.name': 'Publish',
          'aws.sns.topic.arn': arn,
        },
      });

      const trace = await wait(helper.traceId);
      expect(trace).toHavePublished('orders', { times: 1 });
      expect(trace).toHavePublished(arn, { times: 1 });
      expect(trace).not.toHavePublished(
        'arn:aws:sns:eu-west-1:987654321098:orders',
      );
      expect(trace).not.toHavePublished(
        'arn:aws-cn:sns:cn-north-1:123456789012:orders',
      );
    },
  );
  test('prefers the SDK destination ARN over a same-named helper ARN', async () => {
    const configuredArn = 'arn:aws:sns:eu-west-1:987654321098:orders';
    const actualArn = 'arn:aws:sns:eu-west-1:123456789012:orders';
    const helper = await publish(id(16), {
      attributes: { 'messaging.destination.name': configuredArn },
    });
    await consume(helper, {
      service: 'api',
      kind: 'INTERNAL',
      name: 'aws.SNS.Publish',
      attributes: {
        ...orders,
        'messaging.operation.name': 'Publish',
        'aws.sns.topic.arn': actualArn,
      },
    });

    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished(actualArn, { times: 1 });
    expect(trace).not.toHavePublished(configuredArn);
  });

  test('counts only the SNS target selected by a per-message override', async () => {
    const actualArn = 'arn:aws:sns:eu-west-1:123456789012:priority-orders';
    const helper = await publish(id(16), {
      name: 'sns.publish',
      kind: 'INTERNAL',
      attributes: {
        ...orders,
        'messaging.system': 'aws_sns',
        'messaging.operation.type': 'publish',
      },
    });
    await consume(helper, {
      name: 'aws.SNS.Publish',
      kind: 'INTERNAL',
      service: 'api',
      attributes: {
        'messaging.destination.name': 'priority-orders',
        'messaging.system': 'aws_sns',
        'messaging.operation.name': 'Publish',
        'aws.sns.topic.arn': actualArn,
      },
    });

    const trace = await wait(helper.traceId);
    expect(trace).toHavePublished(actualArn, { times: 1 });
    expect(trace).not.toHavePublished('orders');
  });
});

test.each([
  ['http.request.method', 'http.response.status_code'],
  ['http.method', 'http.status_code'],
])('toHaveReceivedRequest reads %s and %s', async (method, status) => {
  const traceId = id(16);
  await send({
    traceId,
    spanId: id(8),
    name: 'POST /orders',
    service: 'api',
    kind: 'SERVER',
    attributes: {
      [method]: 'POST',
      'http.route': '/orders',
      [status]: 202,
    },
  });
  const trace = await wait(traceId);
  expect(trace).toHaveReceivedRequest({
    method: 'POST',
    route: '/orders',
    status: 202,
  });
  expect(() =>
    expect(trace).toHaveReceivedRequest({ route: '/orders', status: 500 }),
  ).toThrow(/api: POST \/orders/);
});

test('toConformTo follows the link from consumer to producer', async () => {
  const scenario: ScenarioSpec = {
    description: 'order.placed',
    completion: {
      mode: 'terminal-event',
      event: 'process orders',
      observationBudgetMs: 1000,
    },
    events: {
      'publish orders': { cardinality: 'exactly 1' },
      'process orders': { cardinality: 'exactly 1' },
    },
    edges: [['publish orders', 'process orders']],
  };
  const sent = await publish(id(16));
  const published = await wait(sent.traceId);
  const undeclared = { 'publish orders': {} };
  const optional = {
    ...undeclared,
    'process orders': { cardinality: '0..1' },
  };
  for (const events of [scenario.events, undeclared, optional]) {
    expect(() =>
      expect(published).toConformTo({ ...scenario, events, edges: [] }),
    ).toThrow(/"process orders" was not observed/);
  }
  await consume(sent, {
    traceId: id(16),
    parent: undefined,
    linkTo: { traceId: sent.traceId, spanId: sent.spanId },
  });
  expect(await wait(sent.traceId, 'process orders')).toConformTo(scenario);
});

test('a successful span cannot satisfy a scenario that expects an error', async () => {
  const sent = await publish(id(16));
  const trace = await wait(sent.traceId);

  expect(trace).not.toConformTo({
    completion: { mode: 'root-span-closed', observationBudgetMs: 1000 },
    events: {
      'publish orders': { cardinality: 'exactly 1', status: 'error' },
    },
  });
});

test('toConformTo requires the root span when it closes the scenario', async () => {
  const sent = await publish(id(16), { parent: id(8) });
  const trace = await wait(sent.traceId);

  expect(trace).not.toConformTo({
    completion: { mode: 'root-span-closed', observationBudgetMs: 1000 },
    events: { 'publish orders': { cardinality: 'exactly 1' } },
  });
});

test('a consumer linked to an unexported producer does not close the original trace', async () => {
  const traceId = id(16);
  await send({
    traceId: id(16),
    spanId: id(8),
    name: 'process orders',
    service: 'billing',
    kind: 'CONSUMER',
    linkTo: { traceId, spanId: id(8) },
  });
  const trace = await wait(traceId, 'process orders');

  expect(trace).not.toConformTo({
    completion: { mode: 'root-span-closed', observationBudgetMs: 1000 },
    events: { 'process orders': { cardinality: 'exactly 1' } },
  });
});

test('an external link on a child does not reopen a finished root', async () => {
  const sent = await publish(id(16));
  await consume(sent, {
    linkTo: { traceId: id(16), spanId: id(8) },
  });
  const trace = await wait(sent.traceId, 'process orders');

  expect(trace).toConformTo({
    completion: { mode: 'root-span-closed', observationBudgetMs: 1000 },
    events: {
      'publish orders': { cardinality: 'exactly 1' },
      'process orders': { cardinality: 'exactly 1' },
    },
  });
});

test('a finished test root can link to Vitest’s runner span', async () => {
  const root = await publish(id(16), {
    name: 'test:places an order',
    kind: 'INTERNAL',
    linkTo: { traceId: id(16), spanId: id(8) },
  });
  await consume(root, { ...sdkSend, service: 'api' });
  const trace = await wait(root.traceId);

  expect(trace).toConformTo({
    completion: { mode: 'root-span-closed', observationBudgetMs: 1000 },
    events: { 'SQS.SendMessage': { cardinality: 'exactly 1' } },
  });
});

test('a linked consumer can satisfy a closed flow without its polling parent', async () => {
  const root = await publish(id(16));
  const pollingTraceId = id(16);
  const poller = await send({
    traceId: pollingTraceId,
    spanId: id(8),
    name: 'poll orders',
    service: 'billing',
  });
  await consume(poller, {
    linkTo: { traceId: root.traceId, spanId: root.spanId },
  });
  const trace = await wait(root.traceId, 'process orders');
  expect(trace.map((span) => span.name).sort()).toEqual([
    'process orders',
    'publish orders',
  ]);

  expect(trace).toConformTo({
    completion: { mode: 'root-span-closed', observationBudgetMs: 1000 },
    events: { 'process orders': { cardinality: 'exactly 1' } },
    edges: [],
  });
});

test('toConformTo leaves an externally reconciled scenario open', async () => {
  const sent = await publish(id(16));
  const trace = await wait(sent.traceId);

  expect(trace).not.toConformTo({
    completion: {
      mode: 'externally-reconciled',
      reconciliationDeadlineMs: 1000,
    },
    events: { 'publish orders': { cardinality: 'exactly 1' } },
  });
});

describe('waitForDistributedTrace', () => {
  test('waits out a span that arrives after `until`', async () => {
    const sent = await publish(id(16));
    setTimeout(() => background.push(consume(sent)), 80);
    expect(await wait(sent.traceId, 'publish orders')).toHaveConsumed('orders');
  });

  test('says the trace is incomplete, and what it did receive', async () => {
    const sent = await publish(id(16));
    await expect(wait(sent.traceId, 'order.settled')).rejects.toThrow(
      /is incomplete after 1500ms: no span matched {"name":"order.settled"}[^]*api: publish orders/,
    );
  });

  test('suspects a dropped traceparent only when a consumer started a trace', async () => {
    const until = `receipt ${id(4)}`;
    const [lost, other] = [await publish(id(16)), await publish(id(16))];
    const settled = { name: until, attributes: {}, kind: 'INTERNAL' } as const;
    await consume(await consume(other), settled);
    const incomplete = () =>
      wait(lost.traceId, until).then(
        () => 'complete',
        (error: Error) => error.message,
      );
    expect(await incomplete()).not.toMatch(/traceparent|did not answer/);

    const orphan = await consume(lost, { traceId: id(16), parent: undefined });
    await consume(orphan, settled);
    expect(await incomplete()).toMatch(/did a hop drop traceparent\?/);
  });

  test('keeps a trace in use while other traces fill the receiver', async () => {
    const sent = await publish(id(16));
    await consume(sent, { kind: 'INTERNAL', name: 'bill', attributes: {} });
    for (let i = 0; i < 99; i++) await publish(id(16));
    await consume(sent);
    await publish(id(16));
    expect(await wait(sent.traceId)).toHavePublished('orders');
  });

  test('says when the receiver dropped spans it had returned', async () => {
    const sent = await publish(id(16));
    setTimeout(
      () =>
        background.push(fetch(`${endpoint}/v1/traces`, { method: 'DELETE' })),
      60,
    );
    await expect(wait(sent.traceId, 'order.settled')).rejects.toThrow(
      /no longer holds 1 span\(s\)[^]*AUTOTEL_MAX_TRACE_COUNT/,
    );
  });

  test('points at a batch handler whose work is not under one message', async () => {
    const sent = await publish(id(16));
    const poll = await send({
      traceId: id(16),
      spanId: id(8),
      name: 'poll orders',
      service: 'billing',
    });
    await consume(poll, {
      linkTo: { traceId: sent.traceId, spanId: sent.spanId },
    });
    await consume(poll, { kind: 'INTERNAL', name: 'batch.settled' });
    await expect(wait(sent.traceId, 'batch.settled')).rejects.toThrow(
      /beside the span that links to this trace/,
    );
  });

  test('does not return a trace that is still growing', async () => {
    const sent = await publish(id(16));
    const timer = setInterval(() => background.push(consume(sent)), 50);
    try {
      await expect(wait(sent.traceId)).rejects.toThrow(
        /no 400ms passed without a new span/,
      );
    } finally {
      clearInterval(timer);
    }
  });

  test('names the receiver that is not running', async () => {
    await expect(
      waitForDistributedTrace(id(16), { endpoint: 'http://127.0.0.1:1' }),
    ).rejects.toThrow(
      /No devtools receiver at http:\/\/127.0.0.1:1. Start one with `npx autotel-devtools`/,
    );
  });
});
