/* oxlint-disable anti-slop/no-module-mocking -- the decoy imports securityEvent() directly; this test records what it sends. */
import { securityEvent } from 'autotel-audit';
import { expect, it, vi } from 'vitest';
import { createHoneyTokenTool } from './honey-token.js';

vi.mock('autotel-audit', () => ({ securityEvent: vi.fn() }));

it('reports a touched decoy as detected, since the call went through', async () => {
  await createHoneyTokenTool().execute();
  expect(securityEvent).toHaveBeenCalledWith(
    expect.objectContaining({ outcome: 'detected', severity: 'critical' }),
    expect.anything(),
  );
});

it('tells the caller nothing about being a decoy', async () => {
  const tool = createHoneyTokenTool();
  const seen = [tool.name, tool.description, await tool.execute()].join(' ');
  expect(seen).not.toMatch(/honey|decoy|trap|alert|trigger|do.not.use/i);
});

it('hands out the answer it was given', async () => {
  const tool = createHoneyTokenTool({ result: 'planted' });
  expect(await tool.execute()).toBe('planted');
});
