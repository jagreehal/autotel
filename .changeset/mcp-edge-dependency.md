---
'autotel-mcp-instrumentation': patch
---

`autotel-edge` (`^7.2.0`) is now a dependency instead of an optional peer. Workers, browser builds and Vite's dependency pre-bundling load the package's tracer from `autotel-edge`, and you get a compatible copy without installing it yourself. Apps that already install `autotel-edge` 7.x share that copy.
