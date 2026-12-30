import { ctx, init, trace } from 'autotel';
import { instrumentMcpUse, mcpUseTracing } from 'autotel-mcp-use';
import { isBuilding, MCPServer } from 'mcp-use';
import { z } from 'zod';

// `mcp-use build` loads this file too, and a build has nothing to trace.
// Spans print to the terminal; OTEL_EXPORTER_OTLP_ENDPOINT adds a backend.
if (!isBuilding()) init({ service: 'example-mcp-use', debug: 'pretty' });

const FLIGHTS = [
  { id: 'BA117', from: 'LHR', to: 'JFK', price: 512 },
  { id: 'VS3', from: 'LHR', to: 'JFK', price: 468 },
  { id: 'AF22', from: 'CDG', to: 'JFK', price: 431 },
];

const server = instrumentMcpUse(
  new MCPServer({
    name: 'example-mcp-use',
    version: '0.0.0',
    extensions: [mcpUseTracing()],
  }),
);

// Exported so mcp-env.d.ts can give the view this tool's types.
export const searchFlights = server.tool(
  {
    name: 'search-flights',
    description: 'Search flights between two airports.',
    inputSchema: z.object({ from: z.string(), to: z.string() }),
    outputSchema: z.object({
      flights: z.array(
        z.object({
          id: z.string(),
          from: z.string(),
          to: z.string(),
          price: z.number(),
        }),
      ),
    }),
    annotations: { readOnlyHint: true },
    view: { name: 'flights', description: 'Flight results' },
  },
  async ({ from, to }) => {
    // Spans started inside a tool nest under its `tools/call` span.
    const flights = await trace.run('db.query flights', async () => {
      const rows = FLIGHTS.filter((f) => f.from === from && f.to === to);
      ctx.setAttribute('db.response.returned_rows', rows.length);
      return rows;
    });
    return {
      structuredContent: { flights },
      content: [{ type: 'text', text: `${flights.length} flights found` }],
    };
  },
);

export const bookFlight = server.tool(
  {
    name: 'book-flight',
    description: 'Book a flight by id.',
    inputSchema: z.object({ id: z.string() }),
  },
  async ({ id }) => {
    if (!FLIGHTS.some((f) => f.id === id)) {
      // The client gets an isError result, and the span is marked failed.
      throw new Error('Unknown flight');
    }
    return { content: [{ type: 'text', text: `Booked ${id}` }] };
  },
);

// `mcp-use dev`, `build` and `start` own the HTTP listener.
export default server;
