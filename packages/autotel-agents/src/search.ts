/**
 * Coding-agent history as something an agent can ask about: "which session
 * touched the retry logic?", "where did a tool fail?", "which replies claimed
 * success without running anything?". Answers come from the session model, so
 * they cover what the timeline still holds (it is ring-buffered) and only the
 * text the agent was allowed to export: prompts, replies and tool inputs are
 * each opt-in, and `textCaptured` says whether any were.
 */

import { accountingStatus } from './reduce';
import { filterSessions } from './usage';
import type { UsageFilter } from './usage';
import type { ResponseFlag } from './flags';
import type {
  AccountingStatus,
  AgentEvent,
  AgentEventType,
  AgentKind,
  AgentSession,
} from './types';

export interface SessionSearchFilter extends Pick<
  UsageFilter,
  'sessionId' | 'agent' | 'repository'
> {
  /** Case-insensitive text over prompts, replies, tool names and inputs, errors. */
  query?: string;
  /** Sessions returned, newest first. Default 10. */
  limit?: number;
}

export interface SearchHit {
  type: AgentEventType;
  timestamp: number;
  promptId?: string;
  /** The text around the match, at most ~160 characters. */
  snippet: string;
}

export interface FailedToolCall {
  tool: string;
  timestamp: number;
  promptId?: string;
  input?: string;
  error?: string;
}

export interface FlaggedReply extends ResponseFlag {
  timestamp: number;
  promptId?: string;
}

export interface SessionSearchResult {
  id: string;
  agent: AgentKind;
  repository?: { name: string; path?: string };
  firstSeen: number;
  lastSeen: number;
  prompts: number;
  apiRequests: number;
  costUsd: number;
  cost: AccountingStatus;
  /** Spend on side calls (titles, suggestions, summaries), inside `costUsd`. */
  sideCallCostUsd: number;
  hits: SearchHit[];
  failedTools: FailedToolCall[];
  flags: FlaggedReply[];
}

export interface SessionSearchReport {
  sessions: SessionSearchResult[];
  /** Sessions matching the filter before `limit`. */
  matched: number;
  /**
   * Whether any session searched held prompt, reply or tool-input text. When
   * false, an empty text search says nothing was captured, not that nothing
   * happened.
   */
  textCaptured: boolean;
  uncorrelatedSessions: number;
}

const PER_SESSION = 20;
const SNIPPET_RADIUS = 70;

function searchable(event: AgentEvent): string[] {
  return [
    event.promptText,
    event.responseText,
    event.tool?.name,
    event.toolInput,
    event.errorMessage,
    ...(event.request?.added ?? []).map((block) => block.text),
  ].filter((text): text is string => Boolean(text));
}

function snippet(text: string, at: number, length: number): string {
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(text.length, at + length + SNIPPET_RADIUS);
  const body = text.slice(start, end).replaceAll(/\s+/g, ' ');
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

function hitIn(event: AgentEvent, needle: string): SearchHit | undefined {
  for (const text of searchable(event)) {
    const at = text.toLowerCase().indexOf(needle);
    if (at === -1) continue;
    return {
      type: event.type,
      timestamp: event.timestamp,
      promptId: event.promptId,
      snippet: snippet(text, at, needle.length),
    };
  }
  return undefined;
}

function hasText(event: AgentEvent): boolean {
  return Boolean(
    event.promptText ||
    event.responseText ||
    event.toolInput ||
    event.request?.added?.some((block) => block.text),
  );
}

export function searchSessions(
  sessions: Iterable<AgentSession>,
  filter: SessionSearchFilter = {},
): SessionSearchReport {
  const { matched, uncorrelated } = filterSessions(sessions, filter);
  const needle = filter.query?.trim().toLowerCase();
  let textCaptured = false;
  const results: SessionSearchResult[] = [];

  for (const session of matched) {
    textCaptured ||= session.timeline.some(hasText);
    const hits: SearchHit[] = [];
    const failedTools: FailedToolCall[] = [];
    const flags: FlaggedReply[] = [];
    // Newest first by event time, not arrival: exporters deliver late, and
    // the latest occurrence is the one usually asked about.
    for (const event of session.timeline.toSorted(
      (a, b) => b.timestamp - a.timestamp,
    )) {
      if (needle && hits.length < PER_SESSION) {
        const hit = hitIn(event, needle);
        if (hit) hits.push(hit);
      }
      if (
        event.type === 'tool_result' &&
        event.success === false &&
        failedTools.length < PER_SESSION
      )
        failedTools.push({
          tool: event.tool?.name ?? 'tool',
          timestamp: event.timestamp,
          promptId: event.promptId,
          input: event.toolInput,
          error: event.errorMessage,
        });
      for (const flag of event.flags ?? [])
        if (flags.length < PER_SESSION)
          flags.push({
            ...flag,
            timestamp: event.timestamp,
            promptId: event.promptId,
          });
    }
    const idMatch =
      needle &&
      (session.id.toLowerCase().includes(needle) ||
        session.repository?.name.toLowerCase().includes(needle));
    if (needle && hits.length === 0 && !idMatch) continue;
    const { rollup } = session;
    results.push({
      id: session.id,
      agent: session.agent,
      repository: session.repository,
      firstSeen: session.firstSeen,
      lastSeen: session.lastSeen,
      prompts: rollup.prompts,
      apiRequests: rollup.apiRequests,
      costUsd: rollup.costUsd,
      cost: accountingStatus(rollup.apiRequests, rollup.unpricedRequests),
      sideCallCostUsd: rollup.sideCalls.costUsd,
      hits,
      failedTools,
      flags,
    });
  }

  return {
    sessions: results.slice(0, filter.limit ?? 10),
    matched: results.length,
    textCaptured,
    uncorrelatedSessions: uncorrelated,
  };
}
