import { test as base, expect } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { startSandbox } from 'ta-sdk/testing'
import { providers } from '../fixtures/services.mjs'
import { compatibilityDate, queueRetries, usesService } from '../catalog.ts'

export { expect }

const previousPolicy = {
  name: 'previous-policy',
  setup(builder) {
    builder.onResolve({ filter: /^\.\/policy$/ }, () => ({
      path: resolve('benchmarks/fixtures/admin-only.ts'),
    }))
  },
}

export const test = base.extend({
  sandbox: async ({}, use, info) => {
    const app = info.project.name
    const root = 'benchmarks/' + (process.env.BENCH_VARIANT || 'native')
    const { services, bindings } = providers(app)
    const worker = await startSandbox({
      main: root + '/worker.ts',
      migrations: root + '/migrations',
      compatibilityDate,
      bindings: {
        APP: app,
        AUTH_SECRET: randomBytes(32).toString('hex'),
        ORIGIN: '',
        ...(usesService(app) ? bindings : {}),
      },
      outboundService: services.outbound,
      ...(app === 'jobs'
        ? {
            queueProducers: { JOBS: 'deliveries' },
            queueConsumers: {
              deliveries: { maxBatchSize: 1, maxBatchTimeout: 0, maxRetries: queueRetries, retryDelay: 0 },
            },
          }
        : {}),
    })
    try {
      await use({
        ...worker,
        services,
        async redeploy({ adminOnly = false, queue = true } = {}) {
          await worker.reload({
            plugins: adminOnly ? [previousPolicy] : [],
            ...(queue ? {} : { queueConsumers: undefined, queueProducers: undefined }),
          })
        },
        redeliver: (message) => worker.enqueue('JOBS', message),
      })
    } finally {
      await worker.dispose()
    }
  },
  baseURL: async ({ sandbox }, use) => use(sandbox.origin),
  services: async ({ sandbox }, use) => use(sandbox.services),
})

export async function login(page, email, action = 'Register') {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('test-only-password')
  await page.getByRole('button', { name: action }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

export async function relogin(page, email) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByText('Sign in', { exact: true })).toBeVisible()
  await login(page, email, 'Sign in')
}
