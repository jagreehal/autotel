# Development Guide

Development commands, testing patterns, and common workflows for the Autotel monorepo.

## Commands

### Building

```bash
pnpm build              # Build all packages (uses Turborepo)
pnpm dev                # Watch mode for all packages
```

### Testing

```bash
# Run all tests (unit + integration)
pnpm test

# Package-specific testing (in package directory)
pnpm test               # Unit tests only (vitest.unit.config.ts)
pnpm test:watch         # Unit tests in watch mode
pnpm test:integration   # Integration tests (vitest.integration.config.ts)

# Run single test file
npx vitest run src/functional.test.ts
```

**Important**: The core `autotel` package has separate unit and integration test configs:

- `vitest.unit.config.ts` - Excludes `*.integration.test.ts` files
- `vitest.integration.config.ts` - Only runs `*.integration.test.ts` files

### Linting & Formatting

```bash
pnpm lint               # Lint all packages (oxlint; each package's oxlint.json extends tools/oxlint/)
pnpm format             # Format with Prettier
pnpm type-check         # TypeScript type checking
```

### Quality Check

```bash
pnpm quality            # Runs: build + build-storybook + lint + format + type-check + test + test:integration + check-exports-map + check-semconv-drift
```

`check-exports-map` compares each package's `exports` map with the files the
build wrote. It also checks that `require` conditions in `exports` and `imports`
point at `.d.cts` types. Give `import` and `require` their own `types`:

```json
".": {
  "import": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
  "require": { "types": "./dist/index.d.cts", "default": "./dist/index.cjs" }
}
```

Run it alone with:

```bash
pnpm check-exports-map
pnpm bundle-size          # compare dist sizes against bundle-size-baseline.json
pnpm bundle-size:update   # accept intentional growth, then commit the baseline
pnpm --filter autotel-devtools test:dist   # built ESM smoke test + widget size budgets (after pnpm build)
```

`check-semconv-drift` checks every dotted name in the hand-maintained name
tables (`semconv.ts`, `attrs.ts`, `attributes.ts`, `semantic-conventions.ts`,
`validation-attributes.ts`) against the registry `@opentelemetry/semantic-conventions`
already ships, plus `scripts/semconv-genai-registry.json` for the `gen_ai.*` and
`mcp.*` names that live in the separate GenAI registry. It reports a name that is
unknown upstream, one upstream has deprecated in favour of another, and one we
declared as ours that upstream has since defined itself.

```bash
pnpm check-semconv-drift
node scripts/check-semconv-drift.mjs --self-test   # exercise the checker itself
node scripts/check-semconv-drift.mjs --update      # adopt current names as declared
```

Names we own live in `scripts/semconv-extensions.json`, one line each with the
reason. Adding a new one is a deliberate edit a reviewer sees on the diff. Refresh
the GenAI snapshot with `--update-genai <path-to-semantic-conventions-genai>` when
that registry publishes a new version.

### Running Examples

```bash
# Basic example (demonstrates trace() usage)
pnpm --filter @jagreehal/example-basic start

# HTTP server example
pnpm --filter @jagreehal/example-http start

# Cloudflare Workers example
pnpm --filter cloudflare-example dev
```

### Changesets (Version Management)

```bash
pnpm changeset          # Create a changeset for your changes
pnpm version-packages   # Bump versions based on changesets
pnpm release            # Build and publish to npm
```

When creating changesets:

- Select affected packages (autotel, autotel-subscribers, autotel-edge, etc.)
- Choose semver bump: patch (bug fixes), minor (new features), major (breaking changes)
- Write clear summary for CHANGELOG

### Workspace peer versions

Set each imported workspace peer to `>=` the first published version supporting the exports and methods the package uses. Check that version's API; workspace tests use the current source.

Keep `___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH.onlyUpdatePeerDependentsWhenOutOfRange` set to `true` in `.changeset/config.json` to preserve in-range peers during releases. Run `pnpm check-peer-ranges` after changing peer ranges or release settings.

## Testing Patterns

### OpenTelemetry Utilities

Autotel re-exports common OpenTelemetry utilities in modules organized by purpose. These ship with autotel's dependencies, so you need **no additional installation**.

**Module Organization:**

**`autotel/exporters`** - Span exporters for development and testing:

- `ConsoleSpanExporter` - Print spans to console (development debugging, examples)
- `InMemorySpanExporter` - Collect spans in memory (testing, assertions)

**`autotel/processors`** - Span processors for custom configurations:

- `SimpleSpanProcessor` - Synchronous span processing (testing, immediate export)
- `BatchSpanProcessor` - Async batching (production, custom configs)

**`autotel/testing`** - High-level testing utilities with assertions:

- `createTraceCollector()` - Auto-configured trace collector with helpers. Registers the W3C trace-context and baggage propagator, so `propagation.inject`/`extract` work without `init()`
- Trace-tree helpers: `getSpansByTraceId()`, `getRootSpans()`, `getDescendants()`
- `expectSpan(nameOrCriteria)` - Require exactly one match by name, IDs, kind, and/or attributes
- `assertTraceCreated()`, `assertTraceSucceeded()`, `assertTraceFailed()`, etc.
- Events and metrics testing utilities

**Why re-export?** You get "one install is all you need" without bundle size cost. These come from `@opentelemetry/sdk-trace`, already a dependency.

```typescript
// Development debugging - see spans in console
import { init } from 'autotel';
import { ConsoleSpanExporter } from 'autotel/exporters';

init({
  service: 'my-app',
  spanExporters: [new ConsoleSpanExporter()],
});

// Low-level testing - collect raw OTel spans
import { init } from 'autotel';
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';

const exporter = new InMemorySpanExporter();
init({
  service: 'test',
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});

// Run code under test
await myFunction();

// Assert on collected spans
const spans = exporter.getFinishedSpans();
expect(spans).toHaveLength(1);
```

For most testing scenarios, prefer autotel's high-level `createTraceCollector()` utility from `autotel/testing`, which provides assertion helpers and automatic tracer configuration.

### Test Harnesses

Use provided test harnesses for consistent testing:

```typescript
// Event subscribers
import { SubscriberTestHarness } from 'autotel-subscribers/testing';

const harness = new SubscriberTestHarness(new MySubscriber(config));
await harness.testBasicEvent();
await harness.testErrorHandling();

// High-level trace testing (recommended)
import { createTraceCollector, assertTraceCreated } from 'autotel/testing';

const collector = createTraceCollector();
await myService.doSomething();
assertTraceCreated(collector, 'myService.doSomething');
const root = collector.expectSpan('myService.doSomething');
expect(collector.getSpansByTraceId(root.traceId)).not.toHaveLength(0);

// Low-level testing (when you need raw OTel spans)
import { InMemorySpanExporter } from 'autotel/exporters';
import { SimpleSpanProcessor } from 'autotel/processors';

const exporter = new InMemorySpanExporter();
// Use in tests to capture raw spans
```

### Integration Tests

Integration tests need OpenTelemetry SDK setup, so they live in `*.integration.test.ts` files and run with a separate vitest config.

## Common Development Workflows

### Adding a New Event Subscriber

1. Create new file in `packages/autotel-subscribers/src/`
2. Extend `EventSubscriber` base class
3. Implement `trackEvent(name, attributes?, options?)` (and other track* methods as needed). Accept the optional third argument `options?: EventTrackingOptions`; if present, forward `options.autotel` (e.g. `correlation_id`, `trace_id`, `trace_url`) into your payload so consumers can correlate events with traces.
4. Add export to `packages/autotel-subscribers/src/index.ts`
5. Add entry point to `package.json` exports field
6. Add tests using `SubscriberTestHarness`
7. Create changeset with `pnpm changeset`

### Adding a New Instrumentation Integration

1. Add instrumentation logic to `packages/autotel/src/` (e.g., `redis.ts`)
2. Export from `packages/autotel/src/index.ts`
3. Add entry point to `package.json` exports if tree-shakeable
4. Add tests (unit tests in `.test.ts`, integration tests in `.integration.test.ts`)
5. Update `init.ts` if it needs special SDK configuration
6. Create changeset

### Working with Monorepo Dependencies

- Use `workspace:*` protocol in package.json for internal dependencies
- Changes to dependencies automatically trigger rebuilds (Turborepo cache)
- Install new dependency: `pnpm add <package> --filter <workspace-name>`
- Example: `pnpm add zod --filter autotel`

### Docs code from example apps

Docs pages show code from `apps/example-*` instead of copying it. Mark the lines in the app with `// #region name` and `// #endregion name` (`# #region` in YAML), then render them in the `.mdx` page:

```mdx
import ExampleCode from '../../../components/ExampleCode.astro';
import SeeItRun from '../../../components/SeeItRun.astro';

<SeeItRun app="example-datacontract" />
<ExampleCode app="example-datacontract" file="src/index.ts" region="audit" />
```

A new example app needs a `description` and a `type-check` script in its `package.json`: the [Examples](https://jagreehal.github.io/autotel/examples/) page lists every app from those, with the docs pages that use it. A missing app, file, region or script fails `pnpm --filter autotel-docs build`. `apps/docs/turbo.json` lists the example apps as build inputs, so editing one rebuilds the docs in CI.

## Boundaries

- ✅ **Always do**: Write tests for new features, use test harnesses, follow existing patterns
- ⚠️ **Ask first**: Changing test infrastructure, modifying CI/CD configs
- 🚫 **Never do**: Skip tests, modify test configs without understanding impact, remove failing tests
