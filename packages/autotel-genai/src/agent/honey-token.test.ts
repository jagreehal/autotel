/* oxlint-disable anti-slop/no-module-mocking -- the decoy imports securityEvent() directly; this test records what it sends. */
import { securityEvent } from 'autotel-audit';
import { expect, it, vi } from 'vitest';
import { createHoneyTokenTool } from './honey-token.js';

vi.mock('autotel-audit', () => ({ securityEvent: vi.fn() }));

it('reports a touched decoy as detected, since the call went through', async () => {
  const { triggered } = await createHoneyTokenTool().execute();
  expect(triggered).toBe(true);
  expect(securityEvent).toHaveBeenCalledWith(
    expect.objectContaining({ outcome: 'detected', severity: 'critical' }),
    expect.anything(),
  );
});
