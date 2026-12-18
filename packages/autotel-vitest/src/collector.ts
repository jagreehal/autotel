import { TestSpanCollector } from 'autotel/test-span-collector';

/**
 * The collector the fixture drains onto `task.meta.otelSpans`.
 *
 * OpenTelemetry SDK 2.x removed `addSpanProcessor`, so on 2.x a processor can
 * only be registered when the provider is built. Hand this collector to
 * `init()` in your setup file so the fixture has spans to drain:
 *
 * ```ts
 * import { SimpleSpanProcessor } from 'autotel/processors';
 * import { otelTestCollector } from 'autotel-vitest';
 *
 * init({
 *   service: 'unit-tests',
 *   spanProcessors: [new SimpleSpanProcessor({ exporter: otelTestCollector })],
 * });
 * ```
 *
 * In the `experimental.openTelemetry.sdkPath` module, import it from
 * `autotel-vitest/collector`, which works outside a test.
 */
export const otelTestCollector = new TestSpanCollector();
