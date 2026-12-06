import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: {
    format: 'es',
  },
  resolve: {
    alias: {
      '@poe2/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      '@poe2/pob2': path.resolve(__dirname, '../../packages/pob2/src/index.ts'),
      '@poe2/planner': path.resolve(__dirname, '../../packages/planner/src/index.ts'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (
            normalized.includes('/node_modules/@radix-ui/') ||
            normalized.includes('/node_modules/lucide-react/') ||
            normalized.includes('/node_modules/zustand/') ||
            normalized.includes('/node_modules/zundo/')
          ) {
            return 'vendor-ui';
          }
          if (
            normalized.includes('/node_modules/fast-xml-parser/') ||
            normalized.includes('/node_modules/pako/') ||
            normalized.includes('/node_modules/zod/')
          ) {
            return 'vendor-codec';
          }
          if (normalized.includes('/packages/core/src/')) {
            return 'poe2-core';
          }
          if (normalized.includes('/packages/pob2/src/')) {
            return 'poe2-pob2';
          }
          return undefined;
        },
      },
    },
  },
});
