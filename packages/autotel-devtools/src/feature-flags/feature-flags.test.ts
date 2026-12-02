import { expect, it } from 'vitest';
import { compareFlagEvaluations } from './index';

it('reads every evaluation, including a second flag and boolean off, with exact span outcomes', () => {
  const log = (key: string, value: boolean | string, spanId = 's') => ({
    body: 'feature_flag.evaluation',
    traceId: 't',
    spanId,
    service: 'api',
    attributes: { 'feature_flag.key': key, 'feature_flag.result.value': value },
  });
  const rows = compareFlagEvaluations(
    [
      log('first', true),
      log('second', false),
      log('second', false),
      log('second', 'false'),
      log('missing', true, 'unknown'),
    ],
    [
      { traceId: 't', spanId: 's', durationMs: 40, failed: true },
      { traceId: 'unrelated', spanId: 's', durationMs: 900, failed: false },
    ],
  );
  expect(
    rows.find((row) => row.key === 'second' && row.value === false),
  ).toMatchObject({
    evaluations: 2,
    spans: 1,
    errors: 1,
    p95Ms: 40,
    errorRate: 1,
  });
  expect(rows.filter((row) => row.key === 'second')).toHaveLength(2);
  expect(rows.find((row) => row.key === 'missing')).toMatchObject({
    spans: 0,
    p95Ms: null,
    errorRate: null,
  });
});

it('does not count passive snapshots or unknown flags as off', () => {
  const rows = compareFlagEvaluations(
    [
      { body: 'snapshot', attributes: { 'feature_flag.key': 'passive' } },
      {
        body: 'feature_flag.evaluation',
        attributes: {
          'feature_flag.key': 'unknown',
          'feature_flag.result.reason': 'unknown',
        },
      },
    ],
    [],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    key: 'unknown',
    value: undefined,
    reason: 'unknown',
  });
});
