# autotel-datacontract

## 0.2.1

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.

## 0.2.0

### Minor Changes

- 1584ee3: Add `autotel-datacontract-mongo` to hold MongoDB collections to ODCS contracts. `auditMongo` samples each collection and reports value checks, BSON type drift, unknown fields and collections with no contract. `draftContractFromMongo` drafts a contract from the documents. `contractFromMongoose` and `contractFromPrisma` build one from your models.

  `autotel-datacontract` exports `report()`, which builds a `CheckReport` and rolls up its status.

## 0.1.1

### Patch Changes

- a2fdeec: `auditDatabase` accepts an array promised on a `json`, `jsonb` or `VARIANT` column. Native `STRUCT`, `MAP` and `OBJECT` columns still report `physical-type-drift`.

## 0.1.0

### Minor Changes

- 6574e6b: **autotel-datacontract** (new): ODCS v3 data contracts with evidence.

  - `/runtime`: `createContractGuard` validates records and records the contract's track record as OpenTelemetry metrics and Logs API events.
  - `/db`: `auditDatabase` and `draftContractFromDatabase` work with any driver. Audits run verified statements; `tolerantSelect` writes named-column queries.
  - CLI and API: `lint`, `diff`, `check` (version bump against the change), `satisfies` (consumer expectations), `verify --record` (track record file), `json-schema`.

  **autotel-mcp-instrumentation**

  - Traces the low-level `Server` API and records `mcp.client.name` / `mcp.client.version`, including on stateless Streamable HTTP (`statelessClientIdentity`).
  - Session order: application (`resolveSessionId`, baggage `session.id`, `{ argument }`), then the agent's `session_id`, then the transport session, which tool spans now record as `gen_ai.conversation.id` by default. `sessionHandles: { inject: true }` keeps the agent fallback.
  - `captureModel`, `{ argument }` on `captureIntent` / `captureModel`, and `resolveOriginalTool` for caller-dependent schemas.
  - `redactPayload` and `redact` for captured content on server and client. Failure text is recorded with `captureErrorMessages: true`, now off by default.
  - `recordableError` export, used by `autotel-skybridge`.

  **autotel-aws**: `autotel-aws/durable` targets `@aws/durable-execution-sdk-js` 3 and `@aws/durable-execution-sdk-js-otel` 2.1. `durableFlush()` returns a plugin factory to register beside `createOtelPluginFactory()`.

  **autotel**: `flush()` flushes metrics with spans and logs, under the same timeout.
