---
'autotel-cli': minor
'autotel-mcp': minor
---

`autotel map` runs as a CI ratchet on its own:

- `--check` fails the run when the committed `autotel.map.json` no longer matches the code. It compares findings only, so moving a handler or the lines around it leaves the map current. It never writes the map.
- `--require-trace-on-new` fails a `--baseline` run when a new entry point's `trace` check fails. Exempt routes and waived checks don't count. `--format github` reports each one as an error annotation.
- `--baseline` follows a handler moved to another file by its method and path, so the move compares with the route it was.

In CI: `autotel map --check --baseline git:origin/main --require-trace-on-new`.

autotel-mcp adds `import_traces`. It loads an OTLP file from a CI run into the built-in collector, so `get_trace` and the other tools read its spans. It takes what a Collector's `file` exporter writes: JSON, JSON lines or length-prefixed protobuf (`format: proto`). The tool reads files on the server's machine, so only the stdio transport registers it.
