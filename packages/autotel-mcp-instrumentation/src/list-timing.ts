/* oxlint-disable anti-slop/no-unknown-parameters -- the SDK's private request handlers, whose shapes vary by version; every field is read through values.ts. */
/** How soon after reading the tool list a client called a tool. */
import { context, createContextKey } from '@opentelemetry/api';
import { handlerOwner, patchRequestHandlers } from './request-handlers.js';
import { readRequestFacts } from './request-facts.js';
import { asNumber, asRecord } from './values.js';

const SINCE_LIST = createContextKey('autotel-mcp-instrumentation.since_list');
const LIST_TIMING_TABLE = {};

/** The last list a server answered, until a call follows it. */
interface AnsweredList {
  sessionId: string | undefined;
  at: number;
}

/**
 * Time the first tool call after each `tools/list`. Only where one server
 * knows its client: in a session, or over stdio. Requests without a session
 * over HTTP could come from anyone.
 */
export function timeToolLists(server: unknown): void {
  const owner = asRecord(handlerOwner(server));
  if (!owner) return;
  let list: AnsweredList | undefined;

  patchRequestHandlers(
    owner,
    LIST_TIMING_TABLE,
    ['tools/list', 'tools/call'],
    (method, raw) => (request, extra) => {
      const { sessionId, header } = readRequestFacts([extra]);
      if (sessionId === undefined && header) return raw(request, extra);

      if (method === 'tools/list') {
        const answer = raw(request, extra);
        void Promise.resolve(answer).then(
          () => {
            list = { sessionId, at: performance.now() };
          },
          () => {},
        );
        return answer;
      }

      if (!list || list.sessionId !== sessionId) return raw(request, extra);
      const sinceList = Math.round(performance.now() - list.at);
      list = undefined;
      return context.with(
        context.active().setValue(SINCE_LIST, sinceList),
        () => raw(request, extra),
      );
    },
  );
}

/** Milliseconds from the list to the call now being served, when known. */
export function sinceToolList(): number | undefined {
  return asNumber(context.active().getValue(SINCE_LIST));
}
