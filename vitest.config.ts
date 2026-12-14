import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'], // tests/unit runs without a database: npm run test:unit
    globalSetup: ['tests/global-setup.ts'],
    // Security tests share one database; run files sequentially and each file in order.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
})
