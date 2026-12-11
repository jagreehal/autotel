/** Signs and POSTs an OTLP payload; shared by the three CloudWatch exporters. */

import { ExportResultCode, type ExportResult } from '@opentelemetry/core';

import type { CloudWatchSignal } from './endpoints';
import {
  signCloudWatchOtlpRequest,
  type AwsCredentialsProvider,
} from './sigv4';

export interface OtlpPostConfig {
  /** Prefixes error messages. */
  exporterName: string;
  signal: CloudWatchSignal;
  region: string;
  endpoint: string;
  credentials?: AwsCredentialsProvider;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type OtlpPost = (
  body: Uint8Array,
  additionalHeaders?: Record<string, string>,
) => Promise<void>;

/** The result for a rejected export. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a rejection can carry anything; this decodes it.
export function failedExport(cause: unknown): ExportResult {
  return {
    code: ExportResultCode.FAILED,
    error: cause instanceof Error ? cause : new Error(String(cause)),
  };
}

/**
 * Rejects when an export fails. Signing errors and 4xx responses also warn
 * once; throttling, 5xx and network errors only reject.
 */
export function createOtlpPost(config: OtlpPostConfig): OtlpPost {
  const { exporterName, signal, region, endpoint, credentials } = config;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  if (!fetchImpl) {
    throw new TypeError(
      `${exporterName}: global \`fetch\` is not available. Pass \`fetchImpl\`.`,
    );
  }
  let warned = false;

  const warnOnce = (reason: string) => {
    if (warned) return;
    warned = true;
    // Without the query string, which can carry credentials.
    const { origin, pathname } = new URL(endpoint);
    console.warn(
      `[autotel] ${signal} export to ${origin}${pathname} failed: ${reason.replace(/\.$/, '')}. Telemetry is being dropped.`,
    );
  };

  return async (body, additionalHeaders) => {
    let headers: Record<string, string>;
    try {
      headers = await signCloudWatchOtlpRequest({
        url: endpoint,
        body,
        region,
        signal,
        credentials,
        contentType: 'application/json',
        additionalHeaders,
      });
    } catch (error) {
      warnOnce(error instanceof Error ? error.message : String(error));
      throw error;
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      config.timeoutMs ?? 10_000,
    );

    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.ok) return;

    const { status, statusText } = response;
    const text = await readText(response);
    const reason = `HTTP ${status} ${statusText} ${text}`.trim();
    if (status < 500 && status !== 408 && status !== 429) warnOnce(reason);
    throw new Error(`${exporterName}: ${reason}`);
  };
}

/** CloudWatch frames its message in protobuf, even for JSON requests. */
async function readText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.replaceAll(/[\p{Cc}\uFFFD]+/gu, ' ').trim();
  } catch {
    return '';
  }
}
