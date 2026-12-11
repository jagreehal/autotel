/**
 * SpanExporter that ships OTLP/JSON straight to the CloudWatch traces
 * endpoint (https://xray.<region>.amazonaws.com/v1/traces) using SigV4.
 *
 * No collector required. Useful in Lambda when you don't want to attach
 * the ADOT extension layer, or any other env where you'd rather not run
 * a sidecar.
 *
 * Lands in: X-Ray + Application Signals + Transaction Search.
 */

import type { ExportResult } from '@opentelemetry/core';
import { ExportResultCode } from '@opentelemetry/core';
import { JsonTraceSerializer } from '@opentelemetry/otlp-transformer';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';

import { cloudWatchTracesEndpoint } from './endpoints';
import { createOtlpPost, failedExport, type OtlpPost } from './post';
import type { AwsCredentialsProvider } from './sigv4';

export interface CloudWatchTraceExporterConfig {
  /** AWS region — defaults to `process.env.AWS_REGION`. */
  region?: string;
  /** Override the endpoint (mainly for tests / VPC endpoints). */
  endpoint?: string;
  /** Static credentials or a provider. Defaults to the AWS SDK default chain. */
  credentials?: AwsCredentialsProvider;
  /** Per-export timeout in ms. Defaults to 10s (CloudWatch's documented soft cap). */
  timeoutMs?: number;
  /** Optional `fetch` override (Node 18+ has it globally; useful in tests). */
  fetchImpl?: typeof fetch;
}

/**
 * OTLP/JSON exporter for CloudWatch's traces endpoint.
 *
 * Use with `BatchSpanProcessor` or `SimpleSpanProcessor` from
 * `@opentelemetry/sdk-trace`. For Lambda, `SimpleSpanProcessor`
 * (synchronous export per span) is fine for small workloads;
 * `BatchSpanProcessor` is better for higher-throughput functions but
 * needs `forceFlush()` before the handler returns.
 */
export class CloudWatchTraceExporter implements SpanExporter {
  private readonly post: OtlpPost;
  private shutdownOnce = false;

  constructor(config: CloudWatchTraceExporterConfig = {}) {
    const region = config.region ?? process.env.AWS_REGION;
    if (!region) {
      throw new Error(
        'CloudWatchTraceExporter: `region` is required (pass it explicitly or set AWS_REGION).',
      );
    }
    this.post = createOtlpPost({
      exporterName: 'CloudWatchTraceExporter',
      signal: 'traces',
      region,
      endpoint: config.endpoint ?? cloudWatchTracesEndpoint({ region }),
      credentials: config.credentials,
      timeoutMs: config.timeoutMs,
      fetchImpl: config.fetchImpl,
    });
  }

  export(
    spans: ReadableSpan[],
    resultCallback: (result: ExportResult) => void,
  ): void {
    if (this.shutdownOnce) {
      resultCallback({
        code: ExportResultCode.FAILED,
        error: new Error('CloudWatchTraceExporter: already shut down'),
      });
      return;
    }
    if (spans.length === 0) {
      resultCallback({ code: ExportResultCode.SUCCESS });
      return;
    }

    this.sendBatch(spans).then(
      () => resultCallback({ code: ExportResultCode.SUCCESS }),
      (error) => resultCallback(failedExport(error)),
    );
  }

  async shutdown(): Promise<void> {
    this.shutdownOnce = true;
  }

  async forceFlush(): Promise<void> {
    // Batching is the responsibility of the span processor. Nothing to flush here.
  }

  private async sendBatch(spans: ReadableSpan[]): Promise<void> {
    const body = JsonTraceSerializer.serializeRequest(spans);
    if (!body) {
      throw new Error('CloudWatchTraceExporter: serializer produced no body');
    }

    await this.post(body);
  }
}
