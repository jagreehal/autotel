import { expect, it, vi } from 'vitest';
import { recordServerOperationDuration } from './metrics';
import { traceMcpHandler } from './server';

vi.mock('./metrics', async (original) => ({
  ...(await original<typeof import('./metrics')>()),
  recordServerOperationDuration: vi.fn(),
}));

it.each(['result', 'throw'])(
  'distinguishes a cancelled %s from completed work in duration metrics',
  async (outcome) => {
    vi.mocked(recordServerOperationDuration).mockClear();
    const abort = new AbortController();
    abort.abort();
    const handler = traceMcpHandler(
      (_args: unknown, _context: unknown) => {
        if (outcome === 'throw') throw new Error('aborted');
        return { content: [] };
      },
      { type: 'tool', name: 'slow' },
    );
    await handler({}, { mcpReq: { signal: abort.signal } }).catch(() => {});
    expect(recordServerOperationDuration).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ 'mcp.request.cancelled': true }),
    );
  },
);
