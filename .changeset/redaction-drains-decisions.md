---
'autotel': minor
'autotel-web': minor
'autotel-genai': minor
'autotel-cli': minor
---

Redact secrets inside text, see why a drain dropped events, trace AI SDK decisions, and rank logs by a question.

- **Redaction** (`autotel`, `autotel-web`): `password=…`, `{"apiKey":"…"}`, `Authorization: …` and `?access_token=…` lose their values in error text, log bodies and URLs, following your key rules. Card masking checks the Luhn checksum, so order numbers stay readable. A value your redactor throws on becomes `[REDACTED]`.
- **Drains** (`autotel`): retries cover recoverable failures and follow `Retry-After`. `onDropped` receives a reason, `stats()` counts events, and `DrainDeliveryError` lets your own drain say whether to retry.
- **Decisions** (`autotel-genai`): `autotelTelemetry()` and `subscribeAiTelemetry()` trace `experimental_decide`. **Breaking:** the AI SDK renamed `evaluate` to `decide`, so `wrapEvaluationModel` is `wrapDecisionModel`, `scriptedEvaluationModel` is `scriptedDecisionModel`, the types are `AiSdkDecision*`, and the `evaluation` option of `createSignals` is `decision`.
- **Signals** (`autotel-genai`): `knownError([catalog])` matches thrown errors to your catalog, `errorFingerprint` shares one verdict between alike errors, and `budget.maxConcurrent` and `cacheTtlMs` limit model calls.
- **CLI** (`autotel-cli`): `autotel query logs --ask "<yes/no question>" --model <id>` ranks logs by the probability of yes through your project's `ai` package. `--dry-run` shows the cost.
