// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import FeatureFlagCohorts from '../components/FeatureFlagCohorts.svelte';
import {
  clearAllData,
  connectionUrlSignal,
  selectedTabSignal,
  selectedTraceIdSignal,
} from '../store.svelte';

afterEach(() => {
  cleanup();
  clearAllData();
  vi.unstubAllGlobals();
  connectionUrlSignal.value = null;
});

it('compares boolean off and unavailable decisions with unknown outcomes kept visible', async () => {
  connectionUrlSignal.value = 'ws://localhost:4318/ws';
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            truncated: true,
            rows: [
              {
                key: 'checkout',
                service: 'api',
                value: false,
                evaluations: 4,
                spans: 2,
                errors: 1,
                errorRate: 0.5,
                p95Ms: 40,
                traceIds: ['t'],
              },
              {
                key: 'missing',
                service: 'api',
                reason: 'unknown',
                evaluations: 1,
                spans: 0,
                errors: 0,
                errorRate: null,
                p95Ms: null,
                traceIds: [],
              },
            ],
          }),
        ),
    ),
  );
  render(FeatureFlagCohorts);
  await fireEvent.click(
    screen.getByRole('button', { name: 'Compare flag decisions' }),
  );
  expect(await screen.findByText('checkout')).toBeTruthy();
  expect(screen.getByText('false')).toBeTruthy();
  expect(screen.getByText('50.0%')).toBeTruthy();
  expect(screen.getByText('40.0 ms')).toBeTruthy();
  expect(screen.getByText('unavailable')).toBeTruthy();
  expect(screen.getByText(/Limited to 20,000/)).toBeTruthy();
});

it('distinguishes empty evaluation history from a failed request', async () => {
  connectionUrlSignal.value = 'ws://localhost:4318/ws';
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ rows: [], truncated: false })),
    )
    .mockResolvedValueOnce(new Response('{}', { status: 500 }));
  vi.stubGlobal('fetch', fetch);
  render(FeatureFlagCohorts);
  await fireEvent.click(
    screen.getByRole('button', { name: 'Compare flag decisions' }),
  );
  expect(await screen.findByText(/No flag decisions/)).toBeTruthy();
  await fireEvent.click(
    screen.getByRole('button', { name: 'Compare flag decisions' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain('500');
});

it('opens evidence in the Traces tab when invoked from Compare', async () => {
  connectionUrlSignal.value = 'ws://localhost:4318/ws';
  selectedTabSignal.value = 'compare';
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            truncated: false,
            rows: [
              {
                key: 'checkout',
                service: 'api',
                value: true,
                evaluations: 1,
                spans: 1,
                errors: 0,
                errorRate: 0,
                p95Ms: 40,
                traceIds: ['evidence-trace'],
              },
            ],
          }),
        ),
    ),
  );
  render(FeatureFlagCohorts);
  await fireEvent.click(
    screen.getByRole('button', { name: 'Compare flag decisions' }),
  );
  await fireEvent.click(
    await screen.findByRole('button', { name: 'Open trace' }),
  );
  expect(selectedTraceIdSignal.value).toBe('evidence-trace');
  expect(selectedTabSignal.value).toBe('traces');
});
