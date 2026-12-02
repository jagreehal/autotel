import { describe, expect, it, vi } from 'vitest';
import { recordPostHogFlag } from './feature-flags';

function sink() {
  return { setAttributes: vi.fn(), track: vi.fn() };
}

describe('recordPostHogFlag', () => {
  it.each([false, true, 'treatment'] as const)(
    'returns the exact snapshot answer %s with one read',
    (value) => {
      const target = sink();
      const snapshot = { getFlag: vi.fn(() => value) };
      expect(
        recordPostHogFlag(snapshot, 'checkout', {
          sink: target,
          contextId: 'tenant-1',
          version: 'v2',
        }),
      ).toBe(value);
      expect(snapshot.getFlag).toHaveBeenCalledExactlyOnceWith('checkout');
      expect(target.track).toHaveBeenCalledExactlyOnceWith(
        'feature_flag.evaluation',
        expect.objectContaining({
          'feature_flag.key': 'checkout',
          'feature_flag.provider.name': 'posthog',
          'feature_flag.context.id': 'tenant-1',
          'feature_flag.version': 'v2',
          // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the table mixes variant strings and boolean answers.
          ...(typeof value === 'string'
            ? { 'feature_flag.result.variant': value }
            : { 'feature_flag.result.value': value }),
        }),
      );
    },
  );

  it('keeps unavailable distinct from off and invents no failure cause', () => {
    const target = sink();
    expect(
      recordPostHogFlag({ getFlag: () => undefined }, 'missing', {
        sink: target,
      }),
    ).toBeUndefined();
    const attrs = target.track.mock.calls[0]![1];
    expect(attrs['feature_flag.result.reason']).toBe('unknown');
    expect(attrs).not.toHaveProperty('feature_flag.result.value');
    expect(attrs).not.toHaveProperty('error.type');
  });

  it('records an SDK error and preserves the original exception', () => {
    const target = sink();
    const failure = new Error('snapshot unavailable');
    expect(() =>
      recordPostHogFlag(
        {
          getFlag: () => {
            throw failure;
          },
        },
        'a',
        { sink: target },
      ),
    ).toThrow(failure);
    expect(target.track).toHaveBeenCalledWith(
      'feature_flag.evaluation',
      expect.objectContaining({
        'feature_flag.result.reason': 'error',
        'error.type': 'general',
      }),
    );
  });
});
