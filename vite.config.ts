
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [react(), ...(process.env.SINGLE ? [viteSingleFile()] : [])],
  base: './',
  test: { environment: 'jsdom', globals: true, testTimeout: 30000, include: ['src/tests/**/*.test.{ts,tsx}'] },
  build: {
    outDir: 'docs',
    // `docs/` also holds committed hand-written documentation (docs/econometrics).
    // Keep it instead of letting Vite wipe the folder on every production build.
    emptyOutDir: false,
  },
});
