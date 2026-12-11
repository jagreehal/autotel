/**
 * PushMetricExporter that ships OTLP/JSON metrics to the CloudWatch
 * metrics endpoint (https://monitoring.<region>.amazonaws.com/v1/metrics)
 * using SigV4.
 *
 * Lands in: CloudWatch Metrics — queryable via PromQL alongside the AWS
 * vended namespaces.
 */

import type { ExportResult } from '@opentelemetry/core';
import { ExportResultCode } from '@opentelemetry/core';
import { JsonMetricsSerializer } from '@opentelemetry/otlp-transformer';
import {
  AggregationTemporality,
  type AggregationTemporalitySelector,
  type InstrumentType,
  type PushMetricExporter,
  type ResourceMetrics,
} from '@opentelemetry/sdk-metrics';

import { cloudWatchMetricsEndpoint } from './endpoints';
import { createOtlpPost, failedExport, type OtlpPost } from './post';
import type { AwsCredentialsProvider } from './sigv4';

export interface CloudWatchMetricExporterConfig {
  region?: string;
  endpoint?: string;
  credentials?: AwsCredentialsProvider;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /**
   * Aggregation temporality. CloudWatch's OTLP metrics endpoint accepts
   * delta and cumulative; delta is generally cheaper for counters.
   */
  temporalitySelector?: AggregationTemporalitySelector;
}

const DEFAULT_TEMPORALITY: AggregationTemporalitySelector = (
  _instrumentType: InstrumentType,
) => AggregationTemporality.DELTA;

export class CloudWatchMetricExporter implements PushMetricExporter {
  private readonly post: OtlpPost;
  private readonly temporalitySelector: AggregationTemporalitySelector;
  private shutdownOnce = false;

  constructor(config: CloudWatchMetricExporterConfig = {}) {
    const region = config.region ?? process.env.AWS_REGION;
    if (!region) {
      throw new Error(
        'CloudWatchMetricExporter: `region` is required (pass it explicitly or set AWS_REGION).',
      );
    }
    this.temporalitySelector =
      config.temporalitySelector ?? DEFAULT_TEMPORALITY;
    this.post = createOtlpPost({
      exporterName: 'CloudWatchMetricExporter',
      signal: 'metrics',
      region,
      endpoint: config.endpoint ?? cloudWatchMetricsEndpoint({ region }),
      credentials: config.credentials,
      timeoutMs: config.timeoutMs,
      fetchImpl: config.fetchImpl,
    });
  }

  export(
    metrics: ResourceMetrics,
    resultCallback: (result: ExportResult) => void,
  ): void {
    if (this.shutdownOnce) {
      resultCallback({
        code: ExportResultCode.FAILED,
        error: new Error('CloudWatchMetricExporter: already shut down'),
      });
      return;
    }

    this.sendBatch(metrics).then(
      () => resultCallback({ code: ExportResultCode.SUCCESS }),
      (error) => resultCallback(failedExport(error)),
    );
  }

  async shutdown(): Promise<void> {
    this.shutdownOnce = true;
  }

  async forceFlush(): Promise<void> {}

  selectAggregationTemporality(
    instrumentType: InstrumentType,
  ): AggregationTemporality {
    return this.temporalitySelector(instrumentType);
  }

  private async sendBatch(metrics: ResourceMetrics): Promise<void> {
    const body = JsonMetricsSerializer.serializeRequest(metrics);
    if (!body) {
      throw new Error('CloudWatchMetricExporter: serializer produced no body');
    }

    await this.post(body);
  }
}
