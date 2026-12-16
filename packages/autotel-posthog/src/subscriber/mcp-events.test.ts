import { PostHog } from 'posthog-node';
import { expect, describe, it, vi } from 'vitest';
import type { EventAttributes } from 'autotel/event-subscriber';
import { PostHogSubscriber } from './index';

/** Everything PostHog's client is asked to capture for one event. */
async function allCaptured(
  name: string,
  attributes: EventAttributes,
  stringRedactor?: (value: string) => string,
) {
  const client = new PostHog('phc_test');
  const capture = vi.spyOn(client, 'capture').mockImplementation(() => {});
  await new PostHogSubscriber({ client, stringRedactor }).trackEvent(
    name,
    attributes,
  );
  return capture.mock.calls.map(([{ properties = {}, ...sent }]) => ({
    ...sent,
    properties,
  }));
}

async function captured(...args: Parameters<typeof allCaptured>) {
  const [first] = await allCaptured(...args);
  return first!;
}

const SESSION = `ses_${'0123456789abcdef'.repeat(2)}`;
const CALL = {
  'gen_ai.tool.name': 'find',
  'gen_ai.conversation.id': SESSION,
  'mcp.server.name': 'orders',
  'mcp.call.started_at': '2026-01-02T03:04:05.678Z',
  'mcp.call.duration_ms': 12.5,
  'mcp.call.is_error': false,
};

describe('MCP call events', () => {
  it('sends every property PostHog requires of a tool call', async () => {
    const sent = await captured('mcp.tool_call', {
      ...CALL,
      'mcp.tool.call.intent': 'Find an order',
      'mcp.agent.model': 'claude-opus-5-5',
      'tenant.id': 'acme',
    });
    expect(sent.event).toBe('$mcp_tool_call');
    expect(sent.distinctId).toBe(SESSION);
    expect(sent.properties).toMatchObject({
      $mcp_source: 'posthog_mcp_analytics',
      $mcp_tool_name: 'find',
      $mcp_resource_name: 'find',
      $mcp_server_name: 'orders',
      $mcp_is_error: false,
      $mcp_duration_ms: 12.5,
      $session_id: SESSION,
      $mcp_intent: 'Find an order',
      $mcp_intent_source: 'context_parameter',
      $mcp_llm_model: 'claude-opus-5-5',
      $mcp_llm_model_source: 'self_reported',
      $process_person_profile: false,
      'tenant.id': 'acme',
    });
    expect(sent.properties).not.toHaveProperty('$mcp_error_type');
    expect(sent.timestamp).toEqual(new Date('2026-01-02T03:04:05.678Z'));
  });

  it('attributes the call to the user when there is one', async () => {
    const sent = await captured('mcp.tool_call', { ...CALL, userId: 'u1' });
    expect(sent.distinctId).toBe('u1');
    expect(sent.properties.$session_id).toBe(SESSION);
    expect(sent.properties).not.toHaveProperty('$process_person_profile');
  });

  it.each([
    ['auth', 'permission'],
    ['timeout', 'timeout'],
    [undefined, 'TypeError'],
  ])('labels a failure of category %s as %s', async (category, type) => {
    const sent = await captured('mcp.tool_call', {
      ...CALL,
      'mcp.call.is_error': true,
      'exception.type': 'TypeError',
      ...(category && { 'mcp.failure.category': category }),
    });
    expect(sent.properties.$mcp_error_type).toBe(type);
  });

  it('hashes a session id it did not issue, the same way every time', async () => {
    const foreign = { ...CALL, 'gen_ai.conversation.id': 'jag@example.com' };
    const first = await captured('mcp.tool_call', foreign);
    const second = await captured('mcp.tool_call', foreign);
    expect(first.distinctId).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(first.distinctId).toBe(second.distinctId);
    expect(first.properties.$session_id).toBe(first.distinctId);
  });

  it('gives a call with no session one of its own', async () => {
    const sessionless = { 'gen_ai.tool.name': 'find' };
    const first = await captured('mcp.tool_call', sessionless);
    const second = await captured('mcp.tool_call', sessionless);
    expect(first.properties.$session_id).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(first.distinctId).toBe(first.properties.$session_id);
    expect(second.distinctId).not.toBe(first.distinctId);
  });

  it('never masks the session id', async () => {
    const sent = await captured('mcp.tool_call', CALL, (value) =>
      value.replaceAll(/\d+/g, '#'),
    );
    expect(sent.properties.$session_id).toBe(SESSION);
  });

  it.each([
    [
      'a missing capability',
      'mcp.tool_call',
      { ...CALL, 'mcp.missing_tool.description': 'refund an order' },
      '$mcp_missing_capability',
    ],
    [
      'a call paused for input',
      'mcp.tool_call',
      { ...CALL, 'mcp.input_required': true },
      '$mcp_input_required',
    ],
    ['a resource read', 'mcp.resource_read', CALL, '$mcp_resource_read'],
    ['a prompt', 'mcp.prompt_get', CALL, '$mcp_prompt_get'],
    [
      'a task that was only accepted',
      'mcp.tool_call',
      { ...CALL, 'mcp.task.augmented': true },
      'mcp.tool_call',
    ],
    ['any other event', 'order.completed', { total: 3 }, 'order.completed'],
  ])('names %s', async (_label, name, attributes, expected) => {
    expect((await captured(name, attributes)).event).toBe(expected);
  });

  it('sends what was missing as the intent', async () => {
    const sent = await captured('mcp.tool_call', {
      ...CALL,
      'mcp.missing_tool.description': 'refund an order',
    });
    expect(sent.properties.$mcp_intent).toBe('refund an order');
  });

  it('sends an $exception beside a failed call, without what it was asked', async () => {
    const failed = {
      ...CALL,
      'mcp.call.is_error': true,
      'mcp.tool.call.intent': 'Find an order',
      'exception.type': 'TypeError',
      'exception.stacktrace':
        'at inner (/app/a.js:1:2)\n    at outer (/app/b.js:3:4)',
    };
    const [call, exception] = await allCaptured('mcp.tool_call', failed);
    expect(call!.properties).not.toHaveProperty('exception.stacktrace');
    expect(exception!.event).toBe('$exception');
    expect(exception!.properties).toMatchObject({
      $session_id: SESSION,
      $mcp_tool_name: 'find',
      $exception_level: 'error',
      $exception_list: [
        {
          type: 'TypeError',
          value: 'find returned an error',
          stacktrace: {
            frames: [{ function: 'outer' }, { function: 'inner' }],
          },
        },
      ],
    });
    for (const key of ['$mcp_source', '$mcp_intent', '$mcp_duration_ms'])
      expect(exception!.properties).not.toHaveProperty(key);

    const withText = { ...failed, 'exception.message': 'no row' };
    const [, told] = await allCaptured('mcp.tool_call', withText);
    expect(told!.properties.$exception_list).toMatchObject([
      { value: 'no row' },
    ]);
  });

  it('counts an unknown tool once, not as an exception', async () => {
    const sent = await allCaptured('mcp.unknown_tool', {
      ...CALL,
      'mcp.call.is_error': true,
    });
    expect(sent.map((e) => e.event)).toEqual(['$mcp_unknown_tool']);
  });

  it('sends arguments and results as objects', async () => {
    const sent = await captured('mcp.tool_call', {
      ...CALL,
      'gen_ai.tool.call.arguments': '{"id":"42"}',
      'gen_ai.tool.call.result': '{"content":[{"te...',
      'mcp.input.requests': '{"a":{"method":"elicitation/create"}}',
    });
    expect(sent.properties).toMatchObject({
      $mcp_parameters: { id: '42' },
      $mcp_response: '{"content":[{"te...',
      $mcp_input_request_methods: ['elicitation/create'],
    });
  });

  it.each([
    ['transport', { 'session.id': 't-1', 'mcp.session.id': 't-1' }],
    [
      'conversation',
      { 'session.id': SESSION, 'mcp.session_handle.source': 'minted' },
    ],
    ['host', { 'session.id': SESSION, 'mcp.session_handle.source': 'hook' }],
    ['generated', { 'session.id': `ses_${'a'.repeat(32)}` }],
  ])('says the session came from the %s', async (source, session) => {
    const sent = await captured('mcp.tool_call', { ...CALL, ...session });
    expect(sent.properties.$mcp_session_source).toBe(source);
    expect(sent.properties.$session_id).toMatch(/^ses_[0-9a-f]{32}$/);
  });

  it('sends no raw copy of a session id it hashed', async () => {
    const sent = await captured('mcp.tool_call', {
      'gen_ai.tool.name': 'find',
      'session.id': 'jag@example.com',
      'gen_ai.conversation.id': 'jag@example.com',
      'mcp.session_handle.source': 'hook',
    });
    expect(JSON.stringify(sent)).not.toContain('jag@example.com');
  });

  it('puts a background task in the same hashed session as its other calls', async () => {
    const attributes = {
      'gen_ai.tool.name': 'find',
      'session.id': '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      'mcp.session.id': '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
    };
    const call = await captured('mcp.tool_call', attributes);
    const task = await captured('mcp.tool_call', {
      ...attributes,
      'mcp.task.augmented': true,
    });
    expect(task.distinctId).toBe(call.distinctId);
    expect(task.properties.$session_id).toBe(call.properties.$session_id);
  });
});
