import { defineConfig } from 'vitest/config';

// Vitest's own tracing and autotel-vitest in one run, both ways of adding the
// per-test span. Reads the built package: the SDK module is loaded by Node.
export default defineConfig({
  test: {
    // Loaded by Node, as from node_modules, so tests share the SDK module's collector.
    server: { deps: { external: [/packages\/autotel(-vitest)?\/dist\//] } },
    experimental: {
      openTelemetry: {
        enabled: true,
        sdkPath: './integration/native/otel.mjs',
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'fixture',
          include: ['integration/native/fixture.native.spec.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'setup',
          include: ['integration/native/setup.native.spec.ts'],
          setupFiles: ['autotel-vitest/setup'],
        },
      },
    ],
  },
});
