import type { Meta, StoryObj } from '@storybook/svelte-vite';
import { expect, userEvent } from 'storybook/test';
import FeatureFlagCohorts from './FeatureFlagCohorts.svelte';
import { connectionUrlSignal } from '../store.svelte';

const meta = {
  title: 'Views/FeatureFlagCohorts',
  component: FeatureFlagCohorts,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof FeatureFlagCohorts>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Decisions: Story = {
  beforeEach: () => {
    const original = globalThis.fetch;
    const connection = connectionUrlSignal.value;
    connectionUrlSignal.value = 'ws://localhost:4318/ws';
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          truncated: false,
          rows: [
            {
              key: 'new-checkout',
              service: 'api',
              variant: 'control',
              evaluations: 120,
              spans: 100,
              errors: 1,
              errorRate: 0.01,
              p95Ms: 42,
              traceIds: ['control-trace'],
            },
            {
              key: 'new-checkout',
              service: 'api',
              variant: 'treatment',
              evaluations: 80,
              spans: 70,
              errors: 7,
              errorRate: 0.1,
              p95Ms: 180,
              traceIds: ['treatment-trace'],
            },
            {
              key: 'bulk-payments',
              service: 'api',
              value: false,
              evaluations: 24,
              spans: 24,
              errors: 0,
              errorRate: 0,
              p95Ms: 18,
              traceIds: ['off-trace'],
            },
            {
              key: 'fx-transfers',
              service: 'api',
              reason: 'unknown',
              evaluations: 3,
              spans: 0,
              errors: 0,
              errorRate: null,
              p95Ms: null,
              traceIds: [],
            },
          ],
        }),
      );
    return () => {
      globalThis.fetch = original;
      connectionUrlSignal.value = connection;
    };
  },
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Compare flag decisions' }),
    );
    await expect(await canvas.findByText('treatment')).toBeInTheDocument();
    await expect(canvas.getByText('false')).toBeInTheDocument();
    await expect(canvas.getByText('unavailable')).toBeInTheDocument();
  },
};
