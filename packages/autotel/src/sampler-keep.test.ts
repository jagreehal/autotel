import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  context,
  INVALID_SPAN_CONTEXT,
  SpanKind,
  trace,
  TraceFlags,
} from '@opentelemetry/api';
import {
  AlwaysOffSampler,
  InMemorySpanExporter,
  ParentBasedSampler,
  SamplingDecision,
  TraceIdRatioBasedSampler,
  type Sampler as OtelSampler,
} from '@opentelemetry/sdk-trace';
import { flush, init, keepMarkedSpans, shutdown } from './index';
import {
  AdaptiveSampler,
  AUTOTEL_SAMPLING_TAIL_KEEP,
  NeverSampler,
  type Sampler,
} from './sampling';

const drop: Sampler = { shouldSample: () => false };

describe('a span started as one to keep', () => {
  afterEach(async () => {
    await shutdown();
    vi.unstubAllEnvs();
  });

  async function exportedWith(sampler?: Sampler, env?: string) {
    if (env) vi.stubEnv('OTEL_TRACES_SAMPLER', env);
    if (env) vi.stubEnv('OTEL_TRACES_SAMPLER_ARG', '0');
    const exporter = new InMemorySpanExporter();
    init({ service: 'keep', spanExporters: [exporter], sampler });
    const tracer = trace.getTracer('test');
    const droppedParent = trace.setSpanContext(context.active(), {
      traceId: '0af7651916cd43dd8448eb211c80319c',
      spanId: 'b7ad6b7169203331',
      traceFlags: TraceFlags.NONE,
    });
    const attributes = { [AUTOTEL_SAMPLING_TAIL_KEEP]: true };
    tracer.startSpan('root', { attributes }).end();
    tracer.startSpan('child', { attributes }, droppedParent).end();
    tracer.startSpan('unmarked').end();
    await flush();
    return exporter.getFinishedSpans().map((span) => span.name);
  }

  it.each([
    ['a sampler from init()', drop, undefined],
    [
      'a tail sampler',
      new AdaptiveSampler({ baselineSampleRate: 0 }),
      undefined,
    ],
    ['OTEL_TRACES_SAMPLER', undefined, 'traceidratio'],
    ['a parent-based one', undefined, 'parentbased_traceidratio'],
  ])('is kept by %s, also under a dropped parent', async (_n, sampler, env) => {
    expect(await exportedWith(sampler, env)).toEqual(['root', 'child']);
  });

  it.each([
    ['NeverSampler', new NeverSampler(), undefined],
    ['always_off', undefined, 'always_off'],
    ['parentbased_always_off', undefined, 'parentbased_always_off'],
  ])('is not kept where tracing is off: %s', async (_n, sampler, env) => {
    expect(await exportedWith(sampler, env)).toEqual([]);
  });

  const off = new AlwaysOffSampler();
  const none = new TraceIdRatioBasedSampler(0);

  it.each([
    ['a sampled remote', { remoteParentSampled: none }, true, true],
    ['a sampled remote', { remoteParentSampled: off }, true, false],
    [
      'a sampled local',
      { remoteParentSampled: off, localParentSampled: none },
      false,
      true,
    ],
    ['a sampled local', { localParentSampled: off }, false, false],
  ])(
    'follows the branch of a parent-based sampler for %s parent: %o',
    (_name, branch, isRemote, isKept) => {
      const under = (traceFlags: TraceFlags) =>
        keepMarkedSpans(
          new ParentBasedSampler({ root: off, ...branch }),
        ).shouldSample(
          trace.setSpanContext(context.active(), {
            traceId: '0af7651916cd43dd8448eb211c80319c',
            spanId: 'b7ad6b7169203331',
            traceFlags,
            isRemote,
          }),
          '0af7651916cd43dd8448eb211c80319c',
          'late',
          SpanKind.INTERNAL,
          { [AUTOTEL_SAMPLING_TAIL_KEEP]: true },
          [],
        ).decision === SamplingDecision.RECORD_AND_SAMPLED;
      expect(under(TraceFlags.SAMPLED)).toBe(isKept);
      expect(under(TraceFlags.NONE)).toBe(false);
    },
  );

  it.each([
    ['remoteParentNotSampled', true, true],
    ['remoteParentNotSampled', false, false],
    ['localParentNotSampled', false, true],
    ['localParentNotSampled', true, false],
  ])(
    'follows %s under a dropped parent (remote: %s)',
    (branch, isRemote, isKept) => {
      const parent = trace.setSpanContext(context.active(), {
        traceId: '0af7651916cd43dd8448eb211c80319c',
        spanId: 'b7ad6b7169203331',
        traceFlags: TraceFlags.NONE,
        isRemote,
      });
      const { decision } = keepMarkedSpans(
        new ParentBasedSampler({ root: off, [branch]: none }),
      ).shouldSample(
        parent,
        '0af7651916cd43dd8448eb211c80319c',
        'late',
        SpanKind.INTERNAL,
        { [AUTOTEL_SAMPLING_TAIL_KEEP]: true },
        [],
      );
      expect(decision === SamplingDecision.RECORD_AND_SAMPLED).toBe(isKept);
    },
  );

  it.each([
    ['a branch that does not run', none, off, true],
    ['the branch that runs', off, none, false],
  ])('looks into %s', (_name, root, inBranch, isKept) => {
    const nested = (inner: OtelSampler) =>
      new ParentBasedSampler({ root: inner });
    const { decision } = keepMarkedSpans(
      new ParentBasedSampler({
        root: nested(root),
        localParentSampled: nested(inBranch),
      }),
    ).shouldSample(
      context.active(),
      '0af7651916cd43dd8448eb211c80319c',
      'late',
      SpanKind.INTERNAL,
      { [AUTOTEL_SAMPLING_TAIL_KEEP]: true },
      [],
    );
    expect(decision === SamplingDecision.RECORD_AND_SAMPLED).toBe(isKept);
  });

  it('takes a parent that is none for none', () => {
    const { decision } = keepMarkedSpans(
      new ParentBasedSampler({ root: off, localParentNotSampled: none }),
    ).shouldSample(
      trace.setSpanContext(context.active(), INVALID_SPAN_CONTEXT),
      '0af7651916cd43dd8448eb211c80319c',
      'late',
      SpanKind.INTERNAL,
      { [AUTOTEL_SAMPLING_TAIL_KEEP]: true },
      [],
    );
    expect(decision).toBe(SamplingDecision.NOT_RECORD);
  });

  it.each([SamplingDecision.NOT_RECORD, SamplingDecision.RECORD_AND_SAMPLED])(
    'keeps what the sampler adds to a span (decision %s)',
    (decision) => {
      const attributes = { route: 'a' };
      const sampler = keepMarkedSpans({
        shouldSample: () => ({ decision, attributes }),
        toString: () => 'Routing',
      });
      expect(
        sampler.shouldSample(
          context.active(),
          '0af7651916cd43dd8448eb211c80319c',
          'late',
          SpanKind.INTERNAL,
          { [AUTOTEL_SAMPLING_TAIL_KEEP]: true },
          [],
        ),
      ).toEqual({ decision: SamplingDecision.RECORD_AND_SAMPLED, attributes });
    },
  );

  it('is not kept by a NeverSampler of the other copy of this package', async () => {
    vi.resetModules();
    const other =
      await vi.importActual<typeof import('./sampling')>('./sampling');
    const sampler = new other.NeverSampler();
    expect(sampler).not.toBeInstanceOf(NeverSampler);
    expect(await exportedWith(sampler)).toEqual([]);
  });
});
