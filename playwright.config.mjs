// Browser tests of the built page (dist/index.html), run by `npm run test:e2e`.
// They stay out of `npm run check`, which the Vercel build runs.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.mjs',
  fullyParallel: true,
  reporter: [['list']],
  use: { browserName: 'chromium', headless: true },
});
