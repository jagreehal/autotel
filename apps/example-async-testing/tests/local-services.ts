import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
  CloudWatchLogsClient,
  paginateFilterLogEvents,
} from '@aws-sdk/client-cloudwatch-logs';
import { attachDevtoolsRoutes, DevtoolsServer } from 'autotel-devtools/server';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    apiUrl: string;
    receiverUrl: string;
    queue: string;
    /** How much longer than the emulator this target takes. */
    slack: number;
    /** Longer than the slowest span takes to reach the receiver. */
    settleMs: number;
    /** Where serverless-spy publishes, on AWS only. */
    spyUrl: string;
  }
}

export type Cleanup = Array<() => void | Promise<object | void>>;

/** Run every step, newest first, then report the ones that failed. */
export async function runCleanup(cleanup: Cleanup) {
  const errors: unknown[] = [];
  for (const undo of cleanup.toReversed()) {
    try {
      await undo();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'Cleanup failed');
}

async function startReceiver() {
  const server = createServer();
  const devtools = new DevtoolsServer({ server });
  attachDevtoolsRoutes(server, devtools);
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  // SAFETY: a server listening on a host and port has an AddressInfo.
  const address = server.address() as AddressInfo;
  return { devtools, url: `http://127.0.0.1:${address.port}` };
}

/** Start a service and wait for its first message. */
async function start(file: string, env: Record<string, string>) {
  const child = fork(path.join(import.meta.dirname, '../src', file), {
    execArgv: ['--import', 'tsx'],
    env: { ...process.env, ...env },
  });
  const message = await new Promise<{ port?: number }>((resolve, reject) => {
    child.once('message', (value: { port?: number }) => resolve(value));
    child.once('exit', (code) => reject(new Error(`${file} exited: ${code}`)));
  });
  return { child, port: message.port };
}

/** Copy the spans the Lambdas log to the receiver, until stopped. */
function forwardLambdaSpans(
  receiverUrl: string,
  logGroups: string[],
  intervalMs: number,
) {
  const logs = new CloudWatchLogsClient({});
  const startTime = Date.now();
  const sent = new Set<string>();
  let stopped = false;
  let failure: unknown;

  const forward = async (logGroupName: string) => {
    const pages = paginateFilterLogEvents(
      { client: logs },
      { logGroupName, startTime },
    );
    for await (const page of pages) {
      for (const { eventId = '', message = '' } of page.events ?? []) {
        const body = /OTLP ({.*})/.exec(message)?.[1];
        if (!body || sent.has(eventId)) continue;
        const response = await fetch(`${receiverUrl}/v1/traces`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        });
        if (!response.ok) {
          throw new Error(
            `The receiver answered ${response.status} to ${body}`,
          );
        }
        sent.add(eventId);
      }
    }
  };

  const done = (async () => {
    while (!stopped) {
      for (const logGroup of logGroups) {
        try {
          await forward(logGroup);
        } catch (error) {
          // The emulator creates the log group with the first invocation.
          if (!(
            error instanceof Error && error.name === 'ResourceNotFoundException'
          )) {
            console.error(`Reading ${logGroup} failed:`, error);
            failure = error;
            stopped = true;
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  })();
  return async () => {
    stopped = true;
    await done;
    if (failure) throw failure;
  };
}

/** Start the receiver, the API and any billing workers on this machine. */
export async function startLocalServices(
  project: TestProject,
  cleanup: Cleanup,
  options: {
    queue: string;
    queueUrl: string;
    logGroups: string[];
    slack: number;
    settleMs: number;
    /** Billing workers to run here, and the source they publish under. */
    workers?: { count: number; eventSource: string };
  },
) {
  const { devtools, url: receiverUrl } = await startReceiver();
  cleanup.push(() => devtools.close());

  const env = {
    OTLP_ENDPOINT: receiverUrl,
    ORDERS_QUEUE_URL: options.queueUrl,
    EVENT_SOURCE: options.workers?.eventSource ?? '',
    // Export promptly: a trace counts as settled after a quiet period.
    OTEL_BSP_SCHEDULE_DELAY: '100',
  };
  const api = await start('api.ts', env);
  cleanup.push(() => void api.child.kill());
  for (let i = 0; i < (options.workers?.count ?? 0); i++) {
    const worker = await start('billing.ts', env);
    cleanup.push(() => void worker.child.kill());
  }
  cleanup.push(
    forwardLambdaSpans(receiverUrl, options.logGroups, 250 * options.slack),
  );

  project.provide('apiUrl', `http://127.0.0.1:${api.port}`);
  project.provide('receiverUrl', receiverUrl);
  project.provide('queue', options.queue);
  project.provide('slack', options.slack);
  project.provide('settleMs', options.settleMs);
}
