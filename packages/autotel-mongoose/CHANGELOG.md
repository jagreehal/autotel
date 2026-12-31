# autotel-mongoose

## 32.2.15

### Patch Changes

- Updated dependencies [248943f]
  - autotel@9.16.0
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.2

## 32.2.14

### Patch Changes

- Updated dependencies [0021bb0]
  - autotel@9.15.0
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.2

## 32.2.13

### Patch Changes

- Updated dependencies [2c2ab43]
  - autotel@9.14.0
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.2

## 32.2.12

### Patch Changes

- Updated dependencies [e9024e8]
- Updated dependencies [a947ffd]
  - autotel@9.13.0
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.2

## 32.2.11

### Patch Changes

- Updated dependencies [512c29e]
  - autotel@9.12.0
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.2

## 32.2.10

### Patch Changes

- Updated dependencies [681412f]
  - autotel@9.11.1
  - autotel-mongodb@0.2.2
  - autotel-db@0.1.3

## 32.2.9

### Patch Changes

- Updated dependencies [cc108c9]
  - autotel@9.11.0
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.1

## 32.2.8

### Patch Changes

- Updated dependencies [5ef7958]
  - autotel@9.10.1
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.1

## 32.2.7

### Patch Changes

- 7fce0e6: CommonJS TypeScript projects can import these packages: the `require` condition resolves to `.d.cts` types. In `autotel-aws`, `init()` applies `autoDetectResources` and `headers`, `getAWSResourceDetectors()` includes Lambda, and the CloudWatch exporters warn once when CloudWatch rejects an export.
- Updated dependencies [7fce0e6]
  - autotel-db@0.1.3
  - autotel-mongodb@0.2.1

## 32.2.6

### Patch Changes

- Updated dependencies [a0e8d66]
  - autotel@9.10.0
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.2.5

### Patch Changes

- Updated dependencies [2f69e24]
  - autotel@9.9.0
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.2.4

### Patch Changes

- Updated dependencies [3639ef1]
  - autotel@9.8.2
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.2.3

### Patch Changes

- Updated dependencies [9ac5828]
  - autotel@9.8.1
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.2.2

### Patch Changes

- Updated dependencies [609819e]
  - autotel@9.8.0
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.2.1

### Patch Changes

- Updated dependencies [83343d0]
  - autotel@9.7.1
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.2.0

### Minor Changes

- 571b886: Trace MongoDB commands and Mongoose transactions, and mark returned error Results on the span.

  **autotel**

  - `trace({ name, result: true }, fn)` marks the span ERROR and sets `error.type` when the function returns `{ ok: false, error }`.
  - One warning names an OTLP endpoint that refuses connections, with the command that starts `autotel-devtools`.

  **autotel-mongodb**

  - `traceMongoCommands(new MongoDBInstrumentation())` gives native driver spans (3 to 7) value-free `db.query.text` and the `db.collection.name` of the command they ran. It supersedes `serializeMongoCommand`, now deprecated, which shows the collection as `?`.
  - `serializeMongoPayload` and `mongoPayloadKey` give a Mongoose operation's text and hash key.
  - `serializeMongoStatement` keeps one entry per shape in `$or`, `$and` and `$nor`, and each entry of other arrays in order.

  **autotel-mongoose**

  - `mongoose.transaction` spans with `db.transaction.attempts` and `db.transaction.outcome`, plus commit and abort spans.
  - One `db.statement.hash` per write, whatever document it carries or fields it sets. Text shows written documents as `?`, shorthand updates as `$set`, and up to 512 characters of an update. Write hashes and text take new values.
  - `SerializerPayload.updatePipeline` holds an update that is a pipeline.

  **autotel-db**

  - `queryIdentity()` groups statements by collection as well as text, under new key strings.

### Patch Changes

- Updated dependencies [571b886]
  - autotel@9.7.0
  - autotel-db@0.1.2
  - autotel-mongodb@0.2.0

## 32.1.3

### Patch Changes

- Updated dependencies [3907460]
  - autotel@9.6.0
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.1.2

### Patch Changes

- Updated dependencies [6574e6b]
  - autotel@9.5.2
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.1.1

### Patch Changes

- Updated dependencies [150bc3f]
  - autotel@9.5.1
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.1.0

### Minor Changes

- 30f6fd4: **autotel**

  - `ctx.event(name, attributes)` records an OpenTelemetry event correlated to the span, the same call as autotel-web's `s.event`. `ctx.track` stays product analytics for subscribers.
  - Events export by default once there is an endpoint. With `logs` unset, autotel's log exporter sends records with an `eventName`; `logs: true` adds every log record. `logs: false` turns it off and warns once when an event reaches no destination.
  - `ctx.event`, `transition()` history and feature-flag evaluations share one record shape: the name as `eventName`, body and `event.name`, at INFO.

  **autotel-mongoose**

  - A query or aggregate read through `.cursor()`, `for await`, `eachAsync()` or a stream gets one span that ends with the cursor.
  - `replaceOne()`, `distinct()` and `connection.aggregate()` are traced.
  - `server.address`, `server.port` and `db.namespace` come from each model's connection. `dbName`, `peerName` and `peerPort` override them.

  **autotel-devtools**

  - The trace hover card lists "Where the time went" in start order and skips spans under 1% of the trace. A trace with nothing beyond its name opens no card.
  - The span panel opens "Resource & auto" when the app set no attributes.

### Patch Changes

- Updated dependencies [30f6fd4]
  - autotel@9.5.0
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.0.4

### Patch Changes

- Updated dependencies [25a7255]
  - autotel@9.4.0
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.0.3

### Patch Changes

- Updated dependencies [ec63862]
  - autotel@9.3.0
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.0.2

### Patch Changes

- Updated dependencies [e3cf957]
  - autotel@9.2.0
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.0.1

### Patch Changes

- Updated dependencies [80a7f9a]
  - autotel@9.1.0
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.2

## 32.0.0

### Major Changes

- 039f92c: Adopt OpenTelemetry JS SDK 3 and add state transitions.

  **SDK 3:** upgrade to Node.js 22.15+ and `@opentelemetry/api` 1.10.

  - Import `@opentelemetry/sdk-trace` in place of `sdk-trace-base`, `sdk-trace-node` and `sdk-trace-web`, and `@opentelemetry/api` in place of `api-logs`.
  - Use `TracerProvider` for the Basic, Node and Web providers, and `trace.setGlobalTracerProvider()` for `register()`.
  - Pass processors an options object: `new BatchSpanProcessor({ exporter })`.
  - Rename `SdkLogRecord` to `ReadWriteLogRecord`. `SpanAttributeValue` in `autotel-subscribers` is now `unknown`.
  - Send to Jaeger over OTLP.
  - `init()` reads `OTEL_BSP_*`, `OTEL_SPAN_*` and `OTEL_ATTRIBUTE_*`.

  **State transitions:**

  - **autotel:** `transition()` counts `autotel.state.transitions` after a persisted write, whatever the sampling decision. `init()` warns when another tracer provider holds the global, and sets `deployment.environment` and `deployment.environment.name` to one value, taken from `environment`, then either key in `OTEL_RESOURCE_ATTRIBUTES` or `resourceAttributes`, then `NODE_ENV`.
  - **autotel-subscribers:** `ArchitectureSnapshotSubscriber` adds aggregated `transitions`.
  - **autotel-mongoose:** prototype `watchTransitions()` records transitions from a change stream.
  - **autotel-mcp:** `get_state_transitions` and `get_entity_history` read them. `getMetricSeries` takes `groupBy`, the collector keeps metric temporality and start times, and Loki attribute filters reach structured metadata.

  `autotel-aws/durable` has an install command in its README.

- 3c872f2: Span and route names that group in every backend.

  - **autotel**: `setHttpServerRoute(route, { keepExisting: true })` keeps a route already recorded, and `captureHttpServerRoute()` in `autotel/testing` tests the handoff. `httpClientUrlTemplate` names outbound `http` and `fetch` spans `{method} {url.template}`. `spanEnrichers` receive `onEnding`. A hand-built `ExpressInstrumentation` gets the default `ignoreLayersType`. The `default` and `strict` redactor presets cover bank details and date of birth.
  - **autotel-adapters**: a fuller route already on the server span, such as Express instrumentation's template across nested routers, stays.
  - **autotel-backends**: `otlpRelay` forwards the browser's `user-agent`.
  - **autotel-datadog**: `datadogNames()` from `autotel-datadog/names` sets Datadog's `resource.name` on outbound HTTP and MCP spans and `operation.name` on internal spans.
  - **autotel-devtools**: the logo and favicon are 🔭.
  - **autotel-mongoose**: `instrumentHooks: true` traces every hook except `init`, which fires once per hydrated document. Pass `{ exclude: [] }` to trace it.
  - **autotel-tanstack**: server functions are named `METHOD /_serverFn` with the function id as an attribute. With `router: getRouter()`, requests take their matched route, `basepath` and `rewrite` included, and request spans run under the HTTP server span.
  - **autotel-web**: full-mode fetch and XHR spans with an id in the path are named `METHOD /clients/:id` with `url.template`, lean-mode spans `browser /clients/:id`, and `urlIdPatterns` adds id formats. `captureException()` records an `exception` span, failed chunk loads group as `chunk_load_error`, lean-mode spans carry the response status, and web-vital targets stay under 100 characters.

### Patch Changes

- Updated dependencies [092e810]
- Updated dependencies [6e32484]
- Updated dependencies [039f92c]
- Updated dependencies [092e810]
- Updated dependencies [3c872f2]
  - autotel@9.0.0
  - autotel-mongodb@0.1.2
  - autotel-db@0.1.1

## 31.0.1

### Patch Changes

- eab108d: Update dependencies to their latest releases.
- Updated dependencies [eab108d]
  - autotel@8.2.2
  - autotel-db@0.1.1
  - autotel-mongodb@0.1.1

## 31.0.0

### Major Changes

- d7ec28e: Query insight for MongoDB and Postgres, with a Queries tab in devtools.

  - **`autotel-db`** (new): the shared vocabulary. `hashStatement()` for `db.statement.hash`, `planAttributes()` for `db.plan.*`, and `readPlan()` / `groupQueries()` for readers.
  - **`autotel-mongodb`** (new): `serializeMongoStatement()` and `serializeMongoCommand()` record each query with its values replaced by `?`, so repeats group. `planFromExplain()` reads `explain()` output, including an index suggestion by the Equality, Sort, Range rule.
  - **`autotel-mongoose`**: `db.query.text` records the value-free shape, and every operation sets `db.statement.hash`. To capture values, pass `dbStatementSerializer: (_op, payload) => JSON.stringify(payload)`. The new `explain: 'plan' | 'analyze'` option adds the plan to query and aggregate spans after the query settles.
  - **`autotel-drizzle`**: plans use the shared names (`db.plan.full_scan` for a full scan) and add stages, blocking sorts and a capture status. Inside `db.transaction()`, plans come from a separate pooled connection.
  - **`autotel-devtools`**: a Queries tab groups statements per database with count, p95, rows examined against returned, the plan and its stages, the index to create, and repeats within a trace. The waterfall marks full scans and repeats.
  - **`autotel-mcp`**: `find_repeated_queries` groups through `autotel-db`.

### Patch Changes

- Updated dependencies [d7ec28e]
  - autotel-db@0.1.0
  - autotel-mongodb@0.1.0

## 30.0.0

### Patch Changes

- Updated dependencies [5c6efd2]
  - autotel@7.9.0

## 29.0.0

### Patch Changes

- Updated dependencies [c9323a9]
  - autotel@7.8.0

## 28.0.0

### Patch Changes

- Updated dependencies [0fc0c29]
  - autotel@7.7.0

## 27.1.1

### Patch Changes

- cd007ec: Ship the Apache-2.0 licence text and NOTICE in every published tarball. The
  packages declared `Apache-2.0` in their metadata but carried no licence text,
  so installs had neither the licence nor the trademark reservation.
- Updated dependencies [ec24ab1]
- Updated dependencies [cd007ec]
  - autotel@7.6.2

## 27.1.0

### Minor Changes

- 5218b30: Choose which schema hooks to trace, and name their spans after the operation.

  `instrumentHooks` accepts a selector, the same shape `customMethods` takes:

  ```ts
  instrumentHooks: ['save', 'validate']; // only these
  instrumentHooks: {
    exclude: ['init'];
  } // everything else
  ```

  Reach for it with `init`, which runs once for every document a query hydrates,
  where `save` and `validate` run once per operation. `true` and `false` behave as
  before.

  Hook spans are named after the operation that ran, for every registration form
  Mongoose accepts: `pre(['save', 'validate'], fn)` gives `pre.save` and
  `pre.validate`, and `pre(/^find/, fn)` gives `pre.find` or `pre.findOne`. Both
  forms answer to the selector one operation at a time, and excluding a hook only
  stops its span — the handler still runs.

  Tracing covers the hooks an application registers. Mongoose's own hooks stay out
  of the way, so a schema using `timestamps`, subdocuments or virtuals emits spans
  only for the hooks you wrote.

  `instrumentMongoose()` is safe to call more than once. Mongoose's `Model` and
  `Query` prototypes are shared by every `new mongoose.Mongoose()`, so a second
  call recognises what the first installed and leaves it alone: one span per
  operation either way.

  Methods Mongoose implements with other methods produce one span, not one per
  delegation: `findById` traces as `findById`, without a nested `findOne` for the
  same round trip. A query a hook issues is a separate round trip and keeps its
  own span.

## 27.0.0

### Minor Changes

- 10c3f93: Track the current OpenTelemetry releases: SDK 2.11.0, experimental 0.222.0,
  auto-instrumentations 0.80.0.

  Spans now carry the current names for the attributes OpenTelemetry has renamed,
  so they line up with every other OTel producer:

  | before                | now                         |
  | --------------------- | --------------------------- |
  | `http.method`         | `http.request.method`       |
  | `http.status_code`    | `http.response.status_code` |
  | `http.url`            | `url.full`                  |
  | `http.scheme`         | `url.scheme`                |
  | `http.host`           | `server.address`            |
  | `http.target`         | `url.path` (+ `url.query`)  |
  | `db.system`           | `db.system.name`            |
  | `db.operation`        | `db.operation.name`         |
  | `db.name`             | `db.namespace`              |
  | `db.statement`        | `db.query.text`             |
  | `db.sql.table`        | `db.collection.name`        |
  | `rpc.system`          | `rpc.system.name`           |
  | `messaging.operation` | `messaging.operation.type`  |

  This covers `autotel`, `autotel-aws`, `autotel-cloudflare`, `autotel-tanstack`
  and `autotel-web`. Queries, dashboards and alerts pinned to the previous
  spellings should move to the new ones. `deployment.environment` now ships
  alongside `deployment.environment.name` everywhere, matching what `init()`
  already did.

  Everything that reads spans — `autotel-devtools`, `autotel-terminal`,
  `autotel-mcp`, `autotel-agents`, `autotel-audit`, `autotel-vscode`,
  `autotel-cli` — accepts both spellings, so existing traces keep rendering,
  filtering and aggregating as they did.

  `rpc.service` is unchanged. `autotel-drizzle` and `autotel-plugins` keep their
  `'legacy'` semconv mode exactly as documented.

### Patch Changes

- Updated dependencies [10c3f93]
  - autotel@7.6.0

## 26.0.0

### Patch Changes

- Updated dependencies [a271e71]
  - autotel@7.5.0

## 25.0.0

### Patch Changes

- Updated dependencies [29546bf]
  - autotel@7.4.0

## 24.0.0

### Patch Changes

- Updated dependencies [78c7131]
  - autotel@7.3.0

## 23.0.0

### Patch Changes

- Updated dependencies [7a2f38c]
  - autotel@7.2.0

## 22.0.0

### Minor Changes

- 559ec46: Say what a trace could not see, and what a sequence of calls means.

  A trace that lost a fact and a trace that never could capture it look identical
  once they reach a backend — both read as complete, because the timeline has a
  start and an end. These packages now narrow that claim in-band, on the spans
  themselves.

  **Evidence quality** (`autotel/evidence`). `recordEvidence()` labels one field
  (`observed` / `inferred` / `estimated` / `truncated` / `redacted` / `absent` /
  `unobservable`); `captureCoverageAttributes()` declares which capture surfaces a
  process observes at all. No label means unknown — nothing here asserts
  completeness. The lossy paths now announce themselves: truncated captures set
  `autotel.evidence.input|output`, `recordLLMCost()` labels its figure `estimated`
  (or `unobservable` when no pricing matched) so a price-table number is never
  mistaken for a bill, and `sanitizeAuditPayloadWithEvidence()` reports what a
  privacy profile removed, with the counts covered by the audit event hash.

  **Approvals say whether anyone saw them.** `recordHumanApproval()` stamps
  `agent.consent.evidence`, defaulting to `inferred`: no runtime reports the
  human's click, so most approvals are deduced from the tool having run, and that
  deduction must never be citable as a human decision.

  **Sequence detection** (`autotel-genai/agent`). Ordered steps within one
  session: `denied-then-executed` requires the denial to come first, and
  reversed it does not fire. `emitSequenceDetections()` writes each finding as its
  own correlated log record, and `recordDetectionDisposition()` records what a
  human decided — refusing to close a finding as `false_positive` or
  `risk_accepted` without a written reason. Both sides carry the same flat
  `detection.rule_id` / `detection.correlation_id` keys, which is what joins a
  finding to a decision made hours later in a different trace.
  `sequenceRulesToSigma()` generates SIEM rules from the same rule set.

  **Context compaction** (`autotel-agents`, `autotel-devtools`). Agents replace
  the conversation with a summary and carry on; nothing announces it, but the
  token counts show the discontinuity. Detected per query-source lineage, ignoring
  estimated token counts, surfaced on the Agents timeline as a boundary — not an
  error, since compaction is the agent working correctly. `postCompactionRegression()`
  reports whether the agent started re-reading what it had already seen.

  **Also**: `mcp.security.manifest.digest` fingerprints a tool's text surface, so
  a manifest rewritten after you trusted it reads as changed rather than merely
  scanning clean; `scoreGenAiCompleteness()` distinguishes a missing field from
  one the deployment cannot capture, with a `healthy`/`partial`/`unknown`/`invalid`
  verdict; `autotel doctor --capture` reports which surfaces a project can observe
  at all; and `autotel-mongoose` restores its Mongoose 8 peer range, which had
  been ratcheting with its devDependency while the README always said 8+.

### Patch Changes

- Updated dependencies [559ec46]
  - autotel@7.1.0

## 21.0.0

### Patch Changes

- Updated dependencies [d303348]
  - autotel@7.0.0

## 20.0.0

### Patch Changes

- Updated dependencies [e8f2d0f]
  - autotel@6.5.0

## 19.0.0

### Patch Changes

- Updated dependencies [09888cd]
  - autotel@6.4.0

## 18.0.0

### Patch Changes

- Updated dependencies [fb6bee2]
  - autotel@6.3.0

## 17.0.0

### Patch Changes

- 0f518c6: Refresh dependencies to their latest minor and patch releases, most notably the
  OpenTelemetry SDK (`0.220.x` → `0.221.x`, `2.9.x` → `2.10.x`).

  Majors are deliberately held back for a separate change, including TypeScript 7,
  pnpm 11, chalk 6, jsdom 30 and the ESLint toolchain.

- 0f518c6: Stop publishing source maps. Every package is roughly half the size it was.

  Published output across all packages drops from 18.7 MiB to 7.9 MiB. Installing
  `autotel` downloads 500 KiB gzipped instead of 1,130 KiB. Nothing about the
  shipped JavaScript or type declarations changed.

  Source maps were 55–65% of every package, because each source byte was emitted
  four times: once as ESM, once as CJS, and again inside each format's map, which
  embedded `sourcesContent`. They never reached a consumer's application bundle —
  bundlers read maps and discard them — so the cost was pure install weight in
  exchange for TypeScript stack traces under `node --enable-source-maps`.

  Best-in-class TypeScript libraries do not make that trade. Of fourteen surveyed,
  twelve publish no maps at all (zod, hono, pino, fastify, vitest, vite, rollup,
  undici, commander, tsdown, react, astro), and not one publishes `.d.ts.map`.
  The OpenTelemetry packages do ship maps at around 50% of their size, which is
  the convention this repo had been following.

  The `.d.ts.map` declaration maps were broken regardless: `sourcesContent: false`
  with sources pointing at `../src/*.ts`, which `files` never published, so they
  resolved to nothing on a consumer's machine.

  Maps are still generated for local development. `tsconfig.json` keeps
  `sourceMap` and `declarationMap` on; only `tsconfig.build.json` disables them,
  so debugging the workspace is unchanged.

  This also fixes the bundle-size gate, which had been amplifying every ordinary
  change by 4×. The three packages that were failing it (`autotel-backends` +43.9%,
  `autotel-mcp` +14.4%, `autotel-schema` +12.0%) were not bloated — that growth was
  legitimate new backend code, quadrupled by the build. The baseline is
  regenerated.

- Updated dependencies [0f518c6]
- Updated dependencies [0f518c6]
- Updated dependencies [0f518c6]
  - autotel@6.2.0

## 16.0.0

### Patch Changes

- Updated dependencies [85a0e88]
  - autotel@6.1.0

## 15.0.0

### Patch Changes

- 756345d: Skills no longer ship inside the npm package tarballs. They now live at the repo root under `skills/`, grouped into `core/`, `frameworks/`, `integrations/`, and `contributing/`, as a single source of truth discovered by the skills CLI (`npx skills add jagreehal/autotel --skill <name>`). `skills` is removed from each package's `files` field, so installing a package no longer adds its skill to `node_modules`. Install skills explicitly with the CLI instead.
- Updated dependencies [756345d]
- Updated dependencies [756345d]
  - autotel@6.0.0

## 14.0.0

### Patch Changes

- Updated dependencies [9030f83]
  - autotel@5.0.0

## 13.0.2

### Patch Changes

- aa0617f: fix(autotel-mongoose): stop callback-style hooks leaking their span context to sibling hooks

  Under Kareem's callback protocol (Mongoose < 8), a hook that calls `next()` from
  inside its own async continuation — e.g. `Model.findById(...).then(next)` in a
  pre-save hook — still had its span active when Kareem synchronously advanced the
  chain. The next sibling hook, and every query span it opened, were therefore
  parented to the previous hook's already-ended span, producing deeply mis-nested
  traces (sibling `pre('save')` hooks nested under each other; `post('save')` spans
  nested under `pre('save')`). The wrapped `next` now restores the parent context
  before handing control back to Kareem, keeping sibling hooks as siblings.

## 13.0.1

### Patch Changes

- bc281e3: fix(autotel-mongoose): stop corrupting hook args and leaking hook spans

  Schema hook wrapping now preserves the handler's arity and decides callback-style
  at call time, fixing three defects when `instrumentHooks: true`:

  - **Positional args no longer scrambled.** `post('findOneAndUpdate', (doc, next) => ...)`
    and similar shapes now keep `doc` in its declared position instead of receiving the
    synthetic callback in its place.
  - **Error-handling middleware fires again.** The wrapper previously collapsed every
    handler's arity to 0/1, so Kareem stopped recognising `post('save', (err, doc, next))`
    as error-handling middleware — silently disabling users' error handling and running it
    on the success path with corrupted arguments. Arity is now preserved via
    `Object.defineProperty`, restoring Kareem's exact-arity checks.
  - **Spans no longer leak for synchronous data hooks.** `post('save', (doc) => {})` (and
    the same shape on `validate`, `findOne`, `deleteOne`, `insertMany`, `aggregate`,
    `init`) now finalize instead of hanging open, because callback-style is determined by
    an actual callback at the declared parameter position rather than by arity alone. This
    also removes the need for the `init`-specific carve-out.

## 13.0.0

### Patch Changes

- Updated dependencies [4f4f074]
- Updated dependencies [4f4f074]
  - autotel@4.3.0

## 12.0.2

### Patch Changes

- 3d9e31c: Relicense from MIT to Apache-2.0. The `license` field now reads `Apache-2.0`, and the package ships the Apache-2.0 `LICENSE`. This changes the licence only; there are no API changes. Prior releases remain available under their original MIT terms. See `NOTICE` and `TRADEMARKS.md` in the repository root for attribution and the "autotel" trademark policy.
- Updated dependencies [3d9e31c]
  - autotel@4.2.5

## 12.0.1

### Patch Changes

- 4b7ad78: chore: routine dependency updates

  Refresh runtime and peer dependency ranges across published packages (`ncu`, 3-day release-age cooldown).

  The core `autotel` package moves to the latest OpenTelemetry libraries (stable `2.9.x`, experimental `0.220.x`, semantic-conventions `1.42.x`). This required adapting to a breaking change in `@opentelemetry/sdk-logs`: `BatchLogRecordProcessor` and `SimpleLogRecordProcessor` now take a `{ exporter }` options object instead of a positional exporter argument.

  Notable peer range bumps for consumers: `autotel-aws` (AWS SDK `3.1081`), `autotel-cloudflare` (`@cloudflare/workers-types` v5), `autotel-pact` (`@pact-foundation/pact` v17), `autotel-terminal` (`ai` v7).

- Updated dependencies [4b7ad78]
  - autotel@4.2.4

## 12.0.0

### Patch Changes

- ec47ec8: Google Secure AI Agents observability plus MCP protocol-boundary security observability — additive defense-in-depth across planning, tool use, MCP traffic, triage, and UI surfaces.

  **autotel-mcp-instrumentation**
  - Annotation hints captured as `mcp.tool.*` span attributes (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`, `untrustedContentHint`) to surface malicious-manifest vectors and tool trust profiles.
  - Payload-size signals (`mcp.tool.arguments.size` / `mcp.tool.result.size`) for token-exhaustion and contaminated-output detection without logging content.
  - Output character budgets (`outputCharBudget` + `MCP_CHAR_BUDGETS`) that emit `mcp.security.budget_exceeded` signals and can bridge to unified `security.*` events.
  - Pluggable injection classifier (`securityClassifier`) scanning arguments and results on both client and server, recording `mcp.security.injection.*` signals and bridging suspicious verdicts to `security.*` events without breaking traced calls.
  - `heuristicInjectionClassifier()` as a dependency-free first-pass detector.
  - `spotlight()` to delimit/base64 untrusted content across Node and edge runtimes.
  - `validateToolBudget()` for WebMCP-style text-surface limits.
  - Guard bridge via `guard` config so MCP tool calls count against an `autotel-genai` guard.
  - `applyManifestAssessment()` bridges suspicious manifest verdicts to unified `security.*` events when `bridgeSecurityEvents` is enabled.
  - New `mcp.security.events` counter and `autotel-mcp-instrumentation/security` subpath export.

  **autotel-cli**
  - Add `autotel security mcp` to aggregate MCP security signals: injection verdicts, output-budget breaches, and untrusted-content tool calls.

  **autotel-genai/agent**
  - `AgentPlanClassifier` + `runAgentPlanClassifier()` / `recordPlanRiskAssessment()` with `agent.plan.risk.*` attrs and optional `llm.plan.risk.elevated` security event.
  - `heuristicPlanRiskClassifier()` as a dependency-free first-pass plan-risk tripwire.
  - Export `agentContextFromSpan()` from the agent subpath.

  **autotel-audit**
  - Passive action-chain processor emits `llm.action_chain.suspicious` and stamps unified `security.*` attributes on the destructive span.
  - `llm.manifest.suspicious` and `llm.plan.risk.elevated` added to the suggested security event catalogue.

  **autotel-cloudflare/agents**
  - `tool:approval` events use `recordHumanApproval()` (optional `autotel-genai` peer dependency).

  **autotel-devtools**
  - Agent timeline surfaces consent, policy, injection, guard, security-event, and plan-step badges from the new agent security attributes.

  **autotel-schema**
  - Agent security contract snapshot extended with `agent.plan.risk.*` attributes.

  **autotel**
  - Core `security-schema` remains the shared sink for unified `security.*` events consumed by the agent and MCP observability layers.

  **Packaging**
  - Drop the duplicated `src/` directory from published tarballs across all packages. The shipped `.js.map` sourcemaps already embed original source via `sourcesContent`, so source-level debugging is unchanged while install footprint shrinks ~20–30%.

- Updated dependencies [ec47ec8]
  - autotel@4.2.0

## 11.0.0

### Patch Changes

- Updated dependencies [12c6b6d]
  - autotel@4.1.0

## 10.1.1

### Patch Changes

- b77f040: feat(genai): inline guard and streaming telemetry, surfaced in the devtools GenAI tab

  **autotel-genai** gains two subpath exports and two `events` additions:
  - `./guard`: `createGenAiBudget`, `createGenAiGuard`, `parseGuardRules`, and rule factories for cost, token, tool-call, step, and duration ceilings, plus spin-loop, error-loop, and context-window budgets. A stop rule aborts an `AbortSignal` and throws `GEN_AI_GUARD_STOP`. It records `gen_ai.guard.*` events and `gen_ai.session.*` accumulators.
  - `./streaming`: `createStreamTimer`, `computeStreamTiming`, and `recordStreamTiming` for time-to-first-chunk, output throughput, and the inter-chunk gap distribution. Records `gen_ai.response.time_to_first_chunk` plus the `time_to_finish`, `output_tokens_per_second`, and `time_per_output_chunk` extensions.
  - `setGenAiContent` gates input and output capture and base64-encodes binary parts in place of corrupting them through `JSON.stringify`. New `recordModelWarnings` records the `gen_ai.client.warnings` event.

  **autotel-devtools** reads all of it in the GenAI tab:
  - Reads `gen_ai.usage.cost.usd` and shows it in place of the price-table estimate (cost `source: 'reported'`), and counts it in run totals.
  - Reads the streaming attributes and shows a throughput chip with time-to-first-chunk and tokens/sec.
  - Reads `gen_ai.guard.stopped`, the `gen_ai.guard.stop` and `gen_ai.guard.warning` events, and the `gen_ai.session.*` totals. A chip names the rule that fired.
  - Reads the `gen_ai.client.warnings` event and shows a chip with the count. Exports `GenAiStreaming`, `GenAiGuard`, `GenAiSession`, and `GenAiWarning`.

  **fix(skills)**: packages that ship a `skills/` directory now list `skills` in `package.json#files`, so the skill reaches npm and agents discover it from `node_modules`. This covers autotel-genai and twelve other packages: autotel-adapters, autotel-aws, autotel-backends, autotel-cli, autotel-drizzle, autotel-mongoose, autotel-playwright, autotel-plugins, autotel-sentry, autotel-terminal, autotel-vitest, and autotel-web. The `create-autotel-*` contributor skills now point at tsdown instead of tsup and drop the deleted `skills/index.json` step.

## 10.1.0

### Minor Changes

- 4cd08bf: Trace dynamically-attached statics/methods and callback-style methods more
  faithfully.
  - **Callback-style custom methods** (Node convention: a trailing function
    argument, e.g. `doc.checkValidationErrors(cb)`) now keep their span open and
    active until the callback fires, and run the callback inside the span's
    context. Previously the span finalized on the synchronous return, so the
    method's real work — and any DB calls made inside the callback — were orphaned
    rather than nested under the method span.
  - **Compiled Models attached to a schema** (e.g. `schema.statics.Patches =
mongoose.model(...)`, the pattern used by history/audit plugins) are no longer
    wrapped. Wrapping a Model in a tracing function dropped its own statics
    (`find`, `create`, …) and broke callers; such Models are now skipped at both
    the compile-time scan and on later assignment.
  - **Statics / methods / query helpers added after instrumentation** (a late
    plugin, or an extension assigned after the model first compiles) are now
    wrapped via a write-trapping proxy on the schema collections, so tracing no
    longer depends on the order in which custom functions are attached relative to
    `instrumentMongoose()`.

## 10.0.0

### Patch Changes

- Updated dependencies [db0cce2]
  - autotel@4.0.0

## 9.0.0

### Patch Changes

- Updated dependencies [140fc76]
  - autotel@3.7.0

## 8.1.0

### Minor Changes

- d4b2b30: Automatically trace user-defined statics, instance methods, and query helpers (`schema.statics`, `schema.methods`, `schema.query`) — no manual `trace()` calls and no behavioral side effects. Each call gets an `INTERNAL` span named `mongoose.<Model>.<fn>` with `mongoose.method.*` / `code.function.name` attributes.

  New `customMethods` option controls this with per-category `include`/`exclude` selectors and parameter capture config. Configuration is resolved per Mongoose instance at call time, so a schema object reused across instances/connections honors each instance's own config.

  **Behavior change:** with no `customMethods` option, `instrumentMongoose()` now wraps all custom functions and captures their (redacted) arguments by default. Set `customMethods: false` to disable, or `customMethods: { captureParameters: false }` to keep call spans without serializing arguments. Note that custom-function arguments are often business payloads rather than DB filters, and the default redactor only masks known PII patterns (emails, phones, SSNs, cards).

## 8.0.0

### Patch Changes

- Updated dependencies [47a69ac]
  - autotel@3.6.0

## 7.0.0

### Patch Changes

- Updated dependencies [1c43d26]
- Updated dependencies [3ab5dc3]
  - autotel@3.5.0

## 6.0.0

### Patch Changes

- Updated dependencies [20a1186]
  - autotel@3.4.0

## 5.0.1

### Patch Changes

- 4ce86fc: Refresh package dependencies across the workspace and keep generated lockfile state in sync.

  Add OTLP/protobuf ingestion support to `autotel-devtools` for traces, logs, and metrics. The devtools HTTP receiver now accepts both OTLP/JSON and OTLP/protobuf payloads on the existing `/v1/traces`, `/v1/logs`, and `/v1/metrics` endpoints, decodes protobuf payloads with embedded OTLP schemas, and includes interop coverage using the OpenTelemetry protobuf serializers.

- Updated dependencies [4ce86fc]
  - autotel@3.3.1

## 5.0.0

### Patch Changes

- Updated dependencies [30a485b]
  - autotel@3.3.0

## 4.0.0

### Patch Changes

- Updated dependencies [9fbbc3a]
  - autotel@3.2.0

## 3.0.0

### Patch Changes

- Updated dependencies [614d414]
  - autotel@3.1.0

## 2.0.4

### Patch Changes

- 1a8bedd: Updated dependencies
- Updated dependencies [1a8bedd]
  - autotel@3.0.5

## 2.0.3

### Patch Changes

- 5e146a7: Streamline package surface and align skills with the [Agent Skills specification](https://agentskills.io/specification).
  - Drop `@tanstack/intent` from runtime and dev dependencies, plus the auto-generated `bin/intent.js` shims. Skills still ship under each package's `skills/` directory and are discovered by spec-compliant agents (Claude Code, Cursor, Cline, etc.) via filesystem scan — no consumer-side CLI required.
  - Remove the `autotel/workers` and `autotel/cloudflare` entry points from `autotel`. Cloudflare Workers users should import directly from `autotel-cloudflare` (and its `/logger`, `/sampling`, `/events` subpaths). `autotel` no longer peer-depends on `autotel-cloudflare` or `autotel-edge`.
  - Strip non-spec frontmatter (`type`, `library`, `library_version`, `sources`, `requires`) from all `SKILL.md` files; keep only spec-defined fields (`name`, `description`, optional `license`).
  - Move user-facing skills (`migrate-to-autotel`, `tune-sampling`, `debug-missing-spans`, `build-audit-trails`) into `packages/autotel/skills/` so consumers receive them automatically via npm. Contributor-only skills (`create-autotel-adapter`, `create-autotel-instrumentation`, `create-autotel-exporter`) remain under the repo-root `skills/` directory.
  - Realign `autotel`'s peer dependency ranges to match published versions on npm.
  - Release workflow now refreshes `pnpm-lock.yaml` after `changeset version` so the next Version Packages PR ships with a consistent lockfile.

- Updated dependencies [5e146a7]
  - autotel@3.0.3

## 2.0.2

### Patch Changes

- 5999cb9: Add audit logging capabilities and enhance documentation:
  - **New `autotel-audit` package**: Structured audit logging with compliance-ready features
    - `withAudit()` for wrapping operations with audit metadata and automatic outcome tagging
    - `forceKeepAuditEvent()` to bypass tail-drop sampling for critical audit trails
    - `setAuditAttributes()` for normalized `audit.*` span attributes
    - Type-safe metadata schemas and backend integration support
  - **Documentation enhancements**:
    - Comprehensive integration guide for audit logging
    - Framework-specific setup examples (Express, Fastify, NestJS, Next.js, TanStack)
    - API reference with compliance and sampling strategies
    - Updated documentation site navigation
  - **Runtime helpers and edge improvements**: Enhanced execution logging and request handling across edge runtimes and frameworks

- Updated dependencies [5999cb9]
  - autotel@3.0.2

## 2.0.1

### Patch Changes

- 5d05a3e: Add Cloudflare Workers support to main `autotel` package. Introduces `autotel/workers` and `autotel/cloudflare` entry points that re-export the functional API and Cloudflare-specific instrumentation from `autotel-cloudflare`, providing better DX for Cloudflare users while keeping the core package modular. Updates package exports, build config, and documentation.
- Updated dependencies [5d05a3e]
  - autotel@3.0.1

## 2.0.0

### Patch Changes

- Updated dependencies [b1f3704]
  - autotel@3.0.0

## 1.0.1

### Patch Changes

- dc4908d: Updated deps
- Updated dependencies [dc4908d]
  - autotel@2.26.3

## 1.0.0

### Patch Changes

- 8003fad: feat: migrate autotel-devtools into monorepo and upgrade to TypeScript 6.0
  - migrate `autotel-devtools` (standalone OTLP receiver + Preact web UI) into the monorepo with tsup server build and Vite IIFE widget build
  - add `devtools` support to `autotel.init()` for local `autotel-devtools` usage, including optional embedded startup and shutdown cleanup
  - improve `autotel-web` browser span export behavior by avoiding exporter recursion, feature-detecting `sendBeacon`, and reading HTTP methods from `Request` objects
  - narrow the `autotel-edge` factory marker fix to source code so downstream bundlers do not misoptimize required initializers
  - upgrade all packages to TypeScript 6.0: add `tsconfig.build.json` with `ignoreDeprecations: "6.0"` for tsup DTS generation, add explicit `"types": ["node"]` where missing, set `rootDir` where needed
  - fix Astro docs content collection config for Starlight loader API change
  - fix Playwright version mismatch between autotel-playwright and example-playwright-e2e
  - add `@tanstack/intent` to autotel runtime dependencies (required by published bin)

- Updated dependencies [8003fad]
  - autotel@2.26.0

## 0.0.2

### Patch Changes

- c5f8615: Fix mongoose hook instrumentation to properly handle callback-style hooks by preserving function arity and wrapping the `next` callback for span finalization. Also filter out additional internal Mongoose timestamp hooks to prevent double-wrapping.
