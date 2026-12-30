/**
 * Calls the running app (`pnpm dev` or `pnpm start`) through an instrumented
 * MCP client, so each server span is a child of a client span in one trace.
 *
 *   pnpm call                      # http://localhost:3000/mcp
 *   MCP_URL=http://host/mcp pnpm call
 */
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { ctx, init, shutdown, trace } from 'autotel';
import { instrumentMcpClient } from 'autotel-mcp-instrumentation';

init({
  service: 'example-mcp-use-client',
  debug: 'pretty',
  endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
});

const url = new URL(process.env.MCP_URL ?? 'http://localhost:3000/mcp');
const client = instrumentMcpClient(
  new Client({ name: 'example-mcp-use-client', version: '0.0.0' }),
);
try {
  await client.connect(new StreamableHTTPClientTransport(url));

  await trace.run('plan trip', async () => {
    const search = await client.callTool({
      name: 'search-flights',
      arguments: { from: 'LHR', to: 'JFK' },
    });
    console.log('search-flights → isError:', search.isError ?? false);

    const booking = await client.callTool({
      name: 'book-flight',
      arguments: { id: 'XX999' },
    });
    console.log('book-flight → isError:', booking.isError);

    console.log('trace id:', ctx.traceId);
  });
} finally {
  // shutdown() sends the last spans, a failed call's included.
  await client.close().finally(shutdown);
}
