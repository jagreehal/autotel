import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    globalSetup: './tests/aws/global-setup.ts',
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
