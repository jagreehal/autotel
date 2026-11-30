---
'autotel-drizzle': patch
'autotel-aws': minor
'autotel': patch
'autotel-cli': patch
'autotel-cloudflare': patch
'autotel-edge': patch
'autotel-mcp': patch
'autotel-web': patch
---

Query plans over postgres.js, semantic conventions 1.45, and the current OpenTelemetry JS releases.

**autotel-drizzle**

- `explain` captures plans when drizzle runs on postgres.js. Raw SQL goes through `sql.unsafe()`, and statements inside `db.transaction()` get their plan from a connection reserved with `sql.reserve()`, inside a rolled-back transaction with a lock timeout.
- An integration suite runs drizzle over postgres.js and node-postgres against a real server: `POSTGRES_TEST_URL=postgres://... pnpm test:integration`.

**autotel-aws**

- Lambda spans carry the invocation ID as `faas.invocation.id`, the name semantic conventions 1.45 uses. Queries that read `faas.invocation_id` need the new name.

**Dependencies**

- OpenTelemetry JS SDK 3.1.1, the 0.301.2 experimental packages, `@opentelemetry/semantic-conventions` 1.45.0, `@opentelemetry/auto-instrumentations-node` 0.83.1.
