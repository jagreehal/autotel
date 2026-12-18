import { JsonTraceSerializer } from '@opentelemetry/otlp-transformer';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';

/**
 * Writes spans to the function's log as OTLP JSON. A Lambda cannot reach a
 * receiver on the machine running the tests, but the tests can read its log.
 */
export class StdoutSpanExporter implements SpanExporter {
  export(spans: ReadableSpan[], done: (result: { code: number }) => void) {
    const body = JsonTraceSerializer.serializeRequest(spans);
    console.log(`OTLP ${new TextDecoder().decode(body)}`);
    done({ code: 0 });
  }

  async shutdown() {}

  async forceFlush() {}
}
