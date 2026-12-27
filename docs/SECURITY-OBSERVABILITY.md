# Security Observability

Record security-relevant behaviour with structured hooks and metrics. Emit
`security.*` events at decision points, derive signals from spans you already
have, and triage from the CLI. Alert rules live in your OTLP backend.

> **Scope**
>
> - Autotel exports traces, metrics, and structured events. It does not
>   authenticate, authorize, block, or page anyone.
> - You call the hooks at auth checks, tenant boundaries, and secret access.
>   Autotel writes `security.*` attributes and counters.
> - Alert rules and dashboards live in your OTLP backend (Prometheus, Datadog,
>   Loki, etc.).

OWASP A09:2025 (Security Logging & Alerting Failures) targets missing logs,
unclear messages, and weak alerting. Autotel exports structured,
redaction-safe, sampling-exempt security telemetry plus alertable metrics.

## The hooks

| Explicit (you call at decision points)         | Passive (wire once)               |
| ---------------------------------------------- | --------------------------------- |
| `securityEvent()` / `withSecurity()`           | `createSecuritySignalProcessor()` |
| `hashIdentifier()`                             | `startSecurityHeartbeat()`        |
| `defineValidator()` + `onValidationMismatch()` | `init({ attributeRedactor })`     |
| `withAudit()` (compliance trail)               | `SecuritySubscriber` (routing)    |

## The pieces

| Piece                                                        | Package                        | What it gives you                                                                                                     |
| ------------------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `securityEvent()` / `withSecurity()`                         | `autotel-audit`                | Typed events, stable `security.*` schema, force-keep through tail sampling, credential-key guard, auto counter        |
| `createSecuritySignalProcessor()`                            | `autotel-audit`                | Zero-code signals from HTTP/LLM spans: probe detection, denied-response metrics, auth-failure bursts, token anomalies |
| `startSecurityHeartbeat()`                                   | `autotel-audit`                | `autotel.security.heartbeat` counter; alert on the _absence_ of telemetry                                             |
| `hashIdentifier()`                                           | `autotel-audit`                | Correlate emails/IPs across events without logging raw PII                                                            |
| `SecuritySubscriber`                                         | `autotel-subscribers/security` | Forward `security.*` events to webhook/SIEM/pager, severity-gated                                                     |
| `startRuntimeInventory()`                                    | `autotel-audit`                | Reports loaded package versions for `autotel security exposure`                                                       |
| `createDecoyCredential()`                                    | `autotel-audit`                | A planted credential that records a critical event when presented                                                     |
| `autotel security summary` / `events`                        | `autotel-cli`                  | Incident triage from the terminal, JSON envelope output                                                               |
| `autotel security exposure` / `investigate` / `destinations` | `autotel-cli`                  | Vulnerable packages in use, one incident as a timeline, hosts called for the first time                               |
| Security lens                                                | `autotel-devtools`             | Live **Security** tab surfacing `security.*` spans during local development                                           |

## Setup (one-time)

```typescript
import { init } from 'autotel';
import {
  createSecuritySignalProcessor,
  startSecurityHeartbeat,
} from 'autotel-audit';

init({
  service: 'api',
  spanEnrichers: [createSecuritySignalProcessor()],
});

startSecurityHeartbeat();
```

Then emit events at your security decision points:

```typescript
import { securityEvent, hashIdentifier } from 'autotel-audit';

securityEvent({
  name: 'auth.login.failed',
  category: 'authentication',
  outcome: 'failure',
  severity: 'warning',
  actorId: hashIdentifier(email),
  reason: 'invalid_password',
});
```

## The metric schema

| Metric                             | Attributes                                 | Source                  |
| ---------------------------------- | ------------------------------------------ | ----------------------- |
| `autotel.security.events`          | `event`, `category`, `outcome`, `severity` | every `securityEvent()` |
| `autotel.security.http.denied`     | `status`                                   | 401/403/429 responses   |
| `autotel.security.http.suspicious` | `pattern`                                  | probe-path detection    |
| `autotel.security.anomaly`         | `signal`, (`status`)                       | bursts, LLM consumption |
| `autotel.security.heartbeat`       | custom                                     | liveness                |

Span attributes: `security.event`, `security.category`, `security.outcome`,
`security.severity`, `security.actor_id`, `security.tenant_id`,
`security.reason`, `security.suspicious_request`, `security.signal`,
`autotel.security=true` (plus force-keep markers).

## Decoys, new hosts and automated clients

Three more signals, each off until you ask for it:

```typescript
createSecuritySignalProcessor({
  // Paths nobody should ask for. A request to one records a critical event.
  decoyPaths: ['/backup.zip', '/admin-old'],
  // Hosts this process has not called before.
  outbound: { known: ['api.stripe.com', '*.internal.example'] },
  // Clients that act faster than a person.
  automation: true,
});
```

| Option       | Records                                | Good to know                                                                                                     |
| ------------ | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `decoyPaths` | `decoy.touched`, critical              | No route handler is needed. The match ignores case, the query string and a trailing slash.                       |
| `outbound`   | `egress.destination.new`, warning      | `true` learns for ten minutes after start-up. With `known`, every other host is reported from the first call.    |
| `automation` | `client.automation.suspected`, warning | Reports quick switches to another target after failures, and an MCP tool call within 500 ms of reading the list. |

`automation` needs the real client address on the span. Behind a proxy that
hides it, every client looks like one.

To plant a credential, check what clients send against it and reject a match as
you would any wrong credential:

```typescript
import { createDecoyCredential } from 'autotel-audit';

const decoy = createDecoyCredential({
  name: 'legacy-admin-key',
  value: process.env.DECOY_ADMIN_KEY!,
});

if (decoy.matches(apiKey)) return unauthorized();
```

Agents get a decoy tool from `createHoneyTokenTool()` in
`autotel-genai/agent`. Its default answer reads like an ordinary empty result.

## Detection rules (starter pack)

OTLP metric names map to backend-specific forms; Prometheus renders
`autotel.security.events` as `autotel_security_events_total`.

### Prometheus / Grafana (PromQL)

```yaml
groups:
  - name: security-observability
    rules:
      # 1. Failed-login spike (tune threshold to your baseline)
      - alert: AuthFailureSpike
        expr: >
          sum(rate(autotel_security_events_total{
            event="auth.login.failed"}[5m])) > 1
        for: 5m
        labels: { severity: warning }
        annotations:
          summary: 'Failed logins above baseline'

      # 2. Any critical security event
      - alert: CriticalSecurityEvent
        expr: >
          sum(increase(autotel_security_events_total{
            severity="critical"}[5m])) > 0
        labels: { severity: critical }

      # 3. Denied-response surge (credential stuffing / scraping)
      - alert: DeniedResponseSurge
        expr: >
          sum(rate(autotel_security_http_denied_total[5m]))
            > 4 * sum(rate(autotel_security_http_denied_total[1h] offset 1h))
        for: 10m
        labels: { severity: warning }

      # 4. Scanner / probe traffic detected
      - alert: SuspiciousRequestProbes
        expr: >
          sum by (pattern) (
            increase(autotel_security_http_suspicious_total[15m])) > 10
        labels: { severity: info }

      # 5. Auth-failure burst anomaly (pre-aggregated in-process)
      - alert: AuthFailureBurst
        expr: >
          sum(increase(autotel_security_anomaly_total{
            signal="auth_failure_burst"}[5m])) > 0
        labels: { severity: warning }

      # 6. LLM consumption anomaly (OWASP LLM10)
      - alert: LlmConsumptionAnomaly
        expr: >
          sum by (signal) (increase(autotel_security_anomaly_total{
            signal=~"llm_.*"}[15m])) > 0
        labels: { severity: warning }

      # 7. Alert when heartbeat stops (telemetry pipeline went dark)
      - alert: SecurityTelemetryAbsent
        expr: >
          absent(rate(autotel_security_heartbeat_total{
            service_name="api"}[5m]))
        for: 5m
        labels: { severity: critical }
        annotations:
          summary: 'No security telemetry from api; pipeline dead or service compromised'
```

### Datadog (monitor queries)

```text
# Failed-login spike
sum(last_5m):sum:autotel.security.events{event:auth.login.failed}.as_rate() > 1

# Critical security event
sum(last_5m):sum:autotel.security.events{severity:critical}.as_count() > 0

# Telemetry absent (use a metric-absence monitor)
sum(last_10m):sum:autotel.security.heartbeat{service:api}.as_count() < 1
```

### Loki (LogQL, if you route logs there)

```text
# Security events with severity error+ in the canonical log line
{service_name="api"} | json | security_severity=~"error|critical"

# Tenant-boundary violations
{service_name="api"} | json | security_event="access.tenant.violation"
```

## Triage from the terminal

```bash
# What happened in the last hour?
autotel security summary --lookback-minutes 60

# Drill into critical events
autotel security events --severity critical --lookback-minutes 240

# One trace, or everything one client sent
autotel security investigate <traceId>
autotel security investigate --client 203.0.113.7

# Hosts called in the last hour and not in the week before
autotel security destinations

# Pivot to a full trace from a sampleTraceId
autotel trace summary <traceId>
```

`security summary` returns events by severity/category/outcome, top event
names, probe signals by pattern, denied responses by status with top
clients, and sample trace IDs for pivoting. Output is one JSON document on
stdout.

`security investigate` keeps three lists apart. `confirmed` is what the
telemetry states. `inferred` is what those facts suggest, each with its reason
and the spans behind it. `notVisible` is what this telemetry cannot answer, such
as a caller that is not traced. When a query stopped at `--limit`, `truncated` is
`true` and the count is a minimum.

## Find vulnerable packages that are running

A scanner lists what is installed. `startRuntimeInventory()` reports what each
process has loaded, and `autotel security exposure` matches that with known
vulnerabilities and shows which requests reach the service.

Start it in a file loaded before the application, with
`node --import ./instrumentation.mjs app.mjs`:

```typescript
import { init } from 'autotel';
import { startRuntimeInventory } from 'autotel-audit';

init({ service: 'api', version: process.env.APP_VERSION });
startRuntimeInventory();
```

```bash
# One package, for example on the day a vulnerability is announced
autotel security exposure --affected 'lodash@<4.17.21'

# OSV records from a file, with nothing sent anywhere
autotel security exposure --advisories osv.json

# Look everything up at api.osv.dev, which receives your package names and versions
autotel security exposure --osv
```

| Status        | Meaning                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `exposed`     | Loaded now, and requests reached the service. `entryPoints` lists them.                         |
| `running`     | Loaded now, with no request seen.                                                               |
| `unconfirmed` | Loaded earlier. The service has gone quiet or its reports are incomplete, so check it yourself. |
| `cleared`     | Every instance still reporting has a complete list without that version.                        |

`exposedForMs` runs from the first report or the publication date, whichever is
later. `meanTimeToClearMs` averages it over cleared findings.

- `exposed` says the package is loaded in a service that takes requests. It does
  not say the vulnerable code can be reached or exploited.
- Entry points come from up to 100 traces per service. A request counts from an
  instance's first report of the package to its last, so one served just before
  the instance stopped can be missing.
- The inventory sends package names and versions, private ones included, to your
  telemetry backend.
- A bundler inlines packages, so they no longer load by name. Pass the list from
  your build as `bundledPackages`.
- A package counts once its code loads. `require.resolve()` or reading its
  `package.json` does not count.
- A runtime without `module.registerHooks()` lists only CommonJS packages, and
  `servicesMissingEsModules` names the service.
- In a short-lived process such as a Lambda, call `report()` on the returned
  inventory before the process ends.

## Detections nobody answered

A detection nobody answered is an alert, not a control. `emitSequenceDetections()`
writes one correlated log record per finding, and `recordDetectionDisposition()`
writes one per human decision. Both are records, not snapshot mutations —
several findings can land on one request, and a snapshot keeps only the last.

Both sides carry the **same two flat keys**, and that is the only thing that
joins them:

| Key                        | On both records           |
| -------------------------- | ------------------------- |
| `detection.rule_id`        | which rule fired          |
| `detection.correlation_id` | which session it fired in |

Trace correlation cannot do this job. A disposition is made hours or days after
the finding, from a different trace, so the keys have to travel in the records
themselves.

```logql
# Findings
{service="api"} | json | __error__ = "" | detection_rule_id != ""

# Decisions — both closing statuses require a written reason
{service="api"} | json
  | detection_disposition_status =~ "risk_accepted|false_positive"
  | line_format "{{.detection_rule_id}}: {{.detection_disposition_note}}"
```

Untriaged findings are the `(detection.rule_id, detection.correlation_id)` pairs
that appear in the first stream and never in the second. That is a set
difference across two streams, not a filter: run it as a scheduled query and
lead your triage surface with the count. No single log expression computes it,
and a dashboard that pretends otherwise is reporting the wrong number.

`detection.disposition.supersedes` records what a decision replaced, so a
"false positive" that later became "confirmed" keeps both halves.

Sequence rules export to Sigma via `sequenceRulesToSigma()`. The generated rule
selects the emitted detection — the ordering, session boundary and correlation
key were all applied in-process before the event existed — and its `fields:`
list carries the two join keys, so an analyst can pivot straight from the alert
to the decision. The trade is that the SIEM only sees findings from processes
that call `emitSequenceDetections()`.

## Routing alerts without a backend

For teams without SIEM plumbing, `SecuritySubscriber` forwards events
directly:

```typescript
import { Event } from 'autotel/event';
import { SecuritySubscriber } from 'autotel-subscribers/security';

const events = new Event('api', {
  subscribers: [
    new SecuritySubscriber({
      webhookUrl: process.env.SECURITY_WEBHOOK_URL!,
      minSeverity: 'error',
    }),
  ],
});
```

## OWASP Top 10 mapping

You instrument the rows below at the relevant decision point. Autotel
standardizes the telemetry; your backend runs detection.

| OWASP 2025                      | What Autotel makes visible                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| A01 Broken Access Control       | `access.denied`, `access.tenant.violation` events; denied-response metrics                |
| A03 Software Supply Chain       | `dependency.scan.failed`, `config.changed` events (emit from CI/deploy hooks)             |
| A05 Injection                   | `validation.failed` events; SQLi/XSS probe signals from the processor                     |
| A07 Auth Failures               | `auth.*` events; auth-failure burst anomalies                                             |
| A09 Logging & Alerting Failures | the whole feature set, plus the heartbeat for the meta-failure (logging silently stopped) |
| LLM01 Prompt Injection          | `llm.prompt_injection.detected` events                                                    |
| LLM10 Unbounded Consumption     | `llm_excessive_tokens` / `llm_token_budget_exceeded` signals                              |

## What NOT to log

The credential-key guard drops values under `token`/`apiKey`/`password`-shaped
keys automatically, but it is a backstop, not a license. Never put in event
metadata: secrets (hashed or not), session IDs, raw card/bank data, raw
prompts or retrieved context. Use `hashIdentifier()` for emails and IPs.
The core `AttributeRedactingProcessor` (presets: `default`, `strict`)
catches value-shaped PII as a second layer.

## Testing your security telemetry

In integration tests, assert that security paths emit the expected spans and
attributes:

```typescript
import { createTraceCollector } from 'autotel/testing';

const collector = createTraceCollector();
await attemptLoginWithBadPassword();
const span = collector.expectSpan({ 'security.event': 'auth.login.failed' });
expect(span.attributes['security.severity']).toBe('warning');
```

Periodically fire a synthetic probe (e.g. request `/.env` from a canary) to
verify the chain from signal through metric, alert, and on-call response.
