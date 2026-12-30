import { afterAll, describe, expect, it } from 'vitest';
import { init } from './init';
import { createMemoryExporter } from './memory-exporter';
import { flush, shutdown } from './shutdown';
import { trace } from './functional';

/**
 * Outside production, init() masks URL query values, credential keys and what
 * the built-in value patterns match, since staging exports to real backends too.
 */
describe('default redaction outside production', () => {
  const exporter = createMemoryExporter();
  init({
    service: 'query-redaction-test',
    environment: 'staging',
    spanExporters: [exporter],
  });
  afterAll(() => shutdown());

  it('keeps names, masks values, and leaves other attributes alone', async () => {
    await trace.run('GET /search', async (ctx) => {
      ctx.setAttributes({
        'url.query': 'q=shoes&token=secret123',
        'url.full': 'https://shop.example/search?q=shoes&token=secret123',
        'user.email': 'a@b.c',
      });
    });
    await flush();
    const span = exporter.findSpan('GET /search');
    expect(span?.attributes['url.query']).toBe('q=REDACTED&token=REDACTED');
    expect(span?.attributes['url.full']).toBe(
      'https://shop.example/search?q=REDACTED&token=REDACTED',
    );
    expect(span?.attributes['user.email']).toBe('a@b.c');
  });

  it('masks built-in value patterns and credential keys', async () => {
    await trace.run('POST /signup', async (ctx) => {
      ctx.setAttributes({
        note: 'ada@example.com 4111 1111 1111 1111',
        'user.password': 'hunter2',
        'gen_ai.tool.call.arguments': '{"password":"hunter2","id":"BA117"}',
      });
    });
    await flush();
    const span = exporter.findSpan('POST /signup');
    expect(span?.attributes.note).toBe('a***@***.com ****1111');
    expect(span?.attributes['user.password']).toBe('[REDACTED]');
    expect(span?.attributes['gen_ai.tool.call.arguments']).toBe(
      '{"password":"[REDACTED]","id":"BA117"}',
    );
  });
});
