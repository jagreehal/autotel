---
'autotel-adapters': patch
'autotel-agents': patch
'autotel-audit': patch
'autotel-aws': patch
'autotel-backends': patch
'autotel-bedrock': patch
'autotel-datacontract': patch
'autotel-datacontract-mongo': patch
'autotel-datadog': patch
'autotel-db': patch
'autotel-devtools': patch
'autotel-drizzle': patch
'autotel-effect': patch
'autotel-eventcatalog': patch
'autotel-genai': patch
'autotel-hono': patch
'autotel-kafka': patch
'autotel-langfuse': patch
'autotel-map-express-zod-api': patch
'autotel-mcp': patch
'autotel-mcp-instrumentation': patch
'autotel-message-contract': patch
'autotel-mongodb': patch
'autotel-mongoose': patch
'autotel-pact': patch
'autotel-playwright': patch
'autotel-plugins': patch
'autotel-posthog': patch
'autotel-schema': patch
'autotel-sentry': patch
'autotel-skybridge': patch
'autotel-subscribers': patch
'autotel-terminal': patch
'autotel-vitest': patch
---

CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.
