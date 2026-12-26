import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { models } from '@ta-sdk/db'

export type Model = Parameters<typeof models>[1][number]

export const loadModels = async (root: string) => {
  const registry: Record<string, Model> = {}
  const folder = join(root, 'models')
  for (const file of (await readdir(folder)).sort()) {
    if (!file.endsWith('.ts') || file.endsWith('.d.ts')) continue
    const name = file.slice(0, -3)
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) throw new Error('Invalid model filename: ' + file)
    const model = (await import(pathToFileURL(join(folder, file)).href))[name]
    if (model?.definition?.name !== name) throw new Error(`Expected ${file} to export model ${name}.`)
    registry[name] = model
  }
  if (!Object.keys(registry).length) throw new Error('Create a model with pnpm ta make:model first.')
  return registry
}
