# autotel-mcp-use

## 0.1.0

### Minor Changes

- 0021bb0: Trace MCP Apps built with mcp-use, and see more of each MCP request.

  - **mcp-use** (`autotel-mcp-use`, new): `mcpUseTracing()` traces tool calls, resource reads and prompts. `instrumentMcpUse()` flushes on close.
  - **MCP** (`autotel-mcp-instrumentation`): `traceWholeRequest` includes validation in each span. Cancelled requests carry `mcp.request.cancelled`, call events carry `geo.country.iso_code`, spans report output schema failures, and view URIs drop their cache key.
  - **Skybridge** (`autotel-skybridge`): `viewErrorTool()` traces errors from your views and links them to the call that rendered the view.
  - **Core** (`autotel`, `autotel-edge`): an error you record and rethrow appears once on its span. In `autotel`, spans you set to `UNSET` leave out `operation.success`.

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel-mcp-instrumentation@63.2.0
