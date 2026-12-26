import type { Meta, StoryObj } from '@storybook/svelte-vite';
import IssueTrail from './IssueTrail.svelte';
import { configureIssuesClient } from '../issues-client';

// Catalogue only — no assertions. Behaviour is covered through the Errors tab
// in `__tests__/ErrorsView.issues.test.ts`.

const T0 = 1_760_000_000_000;

const meta = {
  title: 'Errors/IssueTrail',
  component: IssueTrail,
  parameters: { layout: 'padded' },
  beforeEach: () => {
    configureIssuesClient('http://receiver.test', async () =>
      Response.json({
        breadcrumbs: [
          { timestamp: T0, category: 'navigation', message: 'opened checkout' },
          { timestamp: T0 + 900, category: 'ui', message: 'click Pay now' },
        ],
        logs: [
          { timestamp: T0 + 950, severity: 'INFO', body: 'checkout started' },
          { timestamp: T0 + 1200, severity: 'ERROR', body: 'card declined' },
        ],
      }),
    );
    return () =>
      configureIssuesClient(null, (...args) => globalThis.fetch(...args));
  },
} satisfies Meta<typeof IssueTrail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StepsAndLogs: Story = {
  args: { fingerprint: 'f1', firstSeen: T0, lastSeen: T0 },
};
