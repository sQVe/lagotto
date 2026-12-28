import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: { include: ['tests/**/*.browser.integration.test.ts'], testTimeout: 60_000 },
});
