import { Command, Option } from 'commander';
import {
  toTraceSearchQuery,
  toSpanSearchQuery,
  type TraceQueryInput,
  type SpanQueryInput,
} from 'autotel-mcp';
import { runInvestigate, type InvestigateFlags } from './runtime';
import {
  addBackendFlags,
  addTimeWindowFlags,
  backendFlagsFromOpts,
  intArg,
} from './cli-helpers';
import { runQueryMetrics, runQueryLogs } from './signals';
import { boolOpt, enumOpt, numberOpt, stringOpt } from '../../lib/opts.js';
import { asString } from '../../lib/values.js';

const STATUS_CODES = ['OK', 'ERROR', 'UNSET'] as const;

export type QueryTracesFlags = InvestigateFlags & TraceQueryInput;
export type QuerySpansFlags = InvestigateFlags & SpanQueryInput;

export async function runQueryTraces(flags: QueryTracesFlags): Promise<void> {
  await runInvestigate('query traces', flags, async (backend) =>
    backend.searchTraces(toTraceSearchQuery(flags)),
  );
}

export async function runQuerySpans(flags: QuerySpansFlags): Promise<void> {
  await runInvestigate('query spans', flags, async (backend) =>
    backend.searchSpans(toSpanSearchQuery(flags)),
  );
}

export async function runTraceGet(
  flags: InvestigateFlags & { traceId: string },
): Promise<void> {
  await runInvestigate('trace get', flags, async (backend) =>
    backend.getTrace(flags.traceId),
  );
}

export async function runTraceSummary(
  flags: InvestigateFlags & { traceId: string },
): Promise<void> {
  await runInvestigate('trace summary', flags, async (backend) =>
    backend.summarizeTrace(flags.traceId),
  );
}

export function registerQueryCommands(program: Command): void {
  const queryCmd = new Command('query').description(
    'Query traces, spans, metrics, or logs (JSON)',
  );

  const tracesCmd = addTimeWindowFlags(new Command('traces'))
    .description('Search traces by service, op, status, tags, time, error')
    .option('--error-only', 'Only traces with errors')
    .addOption(
      new Option('--status-code <code>', 'OK | ERROR | UNSET').choices(
        STATUS_CODES,
      ),
    )
    .option('--min-duration-ms <n>', 'Minimum duration', intArg)
    .option('--max-duration-ms <n>', 'Maximum duration', intArg)
    .option('--gen-ai-provider <name>', 'gen_ai.provider.name')
    .option('--gen-ai-request-model <name>', 'gen_ai.request.model')
    .option('--gen-ai-response-model <name>', 'gen_ai.response.model')
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runQueryTraces({
        ...backendFlagsFromOpts(o),
        serviceName: stringOpt(o, 'serviceName'),
        operationName: stringOpt(o, 'operationName'),
        lookbackMinutes: numberOpt(o, 'lookbackMinutes'),
        from: stringOpt(o, 'from'),
        to: stringOpt(o, 'to'),
        limit: numberOpt(o, 'limit'),
        errorOnly: boolOpt(o, 'errorOnly'),
        statusCode: enumOpt(o, 'statusCode', STATUS_CODES),
        minDurationMs: numberOpt(o, 'minDurationMs'),
        maxDurationMs: numberOpt(o, 'maxDurationMs'),
        genAiProvider: stringOpt(o, 'genAiProvider'),
        genAiRequestModel: stringOpt(o, 'genAiRequestModel'),
        genAiResponseModel: stringOpt(o, 'genAiResponseModel'),
      });
    });

  const spansCmd = addTimeWindowFlags(new Command('spans'))
    .description('Search individual spans by service/op/status/tags/duration')
    .option('--error-only', 'Only spans with errors')
    .addOption(
      new Option('--status-code <code>', 'OK | ERROR | UNSET').choices(
        STATUS_CODES,
      ),
    )
    .option('--min-duration-ms <n>', 'Minimum span duration', intArg)
    .option('--max-duration-ms <n>', 'Maximum span duration', intArg)
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runQuerySpans({
        ...backendFlagsFromOpts(o),
        serviceName: stringOpt(o, 'serviceName'),
        operationName: stringOpt(o, 'operationName'),
        lookbackMinutes: numberOpt(o, 'lookbackMinutes'),
        from: stringOpt(o, 'from'),
        to: stringOpt(o, 'to'),
        limit: numberOpt(o, 'limit'),
        errorOnly: boolOpt(o, 'errorOnly'),
        statusCode: enumOpt(o, 'statusCode', STATUS_CODES),
        minDurationMs: numberOpt(o, 'minDurationMs'),
        maxDurationMs: numberOpt(o, 'maxDurationMs'),
      });
    });

  const metricsCmd = addTimeWindowFlags(new Command('metrics'))
    .description('List metric series')
    .option('--metric-name <name>', 'Filter by metric name')
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runQueryMetrics({
        ...backendFlagsFromOpts(o),
        metricName: stringOpt(o, 'metricName'),
        serviceName: stringOpt(o, 'serviceName'),
        lookbackMinutes: numberOpt(o, 'lookbackMinutes'),
        from: stringOpt(o, 'from'),
        to: stringOpt(o, 'to'),
        limit: numberOpt(o, 'limit'),
      });
    });

  const logsCmd = addTimeWindowFlags(new Command('logs'))
    .description('Search logs')
    .option('--trace-id <id>', 'Filter by trace id')
    .option('--span-id <id>', 'Filter by span id')
    .option('--severity-text <text>', 'Severity text')
    .option('--text <text>', 'Free-text search')
    .option(
      '--ask <question>',
      'Rank the logs found by a yes/no question a model answers (sends them, redacted, to --model)',
    )
    .option(
      '--model <id>',
      "With --ask: AI Gateway model id, called through your project's ai package (env: AI_GATEWAY_API_KEY)",
    )
    .option(
      '--dry-run',
      'With --ask: count model calls and tokens, send nothing',
    )
    .action(async function (this: Command) {
      const o = this.optsWithGlobals();
      await runQueryLogs({
        ...backendFlagsFromOpts(o),
        serviceName: stringOpt(o, 'serviceName'),
        traceId: stringOpt(o, 'traceId'),
        spanId: stringOpt(o, 'spanId'),
        severityText: stringOpt(o, 'severityText'),
        text: stringOpt(o, 'text'),
        ask: asString(o.ask),
        model: stringOpt(o, 'model'),
        dryRun: boolOpt(o, 'dryRun'),
        lookbackMinutes: numberOpt(o, 'lookbackMinutes'),
        from: stringOpt(o, 'from'),
        to: stringOpt(o, 'to'),
        limit: numberOpt(o, 'limit'),
      });
    });

  addBackendFlags(queryCmd);
  queryCmd.addCommand(tracesCmd);
  queryCmd.addCommand(spansCmd);
  queryCmd.addCommand(metricsCmd);
  queryCmd.addCommand(logsCmd);
  program.addCommand(queryCmd);
}

export function registerTraceCommands(program: Command): void {
  const traceLookupCmd = new Command('trace').description(
    'Trace lookup commands (JSON)',
  );
  const getCmd = new Command('get')
    .description('Get a trace by ID')
    .argument('<traceId>', 'Trace ID')
    .action(async function (this: Command, traceId: string) {
      await runTraceGet({
        ...backendFlagsFromOpts(this.optsWithGlobals()),
        traceId,
      });
    });
  const summaryCmd = new Command('summary')
    .description('Compact incident-friendly trace summary')
    .argument('<traceId>', 'Trace ID')
    .action(async function (this: Command, traceId: string) {
      await runTraceSummary({
        ...backendFlagsFromOpts(this.optsWithGlobals()),
        traceId,
      });
    });
  addBackendFlags(traceLookupCmd);
  traceLookupCmd.addCommand(getCmd);
  traceLookupCmd.addCommand(summaryCmd);
  program.addCommand(traceLookupCmd);
}
