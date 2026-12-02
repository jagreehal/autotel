/**
 * Facts from the raw request and response bodies Claude Code exports with
 * `OTEL_LOG_RAW_API_BODIES=1`: the Anthropic Messages API JSON, as a string
 * attribute named `body`.
 *
 * The response body is small and complete. The request body is cut at 60 KB,
 * so a request past that yields its size and nothing else.
 */

import { bool, num, str } from './attrs';
import type {
  AgentEvent,
  Attributes,
  AttrValue,
  ContextBlock,
  RequestContents,
} from './types';

/** A parsed JSON object, read field by field through the attribute coercers. */
type JsonObject = Attributes;

function parseObject(text: string | undefined): JsonObject | undefined {
  if (!text) return undefined;
  try {
    return asObject(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function asObject(value: AttrValue | undefined): JsonObject | undefined {
  return value instanceof Object && !Array.isArray(value) ? value : undefined;
}

function list(value: AttrValue | undefined): AttrValue[] {
  return Array.isArray(value) ? value : [];
}

/** Request-body facts: the size always, the shape when the body is whole. */
export function readRequestBody(
  attrs: Attributes,
): Pick<AgentEvent, 'requestBytes' | 'request'> {
  const requestBytes = num(attrs, 'body_length');
  if (bool(attrs, 'body_truncated')) {
    return { requestBytes };
  }
  const body = parseObject(str(attrs, 'body'));
  if (!body) return { requestBytes };
  const messages = list(body.messages);
  const request: RequestContents = {
    systemChars: list(body.system).reduce<number>((total, block) => {
      const text = str(asObject(block) ?? {}, 'text') ?? '';
      // Per-request metadata Claude Code puts in a system block, not prompt.
      return text.startsWith(BILLING_HEADER) ? total : total + text.length;
    }, 0),
    toolDefinitions: list(body.tools).length,
    messages: messages.length,
    added: addedContext(messages),
  };
  if (str(asObject(body.thread) ?? {}, 'type') === 'continue')
    request.continues = true;
  return { requestBytes, request };
}

const BILLING_HEADER = 'x-anthropic-billing-header:';

/** Text kept per context block: enough to recognise it, not the whole file. */
export const CONTEXT_TEXT_LIMIT = 2000;

function textOf(content: AttrValue | undefined): string {
  const text = str({ content: content ?? null }, 'content');
  if (text !== undefined) return text;
  return list(content)
    .map((block) => str(asObject(block) ?? {}, 'text') ?? '')
    .join('\n');
}

function block(
  kind: ContextBlock['kind'],
  text: string,
  extra: Partial<ContextBlock> = {},
): ContextBlock {
  return {
    kind,
    chars: text.length,
    text: text.slice(0, CONTEXT_TEXT_LIMIT),
    ...extra,
  };
}

function userBlock(text: string): ContextBlock {
  return block(
    text.trimStart().startsWith('<system-reminder>') ? 'reminder' : 'prompt',
    text,
  );
}

/**
 * What this request added to the conversation: everything after the model's
 * last reply. Claude Code sends a whole conversation on some requests and only
 * the new messages on others (`thread: continue`); either way the blocks after
 * the last assistant message are the ones this request put in front of the
 * model: the prompt, the reminders and hook output Claude Code attached, and
 * the tool results.
 */
export function addedContext(messages: AttrValue[]): ContextBlock[] {
  const lastReply = messages.findLastIndex(
    (message) => str(asObject(message) ?? {}, 'role') === 'assistant',
  );
  const added: ContextBlock[] = [];
  for (const message of messages.slice(lastReply + 1)) {
    const object = asObject(message) ?? {};
    const role = str(object, 'role');
    const content = object.content;
    if (role === 'system') {
      added.push(block('system', textOf(content)));
      continue;
    }
    const text = str(object, 'content');
    if (text !== undefined) {
      added.push(userBlock(text));
      continue;
    }
    for (const part of list(content).map((value) => asObject(value) ?? {})) {
      const type = str(part, 'type');
      if (type === 'text') added.push(userBlock(str(part, 'text') ?? ''));
      else if (type === 'tool_result')
        added.push(
          block('tool_result', textOf(part.content), {
            toolUseId: str(part, 'tool_use_id'),
            isError: bool(part, 'is_error') === true ? true : undefined,
          }),
        );
      else added.push({ kind: 'other', chars: 0, text: type });
    }
  }
  return added;
}

/**
 * How a request's fixed context differs from the one before it on the same
 * conversation: the system prompt and the tools on offer. A plugin, skill,
 * MCP server or CLAUDE.md edit shows up here as a change between two turns.
 */
export function requestChanges(
  previous: RequestContents | undefined,
  current: RequestContents | undefined,
): string[] {
  // A continuation sends no system prompt or tools: the server keeps them, so
  // its sizes say nothing about a change.
  if (!previous || !current || previous.continues || current.continues)
    return [];
  const changes: string[] = [];
  const system = current.systemChars - previous.systemChars;
  if (system !== 0)
    changes.push(`system prompt ${system > 0 ? '+' : ''}${system} chars`);
  if (current.toolDefinitions !== previous.toolDefinitions)
    changes.push(
      `tools ${previous.toolDefinitions} → ${current.toolDefinitions}`,
    );
  return changes;
}

/** Response-body facts: why it stopped, what it spent, which tools it called. */
export function readResponseBody(
  attrs: Attributes,
): Pick<
  AgentEvent,
  | 'stopReason'
  | 'thinkingTokens'
  | 'cacheWrite1hTokens'
  | 'cacheWrite5mTokens'
  | 'toolUses'
  | 'serviceTier'
> {
  const body = parseObject(str(attrs, 'body'));
  if (!body) return {};
  const usage = asObject(body.usage) ?? {};
  const cacheCreation = asObject(usage.cache_creation) ?? {};
  const toolUses = list(body.content)
    .map((block) => asObject(block) ?? {})
    .filter((block) => str(block, 'type') === 'tool_use')
    .flatMap((block) => str(block, 'name') ?? []);
  return {
    stopReason: str(body, 'stop_reason'),
    thinkingTokens: num(
      asObject(usage.output_tokens_details) ?? {},
      'thinking_tokens',
    ),
    cacheWrite1hTokens: num(cacheCreation, 'ephemeral_1h_input_tokens'),
    cacheWrite5mTokens: num(cacheCreation, 'ephemeral_5m_input_tokens'),
    toolUses,
    serviceTier: str(usage, 'service_tier'),
  };
}
