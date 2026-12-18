import { App, Tags } from 'aws-cdk-lib';

import { env } from '../src/order';
import { OrderFlowStack } from './stack';

// The account is named twice, so a profile that points elsewhere deploys nothing.
const account = env('E2E_ACCOUNT_ID');
if (process.env.CDK_DEFAULT_ACCOUNT !== account) {
  throw new Error('These credentials are not for E2E_ACCOUNT_ID.');
}

const app = new App();
const stack = new OrderFlowStack(app, 'AutotelE2E', {
  env: { account, region: process.env.CDK_DEFAULT_REGION },
});
Tags.of(stack).add('purpose', 'autotel-e2e');
