/* oxlint-disable anti-slop/no-module-mocking -- the signer imports the credential chain on demand. */
import { describe, expect, it, vi } from 'vitest';
import { signCloudWatchOtlpRequest } from './sigv4';

vi.mock('@aws-sdk/credential-providers', () => ({
  fromNodeProviderChain: () => async () => {
    throw new Error('Could not load credentials from any providers');
  },
}));

describe('signCloudWatchOtlpRequest', () => {
  it("passes on the provider chain's own error when it finds no credentials", async () => {
    await expect(
      signCloudWatchOtlpRequest({
        url: 'https://xray.eu-west-1.amazonaws.com/v1/traces',
        body: new Uint8Array(),
        region: 'eu-west-1',
        signal: 'traces',
      }),
    ).rejects.toThrow('Could not load credentials from any providers');
  });
});
