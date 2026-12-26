#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Catalog } from '@ta-sdk/interop'

const usage = `ta commands

  ta inspect Page       List the public fields and permitted operations in ta.config.ts
  ta check              Check the catalog for duplicate names and unknown grants
  ta make:model Page    Create Page.ts here without overwriting an existing file
  ta new contacts       Create a local SQLite app
  ta tinker             Open the local app shell
  ta migrate [--plan]   Preview or apply SQLite migrations
  ta deploy --stage NAME [--plan]  Preview or deploy to Cloudflare`

const main = async ([command, model, ...extra]: string[]) => {
  if (!command || command === '--help' || command === '-h') return usage
  if (command === 'migrate') {
    const { migrate } = await import('./migrations/local.ts')
    return migrate(process.argv.slice(3))
  }
  if (command === 'deploy') {
    const { deploy } = await import('./deploy.ts')
    return deploy(process.argv.slice(3))
  }
  const appModel = command === 'make:model' && existsSync('ta.local.ts')
  if (command === 'new' || command === 'tinker' || appModel) {
    const { starter } = await import('./starter.ts')
    return starter(process.argv.slice(2))
  }
  if (extra.length || (model !== undefined && !/^[A-Z][A-Za-z0-9]*$/.test(model))) {
    throw new Error('Use one PascalCase model name.')
  }
  if (command === 'make:model' && model) {
    const source = `import { model, text } from '@ta-sdk/db'

export const ${model} = model('${model}', {
  name: text.min(1).editable(),
})
`
    await writeFile(model + '.ts', source, { flag: 'wx' })
    return 'Created ' + model + '.ts'
  }
  if ((command !== 'inspect' || !model) && (command !== 'check' || model)) {
    throw new Error(usage)
  }
  const { catalog }: { catalog: Catalog } = await import(
    pathToFileURL(resolve('ta.config.ts')).href
  )
  const names = new Set(catalog.outline.map(({ name }) => name))
  if (names.size !== catalog.outline.length) throw new Error('Duplicate operation name.')
  for (const grant of catalog.grants) {
    if (!names.has(grant)) throw new Error('Unknown operation: ' + grant)
  }
  if (!model) return 'Catalog checked.'
  const { inspect } = await import('@ta-sdk/interop')
  const Effect = await import('effect/Effect')
  return JSON.stringify(await Effect.runPromise(inspect(catalog, model)), null, 2)
}

const report = (cause: unknown) => {
  process.exitCode = 1
  console.error(cause instanceof Error ? cause.message : String(cause))
}

await main(process.argv.slice(2)).then(console.log, report)
