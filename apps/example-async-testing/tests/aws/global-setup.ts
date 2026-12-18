import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TestProject } from 'vitest/node';

import {
  runCleanup,
  startLocalServices,
  type Cleanup,
} from '../local-services';

interface StackOutputs {
  OrdersUrl: string;
  OrdersName: string;
  BillingLogGroup: string;
  NotificationsLogGroup: string;
  ServerlessSpyWsUrl: string;
}

/** Test the stack that `pnpm deploy:aws` created. */
export default async function setup(project: TestProject) {
  if (process.env.AWS_ENDPOINT_URL) {
    throw new Error('AWS_ENDPOINT_URL is set: unset it to test on AWS.');
  }
  const file = path.resolve(import.meta.dirname, '../../cdk-outputs.json');
  // SAFETY: `cdk deploy` writes this file from the outputs in infra/stack.ts.
  const { AutotelE2E: stack } = JSON.parse(readFileSync(file, 'utf8')) as {
    AutotelE2E: StackOutputs;
  };

  const cleanup: Cleanup = [];
  const teardown = () => runCleanup(cleanup);
  try {
    await startLocalServices(project, cleanup, {
      queue: stack.OrdersName,
      queueUrl: stack.OrdersUrl,
      logGroups: [stack.BillingLogGroup, stack.NotificationsLogGroup],
      slack: 4,
      // Lambda logs reach CloudWatch about every 9 seconds.
      settleMs: 15_000,
    });
    project.provide('spyUrl', stack.ServerlessSpyWsUrl);
    return teardown;
  } catch (error) {
    await teardown();
    throw error;
  }
}
