import type { PostHog } from 'posthog-node';
import type { EventAttributes } from 'autotel/event-subscriber';
import type { UnknownRecord } from '../values.js';

/**
 * Error context for enhanced error handling
 *
 * Provides detailed context about the event that caused an error.
 */
export interface ErrorContext {
  /** The error that occurred */
  error: Error;

  /** Event name (if applicable) */
  eventName?: string;

  /** Event type (event, funnel, outcome, value) */
  eventType?: 'event' | 'funnel' | 'outcome' | 'value';

  /** Event attributes (filtered) */
  attributes?: EventAttributes;

  /** Subscriber name */
  subscriberName: string;
}

export type StringRedactor = (value: string) => string;

export interface PostHogConfig {
  /** PostHog API key (starts with phc_) - required if not providing custom client */
  apiKey?: string;

  /** PostHog host (defaults to US cloud) */
  host?: string;

  /** Enable/disable the subscriber */
  enabled?: boolean;

  /** Custom PostHog client instance (bypasses apiKey/host) */
  client?: PostHog;

  /**
   * Use global browser client (window.posthog)
   *
   * When true, uses the PostHog client already loaded on the page via script tag.
   * This is useful for Next.js apps that initialize PostHog in _app.tsx.
   *
   * @example
   * ```typescript
   * // Browser - uses window.posthog
   * const subscriber = new PostHogSubscriber({
   *   useGlobalClient: true,
   * });
   * ```
   */
  useGlobalClient?: boolean;

  /**
   * Serverless mode preset (AWS Lambda, Vercel Functions, Next.js API routes)
   *
   * When true, auto-configures for serverless environments:
   * - flushAt: 1 (send immediately, don't batch)
   * - flushInterval: 0 (disable interval-based flushing)
   * - requestTimeout: 3000 (shorter timeout for fast responses)
   *
   * An MCP call (`trackCalls`) is then answered once PostHog has its events,
   * or after `requestTimeout`.
   *
   * @example
   * ```typescript
   * // Vercel / Next.js API route
   * const subscriber = new PostHogSubscriber({
   *   apiKey: 'phc_...',
   *   serverless: true,
   * });
   * ```
   */
  serverless?: boolean;

  // Serverless optimizations
  /** Flush batch when it reaches this size (default: 20, set to 1 for immediate send) */
  flushAt?: number;

  /** Flush interval in milliseconds (default: 10000, set to 0 to disable) */
  flushInterval?: number;

  // Performance tuning
  /** Disable geoip lookup to reduce request size (default: false) */
  disableGeoip?: boolean;

  /** Request timeout in milliseconds (default: 10000) */
  requestTimeout?: number;

  /** Send feature flag evaluation events (default: true) */
  sendFeatureFlags?: boolean;

  /**
   * Automatically filter out undefined and null values from attributes
   *
   * When true (default), undefined and null values are removed before sending.
   * This improves DX when passing objects with optional properties.
   *
   * @default true
   *
   * @example
   * ```typescript
   * // With filterUndefinedValues: true (default)
   * subscriber.trackEvent('user.action', {
   *   userId: user.id,
   *   email: user.email,        // might be undefined - will be filtered
   *   plan: user.subscription,  // might be null - will be filtered
   * });
   * ```
   */
  filterUndefinedValues?: boolean;

  // Error handling
  /** Error callback for debugging and monitoring */
  onError?: (error: Error) => void;

  /**
   * Enhanced error callback with event context
   *
   * Provides detailed context about the event that caused the error.
   * If both onError and onErrorWithContext are provided, both are called.
   *
   * @example
   * ```typescript
   * const subscriber = new PostHogSubscriber({
   *   apiKey: 'phc_...',
   *   onErrorWithContext: (ctx) => {
   *     console.error(`Failed to track ${ctx.eventType}: ${ctx.eventName}`, ctx.error);
   *     Sentry.captureException(ctx.error, { extra: ctx });
   *   }
   * });
   * ```
   */
  onErrorWithContext?: (context: ErrorContext) => void;

  /** Known attribute paths to redact using slow-redact (path-based, immutable). */
  redactPaths?: string[];

  /** String redactor for value-based PII scanning. Applied after path-based redaction. */
  stringRedactor?: StringRedactor;

  /** Enable debug logging (default: false) */
  debug?: boolean;
}

/**
 * PostHog feature flag options
 */
export interface FeatureFlagOptions {
  /** Group context for group-based feature flags */
  groups?: Record<string, string | number>;

  /** Group properties for feature flag evaluation */
  groupProperties?: Record<string, UnknownRecord>;

  /** Person properties for feature flag evaluation */
  personProperties?: UnknownRecord;

  /** Only evaluate locally, don't send $feature_flag_called event */
  onlyEvaluateLocally?: boolean;

  /** Send feature flag events even if disabled globally */
  sendFeatureFlagEvents?: boolean;
}

/**
 * Person properties for identify calls
 */
export type PersonProperties = UnknownRecord & {
  /** Set properties (will update existing values) */
  $set?: UnknownRecord;

  /** Set properties only if they don't exist */
  $set_once?: UnknownRecord;
};
