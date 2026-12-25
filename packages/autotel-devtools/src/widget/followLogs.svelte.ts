/**
 * Every stored log a query matches, kept current as live ones arrive.
 *
 * Call it while a component initialises. Whatever `request` reads (a trace, a
 * time window) starts the read over when it changes. New live ids only queue
 * another read behind the one in flight: restarting it would mean that logs
 * arriving faster than it finishes keep it from ever finishing.
 */
import { untrack } from 'svelte';
import { queryLogs, type QueryTracesArgs } from './query-client';
import { httpBaseFromWsUrl } from './source-client';
import { connectionUrlSignal } from './store.svelte';
import type { LogData } from './types';

type LogRequest = Pick<QueryTracesArgs, 'query' | 'window'>;

export interface FollowLogsOptions {
  request: () => LogRequest;
  /**
   * The live logs that match, as one string. Ids, not a count: the live buffer
   * is capped, so a full one swaps lines without changing length.
   */
  liveIds: () => string;
  /** `null` when the receiver could not answer. */
  onRead: (logs: LogData[] | null, query: string) => void;
}

async function readEveryPage(
  request: LogRequest,
  baseUrl: string,
  signal: AbortSignal,
): Promise<LogData[] | null> {
  const logs: LogData[] = [];
  let cursor: string | undefined;
  do {
    const result = await queryLogs(
      { ...request, limit: 1000, cursor },
      { fetch: globalThis.fetch, baseUrl, signal },
    );
    if (result.status !== 'ok') return null;
    logs.push(...result.logs);
    cursor = result.nextCursor ?? undefined;
  } while (cursor);
  return logs;
}

export function followLogs({
  request: nextRequest,
  liveIds,
  onRead,
}: FollowLogsOptions): void {
  let refresh = $state(0);
  let inFlight = false;
  let queued = false;

  $effect(() => {
    void refresh;
    const request = nextRequest();
    const wsUrl = connectionUrlSignal.value;
    const baseUrl =
      (wsUrl ? httpBaseFromWsUrl(wsUrl) : null) ?? globalThis.location.origin;
    const controller = new AbortController();
    inFlight = true;
    queued = false;
    void readEveryPage(request, baseUrl, controller.signal).then((logs) => {
      if (controller.signal.aborted) return;
      inFlight = false;
      onRead(logs, request.query);
      if (queued) refresh++;
    });
    return () => controller.abort();
  });

  let seenIds: string | undefined;
  $effect(() => {
    const ids = liveIds();
    untrack(() => {
      if (seenIds !== undefined && ids !== seenIds) {
        if (inFlight) queued = true;
        else refresh++;
      }
      seenIds = ids;
    });
  });
}
