import { describe, expect, it } from 'vitest';
import { numberAt, stringsAt, stringAt, windowAt } from '../values';

describe('request body readers', () => {
  it('read the type asked for and nothing else', () => {
    const body = JSON.parse(
      '{"query":"a","limit":"5","ids":["x",1,"y"],"window":{"start":1,"end":2},"__proto__":{"query":"polluted"}}',
    );
    expect(stringAt(body, 'query')).toBe('a');
    expect(numberAt(body, 'limit')).toBeUndefined();
    expect(stringsAt(body, 'ids')).toEqual(['x', 'y']);
    expect(windowAt(body, 'window')).toEqual({ start: 1, end: 2 });
    expect(windowAt({ window: { start: 1 } }, 'window')).toBeUndefined();
    expect(stringAt(['query'], '0')).toBeUndefined();
    expect(stringAt({}, 'toString')).toBeUndefined();
  });
});
