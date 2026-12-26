/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/svelte';
import WebVitalsView from '../components/WebVitalsView.svelte';
import { makeVital } from '../components/__fixtures__/webVitals';
import {
  connectionUrlSignal,
  logsSignal,
  timeWindowSignal,
} from '../store.svelte';
import { DEFAULT_SELECTION } from '../timeWindow';

beforeEach(() => {
  connectionUrlSignal.value = 'ws://127.0.0.1:4318/ws';
});

afterEach(() => {
  cleanup();
  connectionUrlSignal.value = null;
  logsSignal.value = [];
  timeWindowSignal.value = DEFAULT_SELECTION;
  vi.unstubAllGlobals();
});

function answer(...pages: unknown[]) {
  const fetchFn = vi.fn();
  for (const page of pages) {
    fetchFn.mockResolvedValueOnce(
      new Response(JSON.stringify(page), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

describe('WebVitalsView', () => {
  it('reads every page of results and shows the median with its rating', async () => {
    const fetchFn = answer(
      { logs: [makeVital('lcp', 5000)], nextCursor: 'next' },
      { logs: [makeVital('lcp', 6000)], nextCursor: null },
    );
    render(WebVitalsView);

    expect(await screen.findByText('5500 ms')).toBeTruthy();
    expect(screen.getByText('poor, median of 2')).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('reads once more after a burst that arrived mid-read', async () => {
    let finishFirst!: (response: Response) => void;
    const reply = (value: number) =>
      Response.json({ logs: [makeVital('lcp', value)], nextCursor: null });
    const fetchFn = vi
      .fn()
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => (finishFirst = resolve)),
      )
      .mockImplementation(async () => reply(7000));
    vi.stubGlobal('fetch', fetchFn);
    render(WebVitalsView);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledOnce());

    for (const value of [6000, 7000]) {
      logsSignal.value = [makeVital('lcp', value)];
      await tick();
    }
    expect(fetchFn).toHaveBeenCalledOnce();

    finishFirst(reply(5000));
    expect(await screen.findByText('7000 ms')).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('finishes a paginated read when another live measurement arrives', async () => {
    let finishPage!: (response: Response) => void;
    const pendingPage = new Promise<Response>((resolve) => {
      finishPage = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ logs: [makeVital('lcp', 5000)], nextCursor: 'next' }),
      )
      .mockReturnValueOnce(pendingPage)
      // Further refreshes are slow while live telemetry continues to arrive.
      .mockImplementation(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    render(WebVitalsView);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    logsSignal.value = [makeVital('lcp', 6000)];
    // Let the live notification reach the component before the last page arrives.
    await new Promise((resolve) => setTimeout(resolve, 0));
    finishPage(Response.json({ logs: [], nextCursor: null }));
    expect(await screen.findByText('5000 ms')).toBeTruthy();
  });

  it('drops the read in flight when the window changes', async () => {
    const fetchFn = vi
      .fn()
      .mockReturnValueOnce(new Promise<Response>(() => {}))
      .mockImplementation(async () =>
        Response.json({ logs: [makeVital('lcp', 3000)], nextCursor: null }),
      );
    vi.stubGlobal('fetch', fetchFn);
    render(WebVitalsView);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledOnce());

    timeWindowSignal.value = { type: 'preset', preset: '15m' };
    expect(await screen.findByText('3000 ms')).toBeTruthy();
    expect(fetchFn.mock.calls[0]![1].signal.aborted).toBe(true);
  });

  it('opens a measurement to say what the browser blamed', async () => {
    answer({
      logs: [
        makeVital('lcp', 5000, {
          attributes: { 'browser.web_vital.target': 'img.hero' },
        }),
      ],
      nextCursor: null,
    });
    render(WebVitalsView);

    await fireEvent.click(await screen.findByText('5000 ms'));
    expect(await screen.findByText('img.hero')).toBeTruthy();
  });

  it('says how to get data when there is none', async () => {
    answer({ logs: [], nextCursor: null });
    render(WebVitalsView);
    expect(
      await screen.findByText(/No web vitals in this window/),
    ).toBeTruthy();
  });

  it('says so when the receiver cannot answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    render(WebVitalsView);
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Could not read web vitals/,
    );
  });
});
