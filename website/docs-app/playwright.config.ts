import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: ['build-order.spec.ts', 'build-order-focus.spec.ts', 'verify-dashboard.spec.ts', 'verified.spec.ts', 'source-api.spec.ts', 'lifecycle-responsive.spec.ts', 'library.spec.ts', 'links.spec.ts', 'reuse.spec.ts', 'review.spec.ts', 'reading-layout.spec.ts', 'expandable.spec.ts', 'groups.spec.ts', 'directory.spec.ts', 'skills.spec.ts', 'walkthroughs.spec.ts', 'cli-reference.spec.ts', 'overview.spec.ts'],
  outputDir: './test-results',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:43971/docs/' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 43971',
    url: 'http://127.0.0.1:43971/docs/concepts/lifecycle',
    reuseExistingServer: false
  }
})
