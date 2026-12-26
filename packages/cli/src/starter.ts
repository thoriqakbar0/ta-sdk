import { mkdir, writeFile } from 'node:fs/promises'
import { link } from './starter/link.ts'
import { start } from 'node:repl'
import { pathToFileURL } from 'node:url'
import type { openLocal } from './starter/runtime.ts'

const fieldsSource = `import { model, text } from '@ta-sdk/db'

export { model }
export const editableText = () => text.min(1).editable()
`

const modelSource = (name: string) => `import { model, editableText } from '../fields.ts'

export const ${name} = model('${name}', { name: editableText() })
`

const localSource = `import { openLocal } from '@ta-sdk/cli/src/starter/runtime.ts'

export const open = () => openLocal(import.meta.dirname, {
  workspace: 'local',
  grants: new Set(['CreateContact', 'ListContact']),
})
`

const createApp = async (name: string) => {
  await mkdir(name)
  await mkdir(name + '/models')
  await link(name)
  const manifest = {
    name,
    private: true,
    type: 'module',
    scripts: { ta: 'node node_modules/@ta-sdk/cli/src/ta.ts' },
  }
  await writeFile(name + '/package.json', JSON.stringify(manifest, null, 2) + '\n')
  await writeFile(name + '/.gitignore', 'node_modules/\nlocal.sqlite*\n.alchemy/\n.ta-cloudflare/\n')
  await writeFile(name + '/.gitattributes', 'migrations/*.sql text eol=lf\n')
  await writeFile(name + '/fields.ts', fieldsSource)
  await writeFile(name + '/ta.local.ts', localSource)
  return `Created ${name}. Run cd ${name} then pnpm ta make:model Contact.`
}

const tinker = async () => {
  const { open }: { open: () => ReturnType<typeof openLocal> } = await import(
    pathToFileURL('ta.local.ts').href
  )
  const Effect = await import('effect/Effect')
  const app = await open()
  try {
    console.log(`Local editor | workspace ${app.workspace} | SQLite ${app.filename}`)
    // Terminal mode queues pasted and piped lines until each top-level await settles.
    const shell = start({ prompt: 'ta> ', terminal: true })
    for (const [name, model] of Object.entries(app.registry)) {
      shell.context[name] = new Proxy(model, {
        get(target, key) {
          const method = Reflect.get(target, key)
          if (typeof method !== 'function') return method
          return (...args: unknown[]) => {
            const result = method.apply(target, args)
            return Effect.isEffect(result)
              ? app.run(result as Parameters<typeof app.run>[0])
              : result
          }
        },
      })
    }
    await new Promise<void>((done) => shell.once('exit', done))
    return ''
  } finally {
    await app.close()
  }
}

export async function starter([command, name, ...extra]: string[]): Promise<string> {
  if (command === 'new') {
    if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || extra.length) {
      throw new Error('Use one folder name, for example pnpm ta new contacts.')
    }
    return createApp(name)
  }
  if (command === 'make:model') {
    if (!name || !/^[A-Z][A-Za-z0-9]*$/.test(name) || extra.length) {
      throw new Error('Use one PascalCase model name.')
    }
    const file = 'models/' + name + '.ts'
    await writeFile(file, modelSource(name), { flag: 'wx' })
    return 'Created ' + file
  }
  if (command !== 'tinker' || name !== undefined) throw new Error('Use pnpm ta tinker.')
  return tinker()
}
