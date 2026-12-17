// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { onPageHide } from './page-hide';

let stop = () => {};

afterEach(() => {
  stop();
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
});

it('flushes on pagehide, which some navigations fire without a visibility change', () => {
  const flush = vi.fn();
  stop = onPageHide(flush);
  window.dispatchEvent(new Event('pagehide'));
  expect(flush).toHaveBeenCalledTimes(1);
});

it('flushes when the document hides, after listeners on document', () => {
  const order: string[] = [];
  stop = onPageHide(() => order.push('flush'));
  // Registered later, as an app's own hide handler would be.
  const appListener = () => order.push('app');
  document.addEventListener('visibilitychange', appListener);
  Object.defineProperty(document, 'visibilityState', {
    value: 'hidden',
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  document.removeEventListener('visibilitychange', appListener);
  expect(order).toEqual(['app', 'flush']);
});

it('does nothing when the document becomes visible', () => {
  const flush = vi.fn();
  stop = onPageHide(flush);
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  expect(flush).not.toHaveBeenCalled();
});
