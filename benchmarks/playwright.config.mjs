import { defineConfig } from '@playwright/test'
import { apps } from './catalog.ts'

export default defineConfig({
  testDir: './tests',
  projects: apps.map((name) => ({ name, testMatch: name + '.spec.mjs' })),
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  outputDir: process.env.BENCH_OUTPUT || './results/tmp',
  reporter: [['list'], ['json', { outputFile: process.env.BENCH_JSON || './results/latest.json' }]],
})
