---
'autotel': minor
'autotel-audit': minor
'autotel-genai': major
'autotel-mcp-instrumentation': minor
'autotel-cli': major
---

Find the vulnerable packages your services run, plant decoys, and investigate an incident from the terminal.

- **Exposure** (`autotel-audit`, `autotel-cli`): `startRuntimeInventory()` reports the package versions a process has loaded. `autotel security exposure` matches them with `--affected`, an OSV file or `--osv`, and shows the requests that reach each service.
- **Incidents** (`autotel-cli`): `autotel security investigate` lists what is confirmed, inferred and not visible. `autotel security destinations` lists hosts called for the first time. Security counts carry `truncated`.
- **Signals** (`autotel-audit`): `createSecuritySignalProcessor()` takes `decoyPaths`, `outbound` and `automation`. `createDecoyCredential()` checks for a planted credential. Register the processor in `spanEnrichers`.
- **MCP** (`autotel-mcp-instrumentation`): `mcp.tool.since_list_ms` on the first tool call after a `tools/list`.
- **Processors** (`autotel`): the filtering, renaming, redacting and tail-sampling processors forward `onEnding`.
- **Decoy tool** (`autotel-genai`, breaking): `createHoneyTokenTool()` takes `description` and `result` in place of `bait`, and `execute()` returns text.
- **Node 24** is the minimum version, declared in `engines` by `autotel-cli` (breaking).
