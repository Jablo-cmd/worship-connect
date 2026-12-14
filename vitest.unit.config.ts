import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
// Pure unit tests: no database, no network. `npm run test:unit`.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 15_000 },
})
