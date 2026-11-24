import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@poe2/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@poe2/pob2': path.resolve(__dirname, 'packages/pob2/src/index.ts'),
      '@poe2/planner': path.resolve(__dirname, 'packages/planner/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'scripts/**/*.test.ts', 'apps/**/*.test.ts'],
    environment: 'node',
  },
});
