/** What goes wrong with an order, so each test can cause one failure. */
export type Fault =
  'lost' | 'duplicate' | 'slow' | 'fails-once' | 'drops-context';

export interface Order {
  id: string;
  fault?: Fault;
}

/** The environment variable `name`, which the test setup provides. */
export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
