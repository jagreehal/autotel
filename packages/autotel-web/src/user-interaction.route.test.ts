// @vitest-environment jsdom
/**
 * With `route` configured, click (and frustration) events must keep the
 * matched template as `app.screen.name`: `recordEvent` lets caller
 * attributes win over ambient ones, so a raw pathname from `clickAttributes`
 * would replace `/projects/:id` with `/projects/123`.
 */
import { afterEach, expect, it } from 'vitest';
import { ambientAttributes } from './ambient';
import { setEventSink, type EventAttributes } from './emit-event';
import { setRouteName } from './route';
import { getSessionAttributes, resetSessionForTesting } from './session';
import { setupUserInteractionInstrumentation } from './user-interaction';

/** Same merge order as `recordEvent` in span-exporter. */
function asRecorded(
  name: string,
  attributes: EventAttributes,
): EventAttributes {
  return {
    ...ambientAttributes(),
    ...getSessionAttributes(),
    'event.name': name,
    ...attributes,
  };
}

afterEach(() => {
  resetSessionForTesting();
  setRouteName(undefined);
  setEventSink(undefined);
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

it('keeps the route template on app.widget.click when route is set', () => {
  const recorded: EventAttributes[] = [];
  setEventSink((name, attributes) => {
    recorded.push(asRecorded(name, attributes));
  });
  setRouteName(() => '/projects/:id');
  window.history.replaceState(null, '', '/projects/123');
  document.body.innerHTML = '<button id="buy">Buy</button>';
  setupUserInteractionInstrumentation({
    selectors: ['button'],
    debug: false,
  });

  document
    .querySelector('#buy')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(recorded).toHaveLength(1);
  expect(recorded[0]!['event.name']).toBe('app.widget.click');
  expect(recorded[0]!['app.screen.name']).toBe('/projects/:id');
});
