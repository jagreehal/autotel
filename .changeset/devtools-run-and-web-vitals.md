---
'autotel-devtools': minor
'autotel-mcp': patch
---

Run your app with the receiver, see Web Vitals, and read what happened around an error.

- `autotel-devtools run -- <command>` starts the receiver and your app together, points `OTEL_EXPORTER_OTLP_*` at it, and exits with the app's code. Add `--verify` to exit 1 when no telemetry arrives, and `--timeout <seconds>` to check a server: it stops the app and passes at the first telemetry.
- The full viewer has a Web Vitals tab: LCP, INP, CLS, FCP and TTFB per page, with the element, resource and timings behind each visit.
- An open error shows the source line that threw, a link to your editor (now including Zed), the user's steps and the request's logs. "Copy for AI" copies it as a prompt for a coding agent.
- Issues sent to Slack, webhooks and agents carry the failing request's own steps and logs, oldest first.
- Log events without a body show their event name.
- The `debug-missing-spans` skill that `autotel-mcp` serves uses `autotel-devtools run --verify` to check that telemetry leaves the app.
