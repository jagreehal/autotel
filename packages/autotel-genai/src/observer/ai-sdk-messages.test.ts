import { describe, expect, it } from 'vitest';
import {
  contentToGenAiMessage,
  promptToGenAiMessages,
  toolsToGenAiDefinitions,
} from './ai-sdk-messages.js';

describe('promptToGenAiMessages', () => {
  it('splits system messages into systemInstructions and maps string content', () => {
    const result = promptToGenAiMessages([
      { role: 'system', content: 'Be terse.' },
      { role: 'user', content: 'Hi' },
    ]);
    expect(result).toEqual({
      messages: [{ role: 'user', parts: [{ type: 'text', content: 'Hi' }] }],
      systemInstructions: [{ type: 'text', content: 'Be terse.' }],
    });
  });

  it('maps tool calls and tool results to GenAI part types', () => {
    const result = promptToGenAiMessages([
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'let me check' },
          {
            type: 'tool-call',
            toolCallId: 't1',
            toolName: 'weather',
            input: { city: 'SF' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 't1',
            toolName: 'weather',
            output: { tempC: 18 },
          },
        ],
      },
    ]);
    expect(result.messages).toEqual([
      {
        role: 'assistant',
        parts: [
          { type: 'text', content: 'let me check' },
          {
            type: 'tool_call',
            id: 't1',
            name: 'weather',
            arguments: { city: 'SF' },
          },
        ],
      },
      {
        role: 'tool',
        parts: [
          { type: 'tool_call_response', id: 't1', response: { tempC: 18 } },
        ],
      },
    ]);
    expect(result.systemInstructions).toBeUndefined();
  });

  it('references media by modality + mime type without inlining bytes', () => {
    const result = promptToGenAiMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'what is this?' },
          { type: 'image', mediaType: 'image/png', data: 'BYTES' },
        ],
      },
    ]);
    expect(result.messages[0]!.parts).toEqual([
      { type: 'text', content: 'what is this?' },
      { type: 'blob', modality: 'image', mime_type: 'image/png' },
    ]);
  });

  it('returns empty for no messages', () => {
    expect(promptToGenAiMessages()).toEqual({ messages: [] });
    expect(promptToGenAiMessages([])).toEqual({ messages: [] });
  });
});

describe('contentToGenAiMessage', () => {
  it('builds one assistant message with finish_reason from output parts', () => {
    const message = contentToGenAiMessage(
      [
        { type: 'reasoning', text: 'thinking' },
        { type: 'text', text: 'Paris.' },
      ],
      'stop',
    );
    expect(message).toEqual({
      role: 'assistant',
      parts: [
        { type: 'reasoning', content: 'thinking' },
        { type: 'text', content: 'Paris.' },
      ],
      finish_reason: 'stop',
    });
  });

  it('returns undefined for empty content', () => {
    expect(contentToGenAiMessage()).toBeUndefined();
    expect(contentToGenAiMessage([])).toBeUndefined();
  });
});

describe('spec message shapes', () => {
  it('leaves the role unset when the API supplies none', () => {
    const result = promptToGenAiMessages([{ content: 'Hi' }]);
    expect(result.messages).toEqual([
      { parts: [{ type: 'text', content: 'Hi' }] },
    ]);
    expect(result.messages[0]).not.toHaveProperty('role');
  });

  it('maps provider-executed tool calls to server tool parts', () => {
    const message = contentToGenAiMessage([
      {
        type: 'tool-call',
        toolCallId: 'ws_1',
        toolName: 'web_search',
        input: { query: 'otel' },
        providerExecuted: true,
      },
      {
        type: 'tool-result',
        toolCallId: 'ws_1',
        toolName: 'web_search',
        output: [{ url: 'https://opentelemetry.io' }],
        providerExecuted: true,
      },
    ]);
    expect(message?.parts).toEqual([
      {
        type: 'server_tool_call',
        id: 'ws_1',
        name: 'web_search',
        server_tool_call: { type: 'web_search', arguments: { query: 'otel' } },
      },
      {
        type: 'server_tool_call_response',
        id: 'ws_1',
        server_tool_call_response: {
          type: 'web_search',
          output: [{ url: 'https://opentelemetry.io' }],
        },
      },
    ]);
  });

  it('maps prepared tools to gen_ai.tool.definitions', () => {
    const schema = { type: 'object', properties: { city: { type: 'string' } } };
    expect(
      toolsToGenAiDefinitions([
        {
          type: 'function',
          name: 'weather',
          description: 'Current weather',
          inputSchema: schema,
        },
        {
          type: 'provider',
          id: 'openai.web_search',
          name: 'web_search',
          args: {},
        },
      ]),
    ).toEqual([
      {
        type: 'function',
        name: 'weather',
        description: 'Current weather',
        parameters: schema,
      },
      { type: 'openai.web_search', name: 'web_search' },
    ]);
    expect(toolsToGenAiDefinitions([])).toBeUndefined();
  });
});
