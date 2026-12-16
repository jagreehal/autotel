import { afterEach, expect, it, vi } from 'vitest';
import { flushRootTelemetry, init, shutdown, track } from 'autotel';
import { PostHogSubscriber } from './index';

afterEach(async () => {
  vi.unstubAllGlobals();
  await shutdown();
});

function start(fetch: () => Promise<Response>) {
  vi.stubGlobal('fetch', fetch);
  init({
    service: 'test',
    spanProcessors: [],
    subscribers: [
      new PostHogSubscriber({
        apiKey: 'phc_test',
        host: 'http://localhost:1',
        serverless: true,
        requestTimeout: 300,
      }),
    ],
  });
  // What a tool tracked, then the request's own event, with its $exception.
  track('order.saved', {});
  track('mcp.tool_call', {
    'gen_ai.tool.name': 'find',
    'mcp.call.is_error': true,
  });
}

it('has sent an MCP call to PostHog before the call is answered', async () => {
  let asked = 0;
  let answered = 0;
  start(async () => {
    asked++;
    await new Promise((resolve) => setTimeout(resolve, 50));
    answered++;
    return new Response('{"status":1}', { status: 200 });
  });
  await flushRootTelemetry({ withinRateLimit: true });
  const atAnswer = { asked, answered };
  expect(atAnswer.answered).toBeGreaterThan(0);
  expect(atAnswer.answered).toBe(atAnswer.asked);
  await shutdown();
  expect(asked).toBe(atAnswer.asked);
});

it('answers within one request timeout when PostHog hangs, however many calls end together', async () => {
  let release = () => {};
  const held = new Promise<Response>((resolve) => {
    release = () => resolve(new Response('{"status":1}', { status: 200 }));
  });
  start(() => held);
  const waits = await Promise.all(
    Array.from({ length: 8 }, async () => {
      track('mcp.tool_call', { 'gen_ai.tool.name': 'find' });
      const startedAt = performance.now();
      await flushRootTelemetry({ withinRateLimit: true });
      return performance.now() - startedAt;
    }),
  );
  release();
  expect(Math.max(...waits)).toBeLessThan(1000);
});
