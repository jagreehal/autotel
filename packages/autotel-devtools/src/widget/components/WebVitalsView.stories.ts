import type { Meta, StoryObj } from '@storybook/svelte-vite';
import WebVitalsView from './WebVitalsView.svelte';
import { makeVital } from './__fixtures__/webVitals';
import type { LogData } from '../types';

// Catalogue only — no assertions. Behavioural claims belong in the paired
// `__tests__/WebVitalsView.test.ts`.

const meta = {
  title: 'Views/WebVitals',
  component: WebVitalsView,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof WebVitalsView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Stub `fetch` for the story and restore it on teardown. */
function respondWith(logs: LogData[]) {
  return () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ logs, nextCursor: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    return () => {
      globalThis.fetch = real;
    };
  };
}

export const EveryRating: Story = {
  beforeEach: respondWith([
    makeVital('lcp', 4300, {
      attributes: { 'browser.web_vital.target': 'img.hero' },
    }),
    makeVital('inp', 240),
    makeVital('cls', 0.02),
    makeVital('fcp', 1200),
    makeVital('ttfb', 210),
    makeVital('lcp', 1800, { attributes: { 'app.screen.name': '/' } }),
  ]),
};

export const Empty: Story = { beforeEach: respondWith([]) };
