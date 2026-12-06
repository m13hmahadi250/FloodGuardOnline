import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** Exercise the actual built frontend and compiled backend, not Vite's dev transforms. */
export default defineConfig({
  ...base,
  webServer: [
    {
      command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 3000 --strictPort',
      url: 'http://127.0.0.1:3000',
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command: 'node server-dist/index.mjs',
      url: 'http://127.0.0.1:2567/health',
      env: {
        NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '2567',
        // Local production harness only. The deployed allowlist is the HTTPS website.
        ALLOWED_ORIGINS: 'http://127.0.0.1:3000', TRUST_PROXY_HOPS: '0',
      },
      reuseExistingServer: false,
      timeout: 30000,
    },
  ],
});
