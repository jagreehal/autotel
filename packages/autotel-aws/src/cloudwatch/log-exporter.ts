/**
 * LogRecordExporter that ships OTLP/JSON logs to the CloudWatch logs
 * endpoint (https://logs.<region>.amazonaws.com/v1/logs) using SigV4.
 *
 * CloudWatch Logs requires `x-aws-log-group` and `x-aws-log-stream`
 * headers — both must already exist (this exporter does NOT create them).
 *
 * In Lambda, the runtime auto-provisions a log group + stream per function;
 * read them from `AWS_LAMBDA_LOG_GROUP_NAME` / `AWS_LAMBDA_LOG_STREAM_NAME`
 * (set automatically when the function runs).
 */

import type { ExportResult } from '@opentelemetry/core';
import { ExportResultCode } from '@opentelemetry/core';
import { JsonLogsSerializer } from '@opentelemetry/otlp-transformer';
import type {
  LogRecordExporter,
  ReadableLogRecord,
} from '@opentelemetry/sdk-logs';

import { cloudWatchLogsEndpoint } from './endpoints';
import { createOtlpPost, failedExport, type OtlpPost } from './post';
import type { AwsCredentialsProvider } from './sigv4';

export interface CloudWatchLogExporterConfig {
  region?: string;
  endpoint?: string;
  credentials?: AwsCredentialsProvider;
  /**
   * Existing CloudWatch log group to write into. Defaults to
   * `AWS_LAMBDA_LOG_GROUP_NAME` (set automatically by the Lambda runtime).
   */
  logGroup?: string;
  /**
   * Existing CloudWatch log stream. Defaults to
   * `AWS_LAMBDA_LOG_STREAM_NAME`.
   */
  logStream?: string;
  /**
   * Optional comma-separated list of field paths CloudWatch may truncate
   * if the event exceeds 1 MB (sent as `x-aws-truncatable-fields`).
   */
  truncatableFields?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class CloudWatchLogExporter implements LogRecordExporter {
  private readonly post: OtlpPost;
  private readonly logGroup: string;
  private readonly logStream: string;
  private readonly truncatableFields?: string;
  private shutdownOnce = false;

  constructor(config: CloudWatchLogExporterConfig = {}) {
    const region = config.region ?? process.env.AWS_REGION;
    if (!region) {
      throw new Error(
        'CloudWatchLogExporter: `region` is required (pass it explicitly or set AWS_REGION).',
      );
    }
    const logGroup = config.logGroup ?? process.env.AWS_LAMBDA_LOG_GROUP_NAME;
    const logStream =
      config.logStream ?? process.env.AWS_LAMBDA_LOG_STREAM_NAME;
    if (!logGroup || !logStream) {
      throw new Error(
        'CloudWatchLogExporter: `logGroup` and `logStream` are required ' +
          '(in Lambda they come from AWS_LAMBDA_LOG_GROUP_NAME / AWS_LAMBDA_LOG_STREAM_NAME).',
      );
    }
    this.logGroup = logGroup;
    this.logStream = logStream;
    this.truncatableFields = config.truncatableFields;
    this.post = createOtlpPost({
      exporterName: 'CloudWatchLogExporter',
      signal: 'logs',
      region,
      endpoint: config.endpoint ?? cloudWatchLogsEndpoint({ region }),
      credentials: config.credentials,
      timeoutMs: config.timeoutMs,
      fetchImpl: config.fetchImpl,
    });
  }

  export(
    logs: ReadableLogRecord[],
    resultCallback: (result: ExportResult) => void,
  ): void {
    if (this.shutdownOnce) {
      resultCallback({
        code: ExportResultCode.FAILED,
        error: new Error('CloudWatchLogExporter: already shut down'),
      });
      return;
    }
    if (logs.length === 0) {
      resultCallback({ code: ExportResultCode.SUCCESS });
      return;
    }

    this.sendBatch(logs).then(
      () => resultCallback({ code: ExportResultCode.SUCCESS }),
      (error) => resultCallback(failedExport(error)),
    );
  }

  async shutdown(): Promise<void> {
    this.shutdownOnce = true;
  }

  async forceFlush(): Promise<void> {}

  private async sendBatch(logs: ReadableLogRecord[]): Promise<void> {
    const body = JsonLogsSerializer.serializeRequest(logs);
    if (!body) {
      throw new Error('CloudWatchLogExporter: serializer produced no body');
    }

    await this.post(body, {
      'x-aws-log-group': this.logGroup,
      'x-aws-log-stream': this.logStream,
      ...(this.truncatableFields && {
        'x-aws-truncatable-fields': this.truncatableFields,
      }),
    });
  }
}
