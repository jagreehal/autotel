import { flush, init, shutdown, trace } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { afterEach, expect, it } from 'vitest';
import { createDecoyCredential } from './decoys.js';

afterEach(async () => {
  await shutdown();
});

it('reports the planted value and never records it', async () => {
  const exporter = new InMemorySpanExporter();
  init({ service: 'api', spanExporters: [exporter] });
  const decoy = createDecoyCredential({
    name: 'legacy-admin-key',
    value: 'planted-value-1',
  });

  const matched = await trace.run('sign-in', async () => [
    decoy.matches('a real key'),
    decoy.matches('planted-value-1'),
  ]);
  await flush();

  expect(matched).toEqual([false, true]);
  const [span] = exporter.getFinishedSpans();
  expect(span?.attributes).toMatchObject({
    'security.event': 'decoy.touched',
    'security.severity': 'critical',
    'security.target_id': 'legacy-admin-key',
  });
  expect(JSON.stringify(span?.attributes)).not.toContain('planted-value-1');
});

it('refuses an empty value, which every blank credential would match', () => {
  expect(() => createDecoyCredential({ name: 'x', value: '' })).toThrow(
    'needs a value',
  );
});
