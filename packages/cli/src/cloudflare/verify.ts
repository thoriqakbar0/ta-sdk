import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { StackPlan } from 'alchemy/Alchemist'
import { sameSchema } from '../migrations/diff.ts'
import type { generate } from './generate.ts'

type Target = Awaited<ReturnType<typeof generate>>
const ledger = 'SELECT name, hash FROM "__alchemy_migrations" ORDER BY id'
const tables = `SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL
  AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name != '__alchemy_migrations'`

async function read(url: string, sql?: string) {
  const response = await fetch(url, {
    method: sql ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN,
      'Content-Type': 'application/json',
    },
    redirect: 'error',
    body: sql ? JSON.stringify({ sql }) : undefined,
  })
  if (!response.ok) throw new Error('Could not verify D1 migration history.')
  const data = await response.json()
  if (data.success !== true || !Array.isArray(data.result)) throw new Error('Invalid D1 history response.')
  return data
}

async function query(url: string, sql: string): Promise<Record<string, unknown>[]> {
  const { result } = await read(url, sql)
  if (result.length !== 1 || result[0]?.success !== true || !Array.isArray(result[0].results)) {
    throw new Error('Could not verify D1 migration history.')
  }
  return result[0].results
}

export async function verifyFiles(stack: string, migrations: { name: string; sql: string }[]) {
  const folder = join(dirname(stack), 'migrations')
  const names = await readdir(folder)
  if (names.length !== migrations.length) throw new Error('Migration files changed. Preview again.')
  for (const { name, sql } of migrations) {
    if (await readFile(join(folder, name), 'utf8') !== sql) {
      throw new Error('Migration changed: ' + name + '. Preview again.')
    }
  }
}

export async function verify(target: Target) {
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + target.account + '/d1/database'
  const { result, result_info: info } = await read(base + '?name=' + encodeURIComponent(target.name))
  if (!info || info.total_count !== result.length || result.length > 1) {
    throw new Error('Cannot identify a unique D1 database.')
  }
  if (!result.length) return { id: undefined, applied: 0 }
  const { uuid, name } = result[0]
  if (name !== target.name || typeof uuid !== 'string' || !/^[a-f0-9-]{36}$/i.test(uuid)) {
    throw new Error('Unexpected D1 database identity.')
  }
  const url = base + '/' + uuid + '/query'
  const rows = await query(url, ledger)
  if (!rows.length || target.unsaved) throw new Error('Missing D1 migration history or app snapshots.')
  for (const [i, row] of rows.entries()) {
    const file = target.migrations[i]
    if (!file || row.name !== file.name || row.hash !== file.hash) {
      throw new Error('D1 migration history differs at #' + (i + 1) + '. Restore original files.')
    }
  }
  const snapshot = target.migrations[rows.length - 1]!.snapshot
  const actual = await query(url, tables)
  if (!sameSchema(actual.map(row => String(row.sql)), [...snapshot.auth, ...snapshot.models])) {
    throw new Error('D1 schema differs from its migration history.')
  }
  return { id: uuid, applied: rows.length }
}

export function previewHistory(target: Target, applied: number) {
  const pending = target.migrations.slice(applied)
  console.log('D1', target.name, '|', applied, 'applied |', pending.length, 'pending')
  for (const file of pending) {
    console.log('  ' + file.name)
    for (const change of file.changes) console.log('    ' + change)
  }
  if (target.unsaved) console.log('Initial preview only. Run pnpm ta migrate to save migration history.')
}

export function checkState(plan: StackPlan, verified: Awaited<ReturnType<typeof verify>>, target: Target) {
  const row = plan.resources.find(r => r.resourceType === 'Cloudflare.D1Database')
  if (!row) throw new Error('Missing D1 resource in Alchemy plan.')
  if (!verified.id && row.action === 'create') return
  const node = plan.native.resources[row.fqn]
  const state = node && 'state' in node ? node.state?.attr : undefined
  if (!verified.id || !['update', 'noop'].includes(row.action) ||
      state?.databaseId !== verified.id || state?.accountId !== target.account) {
    throw new Error('Restore the matching Alchemy stack state before deploying. No changes applied.')
  }
  if (verified.applied < target.migrations.length && row.action !== 'update') {
    throw new Error('Alchemy did not plan the pending D1 migrations.')
  }
}
