import { ThemeProvider, useToolContext } from 'mcp-use/react';

function Flights() {
  const context = useToolContext<'search-flights'>();
  if (context.status === 'error') return <p>Search failed.</p>;
  if (context.status !== 'ready') return <p>Searching…</p>;
  return (
    <ul>
      {context.toolOutput.flights.map((f) => (
        <li key={f.id}>
          {f.id} {f.from} → {f.to} £{f.price}
        </li>
      ))}
    </ul>
  );
}

// Follows the host's light or dark theme.
export default function View() {
  return (
    <ThemeProvider colorScheme>
      <Flights />
    </ThemeProvider>
  );
}
