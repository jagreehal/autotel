import {
  recordFeatureFlag,
  type FeatureFlagEvaluation,
  type FeatureFlagRecordOptions,
  type FeatureFlagSink,
} from 'autotel/feature-flags';
import type { PostHog } from 'posthog-node';

/** The evaluated snapshot, never the client: reading it makes no vendor request. */
export type PostHogFlagSnapshot = Pick<
  Awaited<ReturnType<PostHog['evaluateFlags']>>,
  'getFlag'
>;

export interface PostHogFlagOptions extends FeatureFlagRecordOptions {
  sink?: FeatureFlagSink;
  contextId?: string;
  version?: string;
  setId?: string;
  /** Only supply a cause the application actually knows. Missing is otherwise unknown. */
  errorType?: string;
  errorMessage?: string;
}

/**
 * Read and record the snapshot's answer at the branch. Returns the exact SDK
 * value, including false and undefined. PostHog owns its exposure event;
 * autotel emits one correlated OTel evaluation. Pass the same snapshot to
 * PostHog capture() to attribute product events to the decision used here.
 */
export function recordPostHogFlag(
  snapshot: PostHogFlagSnapshot,
  key: string,
  options: PostHogFlagOptions = {},
): string | boolean | undefined {
  const record = (evaluation: FeatureFlagEvaluation) => {
    if (options.sink) recordFeatureFlag(options.sink, evaluation, options);
    else recordFeatureFlag(evaluation, options);
  };
  const base = {
    key,
    provider: 'posthog',
    contextId: options.contextId,
    version: options.version,
    setId: options.setId,
  };
  let value: string | boolean | undefined;
  try {
    value = snapshot.getFlag(key);
  } catch (cause) {
    record({
      ...base,
      value: undefined,
      reason: 'error',
      errorType: options.errorType ?? 'general',
      errorMessage:
        options.errorMessage ??
        (cause instanceof Error ? cause.message : String(cause)),
    });
    throw cause;
  }
  record({
    ...base,
    value,
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- PostHog answers a multivariate flag with its variant string and a boolean flag with true or false.
    variant: typeof value === 'string' ? value : undefined,
    reason:
      options.errorType || options.errorMessage
        ? 'error'
        : value === undefined
          ? 'unknown'
          : undefined,
    errorType: options.errorType,
    errorMessage: options.errorMessage,
  });
  return value;
}
