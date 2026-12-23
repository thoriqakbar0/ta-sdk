import { execFileSync } from 'node:child_process'
import { expect, it } from '@effect/vitest'

const drivers = ['@effect/sql-sqlite-node', '@effect/sql-d1']

/** Imports an entry point in a new process and reports the driver packages it loaded. */
const loadedBy = (entry: string) => {
  const script = `
    import { registerHooks } from 'node:module'
    const seen = new Set()
    registerHooks({ load: (url, context, next) => (seen.add(url), next(url, context)) })
    await import(${JSON.stringify(entry)})
    console.log(JSON.stringify([...seen]))`
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  })
  const urls: Array<string> = JSON.parse(output)
  expect(urls.length).toBeGreaterThan(5)
  return drivers.filter((driver) => urls.some((url) => url.includes(`/node_modules/${driver}/`)))
}

it.each([
  ['@ta-sdk/db', []],
  ['@ta-sdk/db/sqlite', ['@effect/sql-sqlite-node']],
  ['@ta-sdk/db/d1', ['@effect/sql-d1']],
])('%s loads only its own driver', (entry, expected) => {
  expect(loadedBy(entry)).toEqual(expected)
  // Starting a process takes seconds on a busy machine.
}, 30_000)
