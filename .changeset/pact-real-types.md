---
'autotel-pact': patch
---

`withPactInteraction` takes Pact-JS's `MessageConsumerPact`, and `createPactLedgerProcessor()` fits `init({ spanProcessors })`, without casts. `ReifiedMessage` drops `metadata`, which the package never read.
