import { defineConfig } from 'tsdown';
import { tsupCompatOutExtensions } from '../../tsdown.shared.mjs';

export default defineConfig({
  outExtensions: tsupCompatOutExtensions,
  tsconfig: 'tsconfig.build.json',
  entry: {
    index: 'src/index.ts',
    full: 'src/full.ts',
    baggage: 'src/baggage-entry.ts',
    join: 'src/join.ts',
    metrics: 'src/metrics.ts',
    routes: 'src/routes.ts',
    // The exports map declares `autotel-web/privacy`; without an entry here it
    // resolved to a file the build never wrote.
    privacy: 'src/privacy.ts',
  },
  format: ['esm'],
  dts: true,
  sourcemap: false,
  clean: true,
  minify: false, // Let consuming bundlers handle minification
  target: 'es2020',
  platform: 'browser',
  // `platform: 'browser'` folds `process.env.NODE_ENV` to a constant at library
  // build time, which hardcoded `isDevelopment()`. Leave it for the consuming
  // app's bundler to substitute; `dist.test.ts` pins this.
  define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
  treeshake: true,
});
