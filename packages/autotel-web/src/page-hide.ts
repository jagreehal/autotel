/**
 * Runs `flush` when the page may be going away: `visibilitychange` to hidden,
 * and `pagehide`.
 *
 * Both listen on `window`. `visibilitychange` is dispatched at `document` and
 * bubbles to `window`, so a listener here runs after every `document`
 * listener, whenever the app registered it: a span the app ends in its own hide
 * handler is already queued by the time this flushes. `pagehide` is dispatched
 * at `window` only, and covers navigations that fire no visibility change.
 *
 * Both can fire for one unload. `flush` must be cheap the second time, which a
 * flush of an emptied queue is.
 */
export function onPageHide(flush: () => void): () => void {
  if (globalThis.window === undefined) return () => {};
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  window.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', flush);
  return () => {
    window.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', flush);
  };
}
