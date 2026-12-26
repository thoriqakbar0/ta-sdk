import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { basename, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadModels } from '../models.ts'

// Follow the app's model imports, not its local entry point, fixtures or SQLite file.
// Package imports resolve normally from node_modules in the generated Worker.
export async function snapshot(root: string) {
  const sources = new Map<string, string>()
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.startsWith('file:')) return next(url, context)
      const file = fileURLToPath(url)
      const path = relative(root, file)
      if (path.startsWith('..' + sep) || path.split(sep).includes('node_modules')) {
        return next(url, context)
      }
      if (!/\.[cm]?[jt]s$/.test(path) || ['ta.local.ts', 'ta.config.ts'].includes(basename(file))) {
        throw new Error('Models must not import local configuration or data: ' + path)
      }
      sources.set(path, readFileSync(file, 'utf8'))
      return next(url, context)
    },
  })
  try {
    const registry = await loadModels(root)
    return { registry, sources }
  } finally {
    hooks.deregister()
  }
}

export function entryPoint(app: string, names: string[]) {
  const imports = names.map(name => `import { ${name} } from './source/models/${name}.ts'`)
  return [
    "import { application as build } from './application.ts'",
    ...imports,
    '',
    `export default build(${JSON.stringify(app)}, [${names.join(', ')}]).worker`,
    '',
  ].join('\n')
}
