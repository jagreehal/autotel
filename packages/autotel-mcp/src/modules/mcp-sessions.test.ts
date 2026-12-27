import { describe, expect, it } from 'vitest';
import type { SpanRecord, TagValue } from '../types';
import { analyzeMcpSessions } from './mcp-sessions';

let clock = 1_700_000_000_000;
let ids = 0;

function call(
  session: string | undefined,
  tool: string,
  tags: Record<string, TagValue> = {},
  hasError = false,
): SpanRecord {
  clock += 1000;
  ids++;
  const spanTags = new Map<string, TagValue>([
    ['mcp.method.name', 'tools/call'],
    ['gen_ai.tool.name', tool],
    ['span.kind', 'server'],
  ]);
  if (session) spanTags.set('gen_ai.conversation.id', session);
  return {
    traceId: `t${ids}`,
    spanId: `s${ids}`,
    parentSpanId: null,
    operationName: `tools/call ${tool}`,
    serviceName: 'crm-mcp',
    startTimeUnixMs: clock,
    durationMs: 20,
    statusCode: hasError ? 'ERROR' : 'OK',
    hasError,
    tags: { ...Object.fromEntries(spanTags), ...tags },
  };
}

describe('analyzeMcpSessions', () => {
  it('does not treat acceptance of a running task as a successful result to repeat', () => {
    const args = { 'gen_ai.tool.call.arguments': '{"q":"acme"}' };
    const accepted = call('task-repeat', 'search', {
      ...args,
      'mcp.task.augmented': true,
      'mcp.task.status': 'working',
    });
    accepted.statusCode = 'UNSET';
    const retried = call('task-repeat', 'search', args);

    const { tools } = analyzeMcpSessions([accepted, retried]);
    expect(tools[0]!.repeatedCalls).toBe(0);
  });

  it('does not count a concurrent call as repeating an already completed success', () => {
    const args = { 'gen_ai.tool.call.arguments': '{"q":"acme"}' };
    const slow = call('parallel-repeat', 'search', args);
    slow.durationMs = 10_000;
    const concurrent = call('parallel-repeat', 'search', args);
    const afterSuccess = call('parallel-repeat', 'search', args);
    afterSuccess.startTimeUnixMs = slow.startTimeUnixMs + 11_000;

    const { tools } = analyzeMcpSessions([slow, concurrent, afterSuccess]);
    expect(tools[0]!.repeatedCalls).toBe(1);

    // The fast call has succeeded, so this repeats it while `slow` still runs.
    const duringSlow = call('parallel-repeat', 'search', args);
    duringSlow.startTimeUnixMs = slow.startTimeUnixMs + 5000;
    expect(
      analyzeMcpSessions([slow, concurrent, duringSlow]).tools[0]!
        .repeatedCalls,
    ).toBe(1);
  });

  it('does not call an overlapping late failure recovered before it finished', () => {
    const slowFailure = call(
      'parallel-failure',
      'slow_lookup',
      {
        'mcp.failure.category': 'timeout',
      },
      true,
    );
    slowFailure.durationMs = 10_000;
    const fastSuccess = call('parallel-failure', 'fast_lookup');
    const report = analyzeMcpSessions([slowFailure, fastSuccess]);
    expect(report.sessions[0]!.outcome).toBe('failed');
    expect(report.endedOn).toEqual([
      { tool: 'slow_lookup', failureCategory: 'timeout', sessions: 1 },
    ]);
  });

  it('ends a session when its last overlapping tool call finishes', () => {
    const slow = call('parallel', 'slow_lookup');
    slow.durationMs = 10_000;
    const fast = call('parallel', 'fast_lookup');
    const [session] = analyzeMcpSessions([slow, fast]).sessions;
    expect(session!.endTimeUnixMs).toBe(slow.startTimeUnixMs + slow.durationMs);
  });

  it('excludes missing-tool reports from sessions removed by the filter', () => {
    const spans = [
      call('selected', 'search_contacts'),
      call('excluded', 'get_more_tools', {
        'mcp.missing_tool.description': "Export another user's private account",
      }),
    ];
    const report = analyzeMcpSessions(
      spans,
      (session) => session.id === 'selected',
    );
    expect(report.sessions.map((session) => session.id)).toEqual(['selected']);
    expect(report.missingTools).toEqual([]);
  });

  it('rebuilds sessions in call order with intent, user and outcome', () => {
    const spans = [
      call('a', 'search_contacts', {
        'mcp.tool.call.intent': 'Find the account owner for the renewal.',
        'user.id': 'u1',
        'mcp.client.name': 'claude-code',
      }),
      call(
        'a',
        'update_contact',
        { 'mcp.failure.category': 'validation' },
        true,
      ),
      call('a', 'update_contact'),
      call('b', 'search_contacts', { 'user.id': 'u2' }),
      call('b', 'delete_contact', { 'mcp.failure.category': 'auth' }, true),
      call(undefined, 'search_contacts'),
    ].toReversed();

    const report = analyzeMcpSessions(spans);
    const a = report.sessions.find((s) => s.id === 'a')!;
    expect(a.path).toEqual(['search_contacts', 'update_contact']);
    expect(a.outcome).toBe('recovered');
    expect(a.errors).toBe(1);
    expect(a.userId).toBe('u1');
    expect(a.client).toBe('claude-code');
    expect(a.calls[0]!.intent).toBe('Find the account owner for the renewal.');

    expect(report.sessions.find((s) => s.id === 'b')!.outcome).toBe('failed');
    expect(report.endedOn).toEqual([
      { tool: 'delete_contact', failureCategory: 'auth', sessions: 1 },
    ]);
    expect(report.unsessionedCalls).toBe(1);
    expect(report.outcomes).toMatchObject({
      recovered: 1,
      failed: 1,
      completed: 0,
    });
  });

  it('groups sessions that took the same path', () => {
    const spans = ['x', 'y', 'z'].flatMap((id) => [
      call(id, 'list_invoices', { 'mcp.tool.call.intent': `Intent ${id}` }),
      call(id, 'send_invoice', {}, id === 'z'),
    ]);
    const [top] = analyzeMcpSessions(spans).patterns;
    expect(top!.path).toEqual(['list_invoices', 'send_invoice']);
    expect(top!.sessions).toBe(3);
    expect(top!.completionRate).toBeCloseTo(2 / 3);
    expect(top!.intents).toHaveLength(3);
  });

  it('reads pauses, missing tools and transport sessions', () => {
    const spans = [
      call(undefined, 'book_meeting', {
        'mcp.session.id': 'p',
        'mcp.input_required': true,
      }),
      call('m', 'get_more_tools', {
        'mcp.missing_tool.description': 'Export contacts as CSV',
      }),
    ];
    const report = analyzeMcpSessions(spans);
    expect(report.sessions.find((s) => s.id === 'p')!.outcome).toBe('paused');
    expect(report.sessions.find((s) => s.id === 'm')!.outcome).toBe(
      'missing_tool',
    );
    expect(report.missingTools).toEqual([
      { description: 'Export contacts as CSV', reports: 1 },
    ]);
  });

  describe('calls that ran as background tasks', () => {
    const args = { 'gen_ai.tool.call.arguments': '{"q":"acme"}' };
    const accept = (session: string, tool = 'export') =>
      call(session, tool, {
        ...args,
        'mcp.task.augmented': true,
        'mcp.task.id': session,
        'mcp.task.status': 'working',
        'mcp.tool.result.size': 80,
      });
    const poll = (
      task: string,
      status: string,
      tags: Record<string, TagValue> = {},
      hasError = false,
    ) =>
      call(
        undefined,
        '',
        {
          'mcp.method.name': 'tasks/get',
          'mcp.task.id': task,
          'mcp.task.status': status,
          ...tags,
        },
        hasError,
      );
    const settled = (...spans: SpanRecord[]) => {
      const report = analyzeMcpSessions(spans);
      return { session: report.sessions[0]!, stats: report.tools[0]!, report };
    };

    it('is running until a poll reports the outcome', () => {
      const { session, report } = settled(accept('t'), poll('t', 'working'));
      expect(session.outcome).toBe('running');
      expect(session.calls[0]!.running).toBe(true);
      expect(report.outcomes.running).toBe(1);
      expect(report.patterns[0]!.completionRate).toBe(0);
    });

    it('stays running while other calls finish', () => {
      const { session } = settled(accept('t'), call('t', 'search'));
      expect(session.outcome).toBe('running');
    });

    it('completes when the agent learns the result, which a later call can repeat', () => {
      const started = accept('t');
      const { session, stats } = settled(
        started,
        poll('t', 'working'),
        poll('t', 'completed'),
        call('t', 'export', args),
      );
      expect(session.outcome).toBe('completed');
      expect(session.calls[0]!.durationMs).toBe(2020);
      expect(stats).toMatchObject({ errorCount: 0, repeatedCalls: 1 });
      expect(stats).not.toHaveProperty('resultChars');
    });

    it.each([
      ['a failed task', 'failed', 'dependency'],
      ['a completed task holding a tool error', 'completed', 'timeout'],
    ])('fails on %s', (_, status, category) => {
      const { session, stats, report } = settled(
        accept('t'),
        poll('t', status, { 'mcp.failure.category': category }, true),
      );
      expect(session.outcome).toBe('failed');
      expect(stats.failures).toEqual({ [category]: 1 });
      expect(report.endedOn).toEqual([
        { tool: 'export', failureCategory: category, sessions: 1 },
      ]);
    });

    it('reports a cancelled task under its own category', () => {
      const { session, stats } = settled(accept('t'), poll('t', 'cancelled'));
      expect(session.outcome).toBe('failed');
      expect(stats.failures).toEqual({ cancelled: 1 });
    });

    it('is paused while the task waits on the user', () => {
      const { session } = settled(accept('t'), poll('t', 'input_required'));
      expect(session.outcome).toBe('paused');
    });

    it('keeps the first finished report and ignores a poll with no status', () => {
      const started = accept('t');
      const unanswered = poll('t', 'working', {}, true);
      delete unanswered.tags['mcp.task.status'];
      const { session } = settled(
        started,
        unanswered,
        poll('t', 'completed'),
        poll('t', 'completed'),
      );
      expect(session.outcome).toBe('completed');
      expect(session.calls[0]!.durationMs).toBe(2020);
    });
  });

  it('counts a call once when both client and server traced it', () => {
    const server = call('c', 'search_contacts');
    const client: SpanRecord = {
      ...server,
      spanId: 'client-span',
      tags: { ...server.tags, 'span.kind': 'client' },
    };
    server.parentSpanId = 'client-span';
    expect(
      analyzeMcpSessions([client, server]).sessions[0]!.calls,
    ).toHaveLength(1);
  });

  it('reports latency, failures, result size and repeats per tool', () => {
    const args = { 'gen_ai.tool.call.arguments': '{"q":"acme"}' };
    // A failure then the same call again is a retry, not a repeat.
    const failed = call(
      's',
      'search',
      { ...args, 'mcp.failure.category': 'timeout' },
      true,
    );
    const slow = call('s', 'search', { ...args, 'mcp.tool.result.size': 900 });
    slow.durationMs = 500;
    const spans = [
      failed,
      slow,
      call('s', 'search', { ...args, 'mcp.tool.result.size': '100' }),
      call('other', 'search', args),
      call(undefined, 'ping'),
    ];
    const { tools } = analyzeMcpSessions(spans);
    expect(tools.map((t) => t.tool)).toEqual(['search', 'ping']);
    expect(tools[0]).toMatchObject({
      count: 4,
      errorCount: 1,
      errorRate: 0.25,
      maxMs: 500,
      failures: { timeout: 1 },
      resultChars: { total: 1000, avg: 500, max: 900 },
      repeatedCalls: 1,
    });
    expect(tools[1]).not.toHaveProperty('resultChars');
    expect(tools[1]).not.toHaveProperty('repeatedCalls');

    const only = analyzeMcpSessions(spans, (s) => s.id === 'other').tools;
    expect(only.map((t) => [t.tool, t.count])).toEqual([['search', 1]]);
  });

  it('builds patterns from the sessions a filter keeps', () => {
    const spans = [call('k', 'a'), call('k', 'b'), call('d', 'a', {}, true)];
    const report = analyzeMcpSessions(spans, (s) => s.outcome === 'failed');
    expect(report.sessions.map((s) => s.id)).toEqual(['d']);
    expect(report.patterns).toHaveLength(1);
  });
});
