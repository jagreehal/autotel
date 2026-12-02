// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  TracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { setEventSink } from 'autotel-web';
import { recordFeatureFlag } from 'autotel/feature-flags';
import { posthogCompatibility } from './compatibility';

const emitted: { name: string; attributes: Record<string, unknown> }[] = [];

beforeEach(() => {
  emitted.length = 0;
  setEventSink((name, attributes) => emitted.push({ name, attributes }));
});

function runEnricher(
  featureFlags: string[],
  flags: Record<string, unknown>,
  inSpan?: (span: never) => void,
) {
  const exporter = new InMemorySpanExporter();
  const processor = posthogCompatibility({
    posthog: {
      get_session_id: () => 'sess-1',
      get_distinct_id: () => 'user-1',
      getFeatureFlag: (key: string) => flags[key],
    } as never,
    featureFlags,
  });
  const provider = new TracerProvider({
    spanProcessors: [processor, new SimpleSpanProcessor({ exporter })],
  });
  const work = provider.getTracer('t').startSpan('work');
  inSpan?.(work as never);
  work.end();
  const [span] = exporter.getFinishedSpans();
  if (!span) throw new Error('no span was exported');
  return span;
}

describe('passive flag snapshots', () => {
  it('keeps all allowed answers without claiming an evaluation', () => {
    const span = runEnricher(['a', 'b', 'missing'], {
      a: false,
      b: 'treatment',
      secret: true,
    });
    expect(
      JSON.parse(String(span.attributes['posthog.feature_flags'])),
    ).toEqual({ a: false, b: 'treatment' });
    expect(span.attributes['feature_flag.key']).toBeUndefined();
    expect(emitted).toEqual([]);
  });

  it('leaves the canonical projection for the actual branch', () => {
    const span = runEnricher(['a'], { a: 'passive' }, (work) =>
      recordFeatureFlag(work, { key: 'beta', value: false }),
    );
    expect(span.attributes['feature_flag.key']).toBe('beta');
    expect(span.attributes['feature_flag.result.value']).toBe(false);
  });

  it('does not turn unavailable flags into off', () => {
    const span = runEnricher(['missing'], {});
    expect(span.attributes['posthog.feature_flags']).toBeUndefined();
    expect(emitted).toEqual([]);
  });
});
