---
'autotel': patch
'autotel-tanstack': patch
---

When `isError` accepts a thrown value, `trace` keeps a span status your code set. An explicit `ERROR` counts the call as failed in metrics, `operation.success` and tail sampling. autotel-tanstack leaves the request span `UNSET` when the client disconnects.
