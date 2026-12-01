import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { TelemetryBackend } from '../backends/telemetry';
import { respondSafe } from './shared';

export function registerImportTools(
  server: McpServer,
  importTraces: NonNullable<TelemetryBackend['importTraces']>,
): void {
  server.registerTool(
    'import_traces',
    {
      description:
        "Load the spans of an OTLP file into the built-in collector, so get_trace, search_traces and the other tools read them. Takes what a Collector's file exporter writes: JSON, JSON lines, or length-prefixed protobuf (format: proto). Use it on the spans a failed CI run uploaded. Returns the span count and the trace ids.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: z.object({
        path: z.string().describe('Path to the OTLP file on this machine'),
      }),
    },
    async ({ path }: { path: string }) =>
      respondSafe(() => importTraces(path), 'import_traces'),
  );
}
