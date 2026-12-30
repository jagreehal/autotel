---
'autotel': minor
'autotel-genai': minor
'autotel-web': minor
---

Mask credentials in more places by default.

- `attributeRedactor` reads the JSON in tool calls, tool definitions, chat messages and system instructions: `{"password":"…"}` exports as `{"password":"[REDACTED]"}`. Content stays within your `maxContentBytes`.
- The `'default'` preset masks Bearer tokens and JWTs, in Node and in the browser.
- Development and staging redact credential keys such as `user.password`. Set `AUTOTEL_REDACT_PII=off` to see the values.
