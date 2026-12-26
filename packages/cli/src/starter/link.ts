import { mkdir, symlink } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'

export async function link(name: string) {
  await mkdir(name + '/node_modules/@ta-sdk', { recursive: true })
  const packages = resolve(import.meta.dirname, '../../..')
  for (const pkg of ['cli', 'core', 'db', 'auth', 'rpc']) {
    const scope = name + '/node_modules/@ta-sdk'
    await symlink(relative(scope, resolve(packages, pkg)), scope + '/' + pkg, 'dir')
  }
  const modules = name + '/node_modules'
  await symlink(relative(modules, resolve(packages, 'cli/node_modules/effect')), modules + '/effect', 'dir')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!existsSync('ta.local.ts')) throw new Error('Run this inside a ta-sdk starter app.')
  await link('.')
}
