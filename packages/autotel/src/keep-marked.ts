import {
  isSpanContextValid,
  trace,
  TraceFlags,
  type Context,
} from '@opentelemetry/api';
import {
  SamplingDecision,
  type Sampler as OtelSampler,
} from '@opentelemetry/sdk-trace';
import { AUTOTEL_SAMPLING_TAIL_KEEP } from './sampling';

/**
 * A span started as one to keep (`autotel.sampling.tail.keep: true`) is kept,
 * whoever samples and whatever became of its parent: it reports a failure found
 * after its operation was dropped, such as a Lambda timeout. Except where
 * tracing is off, which still means off.
 *
 * `init()` does this for its own sampler. Do it yourself for a provider you
 * pass to `setAutotelTracerProvider()`.
 *
 * @example
 * ```typescript
 * new TracerProvider({
 *   sampler: keepMarkedSpans(new TraceIdRatioBasedSampler(0.1)),
 * });
 * ```
 */
export function keepMarkedSpans(sampler: OtelSampler): OtelSampler {
  const said = sampler.toString();
  if (said.startsWith('AlwaysOffSampler')) return sampler;
  return {
    shouldSample: (parent, traceId, name, kind, attributes, links) => {
      const result = sampler.shouldSample(
        parent,
        traceId,
        name,
        kind,
        attributes,
        links,
      );
      return attributes[AUTOTEL_SAMPLING_TAIL_KEEP] === true &&
        isOn(said, parent)
        ? { ...result, decision: SamplingDecision.RECORD_AND_SAMPLED }
        : result;
    },
    toString: () => sampler.toString(),
  };
}

/**
 * Whether the sampler that says this of itself is on below `parent`. A
 * `ParentBasedSampler` can be off for the traces that start here, or below some
 * parents. Its root counts below a dropped parent as well, for the branch of
 * such a parent is off by default.
 */
function isOn(said: string, parent: Context): boolean {
  if (said.startsWith('AlwaysOffSampler')) return false;
  if (!said.startsWith('ParentBased{')) return true;
  const branches = partsOf(said.slice('ParentBased{'.length, -1));
  const above = trace.getSpanContext(parent);
  const side = above?.isRemote ? 'remote' : 'local';
  const names =
    !above || !isSpanContextValid(above)
      ? ['root']
      : (above.traceFlags & TraceFlags.SAMPLED) === 0
        ? ['root', `${side}ParentNotSampled`]
        : [`${side}ParentSampled`];
  return branches.some((branch) =>
    names.some(
      (name) =>
        branch.startsWith(`${name}=`) &&
        isOn(branch.slice(name.length + 1), parent),
    ),
  );
}

/** `a=X, b=Y{c=Z, d=Z}` as its two parts: a sampler can hold others. */
function partsOf(said: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of said) {
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (char === ',' && depth === 0) parts.push('');
    else parts.push(`${parts.pop() ?? ''}${char}`);
  }
  return parts.map((part) => part.trim());
}
