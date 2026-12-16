import { defineConfig } from 'vite'

// Exercise the shared install widget without shipping the old homepage.
export default defineConfig({
  build: {
    outDir: 'node_modules/.cache/aiur-install',
    emptyOutDir: true,
    rollupOptions: { input: 'tests/fixtures/install.html' }
  }
})
