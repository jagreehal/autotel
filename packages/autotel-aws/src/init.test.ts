/* oxlint-disable anti-slop/no-module-mocking -- init() imports autotel's init directly; this records the config it passes. */
import { afterEach, expect, it, vi } from 'vitest';
import { getAWSResourceDetectors, init } from './index';

const autotelInit = vi.hoisted(() => vi.fn());
vi.mock('autotel', async (actual) => ({
  ...(await actual<typeof import('autotel')>()),
  init: autotelInit,
}));

afterEach(() => {
  autotelInit.mockClear();
  vi.unstubAllEnvs();
});

it('puts the Lambda function on every span with autoDetectResources', async () => {
  vi.stubEnv('AWS_EXECUTION_ENV', 'AWS_Lambda_nodejs24.x');
  vi.stubEnv('AWS_LAMBDA_FUNCTION_NAME', 'orders');
  await init({ service: 'test', autoDetectResources: { ec2: false } });

  const { resourceDetectors } = autotelInit.mock.calls[0]![0];
  expect(resourceDetectors).toHaveLength(3);
  const detected = resourceDetectors.map(
    (d: { detect(): { attributes?: object } }) => d.detect().attributes,
  );
  expect(detected).toContainEqual(
    expect.objectContaining({ 'faas.name': 'orders' }),
  );
});

it('leaves detection to autotel unless asked, and passes headers on', async () => {
  await init({ service: 'test', headers: { 'x-api-key': 'k' } });
  const config = autotelInit.mock.calls[0]![0];
  expect(config.resourceDetectors).toBeUndefined();
  expect(config.headers).toEqual({ 'x-api-key': 'k' });
});

it('returns every AWS detector by default', async () => {
  expect(await getAWSResourceDetectors()).toHaveLength(4);
});
