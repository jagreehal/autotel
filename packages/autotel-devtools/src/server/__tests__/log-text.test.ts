import { describe, expect, it } from 'vitest';
import { logText } from '../log-text';

describe('logText', () => {
  it('names an event that has no body', () => {
    expect(
      logText({ body: '', attributes: { 'event.name': 'session.start' } }),
    ).toBe('session.start');
  });

  it('prefers the body, and serialises a structured one', () => {
    const attributes = { 'event.name': 'x' };
    expect(logText({ body: 'hello', attributes })).toBe('hello');
    expect(logText({ body: { a: 1 }, attributes })).toBe('{"a":1}');
  });
});
