import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@poe2/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      '@poe2/pob2': path.resolve(__dirname, '../../packages/pob2/src/index.ts'),
      '@poe2/planner': path.resolve(__dirname, '../../packages/planner/src/index.ts'),
    },
  },
});
