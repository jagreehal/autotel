import { createRequire } from 'node:module';
import * as path from 'node:path';
import { createAttributeRedactor } from 'autotel/attribute-redacting-processor';
import type { TelemetryBackend } from 'autotel-mcp';
import { AutotelError, AutotelErrorCodes } from '../../lib/errors';
import { asNumber, asString, readProperty } from '../../lib/values.js';

type LogSearchResult = Awaited<ReturnType<TelemetryBackend['searchLogs']>>;
type LogRecord = LogSearchResult['items'][number];
type LogAttributes = NonNullable<LogRecord['attributes']>;

/** What the model reads for one log: cut down and redacted. */
export interface LogState {
  severity: string;
  body: string;
  service?: string;
  attributes: LogAttributes;
}

/** The parts of the AI SDK's `experimental_decide` this command uses. */
export type Decide = (options: {
  model: string;
  state: LogState;
  questions: { ask: { type: 'boolean'; instructions: string } };
  maxRetries: number;
  abortSignal: AbortSignal;
}) => Promise<{
  answers: { ask: { probability: number } };
  usage: { inputTokens?: number };
}>;

export interface AskLogsResult {
  question: string;
  model: string;
  /** Logs the search returned, and how many matched it in the backend. */
  searched: number;
  totalCount: number;
  /** Most likely yes first. Logs the model declined to judge are left out. */
  answers: Array<{ probability: number; log: LogRecord }>;
  calls: number;
  /** Logs that took the verdict of an alike log, without a call. */
  shared: number;
  refused: number;
  inputTokens: number;
}

/** What a run would cost, without making a call. */
export interface AskLogsEstimate {
  question: string;
  searched: number;
  totalCount: number;
  calls: number;
  /** Approximate: models tokenize differently. */
  inputTokens: number;
}

/* Fitted to the input tokens typesafe-ai/jev reports. */
const CALL_TOKENS = 253;
const STATE_CHARS_PER_TOKEN = 1.7;
const QUESTION_CHARS_PER_TOKEN = 4;

const CALL_TIMEOUT_MS = 15_000;
const MAX_CONCURRENT_CALLS = 8;
const MAX_STRING = 256;
const STACK_LINES = 3;
const STACK_KEY = /stack(?:_?trace)?$/i;

const redact = createAttributeRedactor('strict');

function shrink(key: string, text: string): string {
  const lines = STACK_KEY.test(key) ? text.split('\n') : [];
  const head =
    lines.length > STACK_LINES ? lines.slice(0, STACK_LINES).join('\n') : text;
  const cut =
    head.length > MAX_STRING
      ? `${head.slice(0, MAX_STRING)}… ${head.length - MAX_STRING} more characters`
      : head;
  return lines.length > STACK_LINES
    ? `${cut}\n… ${lines.length - STACK_LINES} more lines`
    : cut;
}

/**
 * Redacted once more as free text, which only an error's own keys are by
 * default: this leaves the machine, so `note: "password=…"` counts too.
 */
function redactAsText(text: string): string {
  return String(redact('message', text));
}

/**
 * The state sent for one log. Redacted before it is cut, so a secret cannot
 * survive by losing the part that identifies it.
 */
export function askState(log: LogRecord): LogState {
  const attributes: LogAttributes = {};
  for (const [key, value] of Object.entries(log.attributes ?? {})) {
    const safe = redact(key, value, log.attributes);
    // A number or boolean the redactor left alone keeps its type.
    attributes[key] =
      safe === value && asString(value) === undefined
        ? value
        : shrink(key, redactAsText(String(safe)));
  }
  const state: LogState = {
    severity: log.severityText,
    body: shrink('body', redactAsText(log.body)),
    attributes,
  };
  if (log.serviceName !== undefined) state.service = log.serviceName;
  return state;
}

/** Unique to each log by construction, so never what a question is about. */
const PER_LOG = /^(?:trace|span|parent_?span|request)[._]?id$/i;
/** Measurements that vary by a few units between identical logs. */
const MEASURED = /duration|(?:_ms|Ms|[._]tokens|Tokens)$/;

/**
 * Logs with one fingerprint share one model call. Durations and token counts
 * count to two significant figures, so 412ms and 419ms are alike and 412ms and
 * 490ms are not; everything else must match exactly.
 */
export function askFingerprint(log: LogRecord): string {
  const attributes = Object.entries(log.attributes ?? {})
    .filter(([key]) => !PER_LOG.test(key))
    .map(([key, value]) => {
      const measured = MEASURED.test(key) ? asNumber(value) : undefined;
      if (measured === undefined || measured < 100) return [key, value];
      const step = 10 ** (Math.floor(Math.log10(measured)) - 1);
      return [key, Math.floor(measured / step) * step];
    });
  return JSON.stringify([
    log.severityText,
    log.body,
    log.serviceName,
    Object.fromEntries(attributes),
  ]);
}

function groupAlike(logs: LogRecord[]): LogRecord[][] {
  const groups = new Map<string, LogRecord[]>();
  for (const log of logs) {
    const key = askFingerprint(log);
    const group = groups.get(key);
    if (group) group.push(log);
    else groups.set(key, [log]);
  }
  return [...groups.values()];
}

export function estimateAsk(
  found: LogSearchResult,
  question: string,
): AskLogsEstimate {
  const groups = groupAlike(found.items);
  const chars = groups.reduce(
    (sum, [log]) => sum + JSON.stringify(askState(log!)).length,
    0,
  );
  const perCall =
    CALL_TOKENS + Math.ceil(question.length / QUESTION_CHARS_PER_TOKEN);
  return {
    question,
    searched: found.items.length,
    totalCount: found.totalCount,
    calls: groups.length,
    inputTokens: Math.round(
      groups.length * perCall + chars / STATE_CHARS_PER_TOKEN,
    ),
  };
}

/**
 * The `ai` package of the project the command runs in: the CLI ships no AI SDK,
 * and picks no model or provider for you.
 */
export function loadDecide(projectRoot: string): Decide {
  let decide: Decide | undefined;
  let reason = 'this version of ai has no experimental_decide';
  try {
    decide = createRequire(path.join(projectRoot, 'package.json'))(
      'ai',
    ).experimental_decide;
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  if (!decide)
    throw new AutotelError({
      type: 'environment',
      code: AutotelErrorCodes.E_ASK_UNAVAILABLE,
      message: `--ask needs the AI SDK in this project: ${reason.split('\n')[0]}`,
      fix: "Install it with your package manager, for example: npm install 'ai@^7.1.21'",
    });
  return decide;
}

/**
 * Ask a yes/no question about each log and rank them by the probability of yes.
 *
 * A failed call ends the run, since a ranking must cover each log. A refusal
 * concerns one log and leaves out that log alone.
 */
export async function askLogs(
  found: LogSearchResult,
  options: { question: string; model: string; decide: Decide },
): Promise<AskLogsResult> {
  const { question, model, decide } = options;
  const groups = groupAlike(found.items);
  const stop = new AbortController();
  // By group, so logs of equal probability keep the order of the search.
  const answers: AskLogsResult['answers'][] = [];
  let refused = 0;
  let inputTokens = 0;

  async function askGroup(index: number, group: LogRecord[]): Promise<void> {
    try {
      const { answers: verdict, usage } = await decide({
        model,
        state: askState(group[0]!),
        questions: { ask: { type: 'boolean', instructions: question } },
        maxRetries: 1,
        abortSignal: AbortSignal.any([
          stop.signal,
          AbortSignal.timeout(CALL_TIMEOUT_MS),
        ]),
      });
      inputTokens += usage.inputTokens ?? 0;
      const { probability } = verdict.ask;
      answers[index] = group.map((log) => ({ probability, log }));
    } catch (error) {
      // By name: the class belongs to whichever copy of ai the project has.
      if (readProperty(error, 'name') === 'AI_DecisionRefusalError') {
        refused += group.length;
        return;
      }
      stop.abort();
      // Once its own retries run out, the AI SDK wraps the failure in another error.
      const failure = readProperty(error, 'lastError') ?? error;
      throw new AutotelError({
        type: 'runtime',
        code: AutotelErrorCodes.E_ASK_FAILED,
        message: `--ask stopped at model call ${index + 1} of ${groups.length}: ${error instanceof Error ? error.message : String(error)}`,
        retryable:
          readProperty(failure, 'isRetryable') === true ||
          readProperty(failure, 'name') === 'TimeoutError',
      });
    }
  }

  const queue = groups.entries();
  async function worker(): Promise<void> {
    for (const [index, group] of queue) {
      if (stop.signal.aborted) return;
      await askGroup(index, group);
    }
  }
  await Promise.all(Array.from({ length: MAX_CONCURRENT_CALLS }, worker));

  return {
    question,
    model,
    searched: found.items.length,
    totalCount: found.totalCount,
    answers: answers.flat().toSorted((a, b) => b.probability - a.probability),
    calls: groups.length,
    shared: found.items.length - groups.length,
    refused,
    inputTokens,
  };
}
