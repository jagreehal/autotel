import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DeleteRuleCommand,
  EventBridgeClient,
  PutRuleCommand,
  PutTargetsCommand,
  RemoveTargetsCommand,
} from '@aws-sdk/client-eventbridge';
import {
  AddPermissionCommand,
  CreateFunctionCommand,
  DeleteFunctionCommand,
  LambdaClient,
  waitUntilFunctionActiveV2,
} from '@aws-sdk/client-lambda';
import {
  CreateQueueCommand,
  DeleteQueueCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import { build } from 'esbuild';
import type { TestProject } from 'vitest/node';

import { runCleanup, startLocalServices, type Cleanup } from './local-services';

const root = path.resolve(import.meta.dirname, '..');
const name = `order-flow-${Date.now()}`;

/** The suite creates and deletes resources, so it runs on an emulator only. */
function assertEmulator() {
  const endpoint = process.env.AWS_ENDPOINT_URL ?? '';
  if (!/^https?:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(endpoint)) {
    throw new Error(
      `AWS_ENDPOINT_URL must be a local emulator, got "${endpoint}". See README.md.`,
    );
  }
}

async function zipLambda(): Promise<Buffer> {
  const dir = mkdtempSync(path.join(tmpdir(), name));
  try {
    await build({
      entryPoints: [path.join(root, 'src/notifications.ts')],
      outfile: path.join(dir, 'index.mjs'),
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'esm',
      logLevel: 'error',
      banner: {
        js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
      },
    });
    execFileSync('zip', ['-q', 'fn.zip', 'index.mjs'], { cwd: dir });
    return readFileSync(path.join(dir, 'fn.zip'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export default async function setup(project: TestProject) {
  assertEmulator();
  const cleanup: Cleanup = [];
  const teardown = () => runCleanup(cleanup);

  try {
    const sqs = new SQSClient({});
    const lambda = new LambdaClient({});
    const events = new EventBridgeClient({});

    const { QueueUrl = '' } = await sqs.send(
      new CreateQueueCommand({ QueueName: name }),
    );
    cleanup.push(() => sqs.send(new DeleteQueueCommand({ QueueUrl })));

    const { FunctionArn } = await lambda.send(
      new CreateFunctionCommand({
        FunctionName: name,
        Runtime: 'nodejs22.x',
        Handler: 'index.handler',
        Role: 'arn:aws:iam::000000000000:role/emulator',
        Timeout: 15,
        Code: { ZipFile: await zipLambda() },
      }),
    );
    cleanup.push(() =>
      lambda.send(new DeleteFunctionCommand({ FunctionName: name })),
    );
    await waitUntilFunctionActiveV2(
      { client: lambda, maxWaitTime: 60 },
      { FunctionName: name },
    );
    await lambda.send(
      new AddPermissionCommand({
        FunctionName: name,
        StatementId: 'events',
        Action: 'lambda:InvokeFunction',
        Principal: 'events.amazonaws.com',
      }),
    );

    // The run's own source, so a rule left by another run never matches.
    const source = name;
    await events.send(
      new PutRuleCommand({
        Name: name,
        EventPattern: JSON.stringify({ source: [source] }),
      }),
    );
    cleanup.push(() => events.send(new DeleteRuleCommand({ Name: name })));
    await events.send(
      new PutTargetsCommand({
        Rule: name,
        Targets: [{ Id: 'notifications', Arn: FunctionArn }],
      }),
    );
    cleanup.push(() =>
      events.send(
        new RemoveTargetsCommand({ Rule: name, Ids: ['notifications'] }),
      ),
    );

    await startLocalServices(project, cleanup, {
      queue: name,
      queueUrl: QueueUrl,
      logGroups: [`/aws/lambda/${name}`],
      slack: 1,
      settleMs: 3000,
      // Several workers, so a slow order never holds up another test's.
      workers: { count: 3, eventSource: source },
    });
    return teardown;
  } catch (error) {
    await teardown();
    throw error;
  }
}
