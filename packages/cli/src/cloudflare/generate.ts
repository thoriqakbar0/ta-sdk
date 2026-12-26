import { mkdir, readFile, readdir, symlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { schemaOf } from '../migrations/schema.ts'
import { history } from '../migrations/history.ts'
import { writeGenerated } from './outputs.ts'
import { entryPoint, snapshot } from './source.ts'
import { application } from './worker.ts'

const validName = (name: string) => /^[a-z][a-z0-9-]*$/.test(name) && !name.endsWith('-')

export async function generate(stage: string) {
  const config = JSON.parse(await readFile('ta.deploy.json', 'utf8'))
  const { account, subdomain, registration } = config[stage] ?? {}
  const { name: app } = JSON.parse(await readFile('package.json', 'utf8'))
  const name = app + '-' + stage
  if (!validName(stage) || typeof app !== 'string' || !validName(app) || name.length > 63 ||
      typeof account !== 'string' || !/^[a-f0-9]{32}$/.test(account) ||
      typeof subdomain !== 'string' || !validName(subdomain) || subdomain.length > 63 ||
      registration !== 'open') {
    throw new Error('Set account, subdomain and open registration for this stage in ta.deploy.json.')
  }

  const { registry, sources } = await snapshot(process.cwd())
  const list = Object.values(registry)
  const { roles } = application(app, list)

  const origin = 'https://' + name + '.' + subdomain + '.workers.dev'
  const folder = resolve('.ta-cloudflare', stage)
  await mkdir(folder, { recursive: true, mode: 0o700 })

  const input = await readFile(join(import.meta.dirname, 'stack.ts'), 'utf8')
  const args = [name, account, origin].map(value => JSON.stringify(value))
  const stack = input + '\nexport default cloudflare(' + args.join(', ') + ')\n'
  const { files, next } = history(await schemaOf(list, roles))
  if (next && files.length) {
    throw new Error(next.changes.join('\n') + '\nMissing migration. Run pnpm ta migrate.')
  }
  const migrations = next ? [next] : files
  const worker = await readFile(join(import.meta.dirname, 'worker.ts'), 'utf8')

  const path = join(folder, 'alchemy.run.ts')
  await mkdir(join(folder, 'migrations'), { recursive: true })
  const outputs = new Map([
    [path, stack],
    [join(folder, 'application.ts'), worker],
    [join(folder, 'worker.ts'), entryPoint(app, Object.keys(registry))],
    ...migrations.map(file => [join(folder, 'migrations', file.name), file.sql] as const),
  ])
  for (const [file, source] of sources) outputs.set(join(folder, 'source', file), source)

  const existing = await readdir(join(folder, 'migrations'))
  if (existing.some(file => !migrations.some(m => m.name === file))) {
    throw new Error('Unexpected migration in generated folder.')
  }
  await writeGenerated(folder, outputs)

  const modules = join(folder, 'node_modules')
  if (!(await readdir(folder)).includes('node_modules')) {
    await symlink(resolve(import.meta.dirname, '../../node_modules'), modules, 'dir')
  }
  return { stage, path, account, name, origin, operations: roles.owner, migrations, unsaved: !!next }
}
