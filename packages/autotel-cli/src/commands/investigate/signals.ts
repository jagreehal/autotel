import {
  toMetricSearchQuery,
  toLogSearchQuery,
  type MetricsQueryInput,
  type LogsQueryInput,
} from 'autotel-mcp';
import { AutotelError, AutotelErrorCodes } from '../../lib/errors';
import { askLogs, estimateAsk, loadDecide, type Decide } from './ask-logs';
import { runInvestigate, type InvestigateFlags } from './runtime';

export type QueryMetricsFlags = InvestigateFlags & MetricsQueryInput;
export interface AskFlags {
  /** A yes/no question a decision model answers about each log. */
  ask?: string;
  /** The AI Gateway model id that answers it. */
  model?: string;
  /** Print what the run would cost instead of calling the model. */
  dryRun?: boolean;
}
export type QueryLogsFlags = InvestigateFlags & LogsQueryInput & AskFlags;

export async function runQueryMetrics(flags: QueryMetricsFlags): Promise<void> {
  await runInvestigate('query metrics', flags, async (backend) =>
    backend.listMetrics(toMetricSearchQuery(flags)),
  );
}

function invalidFlag(message: string): AutotelError {
  return new AutotelError({
    type: 'validation',
    code: AutotelErrorCodes.E_INVALID_FLAG,
    message: `autotel query logs: ${message}`,
  });
}

export async function runQueryLogs(
  flags: QueryLogsFlags,
  /** Replaces the project's AI SDK in tests. */
  decide?: Decide,
): Promise<void> {
  const { ask: question, model, dryRun } = flags;
  await runInvestigate('query logs', flags, async (backend) => {
    if (question === undefined) {
      if (model !== undefined) throw invalidFlag('--model needs --ask');
      if (dryRun) throw invalidFlag('--dry-run needs --ask');
    } else if (question.trim() === '') {
      throw invalidFlag('--ask needs a question');
    } else if (model === undefined && !dryRun) {
      throw invalidFlag('--ask needs --model <id>, or --dry-run');
    }
    const found = await backend.searchLogs(toLogSearchQuery(flags));
    // An unsupported search explains itself; ranking its no logs would not.
    if (question === undefined || found.unsupported) return found;
    if (dryRun || model === undefined) return estimateAsk(found, question);
    return askLogs(found, {
      question,
      model,
      decide: decide ?? loadDecide(process.cwd()),
    });
  });
}
