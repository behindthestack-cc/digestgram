import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { testPlaces } from './tests/helpers/places.js';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const apiPort = process.env.PORT ?? '4477';

export default defineConfig({
  plugins: [react(), tailwindcss(), testPlaces()],
  root: '.',
  // Client tests use the same automatic JSX runtime as the tsconfigs. They run in node; one that needs effects or
  // clicks asks for a document in its first line, `// @vitest-environment happy-dom` (tests/helpers/mounted.tsx).
  esbuild: { jsx: 'automatic' },
  // Agent worktrees under .claude/ and Stryker's copy of a mistake run that broke off hold copies of the tests;
  // keep them out of this run.
  // Spread, because vitest bundles its own vite types, so `test` is not a known key of this defineConfig.
  // Tests and hooks get a minute instead of five and ten seconds: many load the whole app, which takes longer beside other runs.
  ...{
    test: {
      exclude: [...configDefaults.exclude, '.claude/**', '.stryker-tmp/**'],
      setupFiles: ['tests/helpers/onlyThisMachine.setup.ts', 'tests/helpers/noPause.setup.ts'],
      testTimeout: 60_000,
      hookTimeout: 60_000,
    },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@shared': path.resolve(rootDir, 'src/shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});
