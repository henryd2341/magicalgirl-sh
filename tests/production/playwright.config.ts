import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/pwa',
  testMatch: 'offline.spec.ts',
  timeout: 90_000,
  workers: 1,
  use: { channel: process.env.PWA_BROWSER_CHANNEL || undefined, baseURL: 'http://127.0.0.1:4187' },
  webServer: {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4187 --strictPort',
    port: 4187,
    reuseExistingServer: false,
  },
});
