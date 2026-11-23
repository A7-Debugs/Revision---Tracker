import { defineConfig } from 'vitest/config'
import path from 'node:path'

// Tests run in Europe/London so date maths is exercised across the March/October clock changes.
process.env.TZ = 'Europe/London'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
