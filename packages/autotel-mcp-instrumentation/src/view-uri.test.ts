import { expect, it, vi } from 'vitest';
import { recordServerOperationDuration } from './metrics';
import { instrumentMcpServer } from './server';

vi.mock('./metrics', async (original) => ({
  ...(await original<typeof import('./metrics')>()),
  recordServerOperationDuration: vi.fn(),
}));

it.each([
  ['ui://views/card.html?v=abc', 'ui://views/card.html'],
  ['https://example.com/a?id=1', 'https://example.com/a?id=1'],
])('labels the duration of %s with %s', async (uri, label) => {
  let read: any;
  const server = instrumentMcpServer({
    registerResource: (...args: any[]) => (read = args.at(-1)),
  } as any);
  server.registerResource('card', uri, {}, async () => ({ contents: [] }));
  await read(new URL(uri), {});

  expect(recordServerOperationDuration).toHaveBeenLastCalledWith(
    expect.any(Number),
    expect.objectContaining({ 'mcp.resource.uri': label }),
  );
});
