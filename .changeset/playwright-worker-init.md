---
'autotel-playwright': minor
'autotel-mcp': patch
---

`createGlobalSetup()` now initializes autotel in every Playwright worker as well as the runner, so fixture spans reach your backend with a single `globalSetup` file. Workers receive the plain-data options (`service`, `endpoint`, `headers`, `resourceAttributes`, `sampling` and similar) and flush their spans when they finish. A worker that already ran `init()` keeps its own provider.

The autotel-mcp skill now covers reading traces from a running autotel-devtools receiver.
