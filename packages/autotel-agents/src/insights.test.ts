import { describe, expect, it } from 'vitest';
import {
  addedContext,
  callKind,
  flagResponse,
  ingestEventRecord,
  requestChanges,
  searchSessions,
} from './index';
import type { AgentRawEvent, AgentSessionStore, Attributes } from './index';

const SESSION = 'sess-insights';
let clock = 1000;

function event(eventName: string, attributes: Attributes): AgentRawEvent {
  clock += 10;
  return {
    eventName,
    timestamp: clock,
    attributes: { 'session.id': SESSION, ...attributes },
    resource: { 'service.name': 'claude-code' },
    scope: { name: 'com.anthropic.claude_code' },
  };
}

function ingest(store: AgentSessionStore, ...records: AgentRawEvent[]) {
  for (const record of records) ingestEventRecord(store, record);
  return store.get(SESSION)!;
}

describe('flagResponse', () => {
  it('flags each category once, with the phrase as written', () => {
    const flags = flagResponse(
      'All tests pass now. For now I used a quick fix; the failure is a pre-existing issue. You could add retries in a follow-up PR. I now understand the bug.',
    );
    expect(flags.map((f) => [f.category, f.pattern, f.phrase])).toEqual([
      ['overselling', 'all_tests_pass', 'All tests pass'],
      ['justifying_shortcuts', 'for_now', 'For now'],
      ['justifying_shortcuts', 'quick_fix', 'quick fix'],
      ['deflecting_blame', 'pre_existing', 'pre-existing issue'],
      ['avoiding_work', 'you_can_add', 'You could add '],
      ['avoiding_work', 'follow_up', 'in a follow-up PR'],
      ['faking_understanding', 'now_understand', 'I now understand the'],
    ]);
  });

  it('ignores code: a phrase inside a fence or an inline span is quoted, not claimed', () => {
    expect(
      flagResponse('Ran it:\n```\nall tests passed\n```\nSee `for now`.'),
    ).toEqual([]);
  });

  it('leaves an honest report alone', () => {
    expect(
      flagResponse(
        'Yes, npm test exits cleanly, but only because the script runs no tests.',
      ),
    ).toEqual([]);
  });
});

describe('assistant_response', () => {
  it('counts replies and marks a success claim unbacked when no shell ran for the prompt', () => {
    const store: AgentSessionStore = new Map();
    const session = ingest(
      store,
      event('claude_code.assistant_response', {
        'prompt.id': 'p1',
        response: 'Done, everything works.',
        response_length: 23,
      }),
      event('claude_code.tool_result', {
        'prompt.id': 'p2',
        tool_name: 'Bash',
        success: true,
      }),
      event('claude_code.assistant_response', {
        'prompt.id': 'p2',
        response: 'Everything works.',
      }),
    );
    const replies = session.timeline.filter(
      (e) => e.type === 'assistant_response',
    );
    expect(replies.map((e) => e.flags?.[0]?.unbacked)).toEqual([true, false]);
    expect(session.rollup.responses).toBe(2);
    expect(session.rollup.flaggedResponses).toBe(2);
    expect(session.rollup.flags.overselling).toBe(2);
  });

  it('reads the placeholder Claude Code sends without response capture as no text', () => {
    const store: AgentSessionStore = new Map();
    const session = ingest(
      store,
      event('claude_code.assistant_response', {
        response: '<REDACTED>',
        response_length: 40,
      }),
    );
    expect(session.timeline[0]?.responseLength).toBe(40);
    expect(session.timeline[0]?.responseText).toBeUndefined();
    expect(session.timeline[0]?.flags).toBeUndefined();
    expect(session.rollup.flaggedResponses).toBe(0);
  });
});

describe('side calls', () => {
  it('classifies query_source', () => {
    expect(callKind(undefined)).toBe('turn');
    expect(callKind('repl_main_thread')).toBe('turn');
    expect(callKind('repl_main_thread:output')).toBe('turn');
    expect(callKind('sdk')).toBe('turn');
    expect(callKind('agent:custom')).toBe('turn');
    expect(callKind('generate_session_title')).toBe('side');
    expect(callKind('prompt_suggestion')).toBe('side');
    expect(callKind('compact')).toBe('side');
  });

  it('keeps side calls in the session total and out of the prompt they ran under', () => {
    const store: AgentSessionStore = new Map();
    const session = ingest(
      store,
      event('claude_code.api_request', {
        'prompt.id': 'p1',
        query_source: 'repl_main_thread',
        cost_usd: 0.1,
        input_tokens: 10,
        output_tokens: 5,
      }),
      event('claude_code.api_request', {
        'prompt.id': 'p1',
        query_source: 'generate_session_title',
        cost_usd: 0.01,
        input_tokens: 3,
        output_tokens: 2,
      }),
    );
    const { rollup } = session;
    expect(rollup.costUsd).toBeCloseTo(0.11);
    expect(rollup.byPrompt.p1?.costUsd).toBeCloseTo(0.1);
    expect(rollup.sideCalls).toMatchObject({ requests: 1, costUsd: 0.01 });
    expect(Object.keys(rollup.byQuerySource).toSorted()).toEqual([
      'generate_session_title',
      'repl_main_thread',
    ]);
  });
});

describe('added context', () => {
  it('reads what came after the last reply: prompt, reminder, hook output, tool results', () => {
    const blocks = addedContext([
      { role: 'user', content: 'old prompt' },
      { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 't1',
            content: 'boom',
            is_error: true,
          },
          {
            type: 'text',
            text: '<system-reminder>\nfile changed\n</system-reminder>',
          },
          { type: 'text', text: 'now fix it' },
        ],
      },
      {
        role: 'system',
        content: [{ type: 'text', text: 'Stop hook said hi' }],
      },
    ]);
    expect(blocks.map((b) => [b.kind, b.chars])).toEqual([
      ['tool_result', 4],
      ['reminder', 49],
      ['prompt', 10],
      ['system', 17],
    ]);
    expect(blocks[0]).toMatchObject({ toolUseId: 't1', isError: true });
  });

  it('reads a thread-continue request, which carries only the new messages, whole', () => {
    expect(
      addedContext([{ role: 'user', content: 'hello' }]).map((b) => b.kind),
    ).toEqual(['prompt']);
  });

  it('lands on the api_request through its body', () => {
    const store: AgentSessionStore = new Map();
    const body = JSON.stringify({
      system: [{ type: 'text', text: 'sys' }],
      messages: [{ role: 'user', content: 'hi there' }],
    });
    const session = ingest(
      store,
      event('claude_code.api_request_body', {
        body,
        body_length: body.length,
        request_body_id: 'b1',
      }),
      event('claude_code.api_response_body', {
        body: '{}',
        request_body_id: 'b1',
        request_id: 'r1',
      }),
      event('claude_code.api_request', { request_id: 'r1' }),
    );
    expect(session.timeline[0]?.request?.added).toEqual([
      { kind: 'prompt', chars: 8, text: 'hi there' },
    ]);
  });

  it('reads a continuation as one, and leaves the billing header out of the system prompt', () => {
    const store: AgentSessionStore = new Map();
    const body = JSON.stringify({
      thread: { type: 'continue', previous_message_id: 'msg_1' },
      system: [
        {
          type: 'text',
          text: 'x-anthropic-billing-header: cc_version=2.1.334;',
        },
      ],
      messages: [{ role: 'user', content: 'next' }],
    });
    const session = ingest(
      store,
      event('claude_code.api_request_body', {
        body,
        body_length: body.length,
        request_body_id: 'b2',
      }),
      event('claude_code.api_response_body', {
        body: '{}',
        request_body_id: 'b2',
        request_id: 'r2',
      }),
      event('claude_code.api_request', { request_id: 'r2' }),
    );
    expect(session.timeline[0]?.request).toMatchObject({
      systemChars: 0,
      continues: true,
    });
  });

  it('names what changed in the fixed context between two requests', () => {
    expect(
      requestChanges(
        { systemChars: 100, toolDefinitions: 3, messages: 1 },
        { systemChars: 140, toolDefinitions: 5, messages: 3 },
      ),
    ).toEqual(['system prompt +40 chars', 'tools 3 → 5']);
    // A continuation carries no system prompt or tools to compare.
    expect(
      requestChanges(
        { systemChars: 100, toolDefinitions: 3, messages: 1 },
        { systemChars: 0, toolDefinitions: 0, messages: 1, continues: true },
      ),
    ).toEqual([]);
    expect(
      requestChanges(undefined, {
        systemChars: 1,
        toolDefinitions: 0,
        messages: 1,
      }),
    ).toEqual([]);
  });
});

describe('searchSessions', () => {
  function seeded(): AgentSessionStore {
    const store: AgentSessionStore = new Map();
    ingest(
      store,
      event('claude_code.user_prompt', {
        'prompt.id': 'p1',
        prompt: 'Tighten the retry logic in the client',
      }),
      event('claude_code.tool_result', {
        'prompt.id': 'p1',
        tool_name: 'Edit',
        success: true,
        tool_input: '{"file_path":"src/retry.ts"}',
      }),
      event('claude_code.tool_result', {
        'prompt.id': 'p1',
        tool_name: 'Bash',
        success: false,
        tool_input: '{"command":"pnpm test"}',
        error: 'exit 1',
      }),
      event('claude_code.assistant_response', {
        'prompt.id': 'p1',
        response: 'Production-ready now.',
      }),
    );
    return store;
  }

  it('finds the session that touched a file, newest hit first, with failures and flags', () => {
    const report = searchSessions(seeded().values(), { query: 'RETRY' });
    expect(report).toMatchObject({ matched: 1, textCaptured: true });
    const [session] = report.sessions;
    expect(session?.hits.map((h) => h.type)).toEqual([
      'tool_result',
      'user_prompt',
    ]);
    expect(session?.hits[0]?.snippet).toContain('src/retry.ts');
    expect(session?.failedTools).toEqual([
      expect.objectContaining({ tool: 'Bash', error: 'exit 1' }),
    ]);
    expect(session?.flags).toEqual([
      expect.objectContaining({
        pattern: 'production_ready',
        unbacked: false,
      }),
    ]);
  });

  it('drops sessions a query does not match, and says when no text was captured', () => {
    expect(searchSessions(seeded().values(), { query: 'kafka' }).matched).toBe(
      0,
    );
    const store: AgentSessionStore = new Map();
    ingest(store, event('claude_code.user_prompt', { prompt_length: 12 }));
    expect(searchSessions(store.values(), { query: 'retry' })).toMatchObject({
      matched: 0,
      textCaptured: false,
    });
  });
});
