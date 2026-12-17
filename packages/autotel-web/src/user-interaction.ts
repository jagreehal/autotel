/**
 * Clicks.
 *
 * OpenTelemetry already names this `app.widget.click`, with `app.widget.*` for
 * what was clicked and `app.screen.*` for where. Those names were written for
 * mobile, but a button is a widget and a route is a screen, so a browser click
 * fits them exactly — and a dashboard built on them then covers web and mobile
 * without knowing which it is looking at.
 */

import { screenName } from './route';
import { emitEvent } from './emit-event';
import { APP, AUTOTEL_WEB, WEB_EVENT } from './semconv';

export interface UserInteractionConfig {
  /** CSS selectors whose clicks are recorded. */
  selectors: string[];
  debug: boolean;
}

function closestMatch(
  target: Element | null,
  selectors: string[],
): Element | undefined {
  if (!target?.closest) return undefined;
  for (const selector of selectors) {
    const match = target.closest(selector);
    if (match) return match;
  }
  return undefined;
}

/**
 * The name a human would use for this widget, in the order a human would pick
 * one: what the app explicitly called it, then what a screen reader says, then
 * the tag as a last resort.
 */
export function widgetName(element: Element): string {
  return (
    element.getAttribute('data-track') ??
    element.getAttribute('aria-label') ??
    element.tagName.toLowerCase()
  );
}

/** Attributes describing a click on `element`, canonical names throughout. */
/** A click's attributes. A type, not an interface, so it fits an event's attribute map. */
export type ClickAttributes = {
  [APP.WIDGET_NAME]: string;
  [AUTOTEL_WEB.WIDGET_TAG]: string;
  [APP.SCREEN_NAME]: string;
  [APP.WIDGET_ID]?: string;
  [APP.SCREEN_COORDINATE_X]?: number;
  [APP.SCREEN_COORDINATE_Y]?: number;
};

export function clickAttributes(
  element: Element,
  event: { clientX?: number; clientY?: number },
): ClickAttributes {
  const attributes: ClickAttributes = {
    [APP.WIDGET_NAME]: widgetName(element),
    [AUTOTEL_WEB.WIDGET_TAG]: element.tagName.toLowerCase(),
    [APP.SCREEN_NAME]: screenName(),
  };
  if (element.id) attributes[APP.WIDGET_ID] = element.id;
  if (event.clientX !== undefined) {
    attributes[APP.SCREEN_COORDINATE_X] = event.clientX;
  }
  if (event.clientY !== undefined) {
    attributes[APP.SCREEN_COORDINATE_Y] = event.clientY;
  }
  return attributes;
}

export function setupUserInteractionInstrumentation(
  config: UserInteractionConfig,
): void {
  if (globalThis.document === undefined) return;

  document.addEventListener(
    'click',
    (event: MouseEvent) => {
      // SAFETY: this listener is registered on document for click events, whose
      // target is the element clicked; closestMatch tolerates a detached node.
      const matched = closestMatch(event.target as Element, config.selectors);
      if (!matched) return;

      emitEvent(WEB_EVENT.WIDGET_CLICK, clickAttributes(matched, event));
      if (config.debug) {
        console.debug('[autotel-web] app.widget.click:', widgetName(matched));
      }
    },
    { capture: true, passive: true },
  );
}
