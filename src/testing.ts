import { splitSqliteStatements } from '@alchemy.run/sql/SqlFile'
import type { Page } from '@playwright/test'
import { build, type Plugin } from 'esbuild'
import { Miniflare, Response as LocalResponse, type MiniflareOptions, type WorkerOptions } from 'miniflare'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

type LocalBindings = Partial<Pick<
  WorkerOptions,
  'bindings' | 'outboundService' | 'serviceBindings' | 'queueProducers' | 'queueConsumers'
>>

export interface SandboxOptions extends LocalBindings {
  main: string
  migrations: string
  databaseBinding?: string
  compatibilityDate?: string
  plugins?: Plugin[]
}

/**
 * Start a disposable Worker with one empty D1 database. Each reload rebuilds
 * from disk and uses the initial configuration plus that reload's overrides.
 */
export async function startSandbox(initial: SandboxOptions) {
  const dbName = initial.databaseBinding ?? 'DB'
  async function options(
    overrides: Partial<Omit<SandboxOptions, 'migrations' | 'databaseBinding'>> = {},
  ): Promise<MiniflareOptions> {
    const {
      main,
      compatibilityDate,
      plugins,
      bindings,
      serviceBindings,
      outboundService,
      queueProducers,
      queueConsumers,
    } = { ...initial, ...overrides }
    const bundle = await build({
      entryPoints: [main],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      conditions: ['worker', 'browser'],
      external: ['node:*', 'cloudflare:*'],
      mainFields: ['module', 'main'],
      plugins,
    })
    return {
      host: '127.0.0.1',
      port: 0,
      cf: false,
      workers: [
        {
          name: 'app',
          modules: [{ type: 'ESModule', path: 'worker.mjs', contents: bundle.outputFiles[0].text }],
          compatibilityDate: compatibilityDate ?? '2026-07-01',
          compatibilityFlags: ['nodejs_compat'],
          d1Databases: [dbName],
          bindings,
          serviceBindings,
          queueProducers,
          queueConsumers,
          // Test doubles opt in explicitly. Never fall through to a live provider.
          outboundService:
            outboundService ?? (() => new LocalResponse('No local provider configured', { status: 503 })),
        },
      ],
    }
  }

  const runtime = new Miniflare(await options())
  const dispose = () => runtime.dispose()
  const database = () => runtime.getD1Database(dbName)
  try {
    const db = await database()
    const names = (await readdir(initial.migrations)).filter((name) => name.endsWith('.sql')).sort()
    for (const name of names) {
      const sql = await readFile(join(initial.migrations, name), 'utf8')
      const statements = splitSqliteStatements(sql)
      if (statements.length) await db.batch(statements.map((statement) => db.prepare(statement)))
    }
    const origin = (await runtime.ready).origin
    return {
      origin,
      database,
      dispose,
      [Symbol.asyncDispose]: dispose,
      async reload(overrides?: Parameters<typeof options>[0]) {
        await runtime.setOptions(await options(overrides))
        if ((await runtime.ready).origin !== origin) throw new Error('Worker origin changed during reload')
      },
      async enqueue<T>(binding: string, message: T) {
        const producer = await runtime.getQueueProducer<T>(binding)
        await producer.send(message)
      },
    }
  } catch (error) {
    await dispose()
    throw error
  }
}

/** Use the signed-in browser's cookies and origin, including on denied requests. */
export async function sessionPost(page: Page, path: string, data: unknown) {
  const origin = new URL(page.url()).origin
  const target = new URL(path, origin)
  if (target.origin !== origin) throw new Error('Session requests must stay on the current origin')
  const response = await page.request.post(target.href, {
    headers: { Origin: origin },
    data,
    maxRedirects: 0,
  })
  if (response.status() === 403) {
    const body = await response.json().catch(() => null)
    if (body?.code === 'MISSING_OR_NULL_ORIGIN' || body?.code === 'INVALID_ORIGIN') {
      throw new Error('Origin validation blocked the request before the permission check')
    }
  }
  return response
}
