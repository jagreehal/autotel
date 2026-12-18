---
'autotel': minor
'autotel-aws': minor
'autotel-devtools': minor
'autotel-schema': major
'autotel-vitest': minor
---

Test event-driven flows across services from the traces they send.

- `autotel-vitest/matchers`: `toHavePublished`, `toHaveConsumed`, `toHaveReceivedRequest` and `toConformTo`.
- `autotel-vitest`: each test has its own trace, linked to Vitest's span, with `experimental.openTelemetry`. Import `otelTestCollector` from `autotel-vitest/collector` in the `sdkPath` file.
- `autotel-devtools/testing`: `waitForDistributedTrace` returns a finished flow, including consumers that link to the producer. The receiver keeps the most recently updated traces.
- `autotel-schema`: scenarios and proposals follow span links. An event declared `status: 'error'` has to end with that status at least once: after closure, an event whose spans all succeed gets a `missing_error` violation, and `status: 'any'` accepts either status on every span. A consumer that links into a flow continues it under `root-span-closed`.
- `autotel-aws`: EventBridge and Kinesis spans carry the standard `messaging.*` attributes. Kinesis record handlers record `messaging.operation.type: process`. `SNSPublisher.publish` with a `targetArn` records it as `aws.sns.target_arn`.
- `autotel`: batch consumers record `messaging.operation.type: process`, and `SerializedSpan` includes links.
