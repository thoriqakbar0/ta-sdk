import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

const hash = (source: string) => createHash('sha256').update(source).digest('hex')

async function replace(file: string, source: string) {
  await mkdir(dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID()
  await writeFile(temp, source, { flag: 'wx' })
  await rename(temp, file)
}

// Preserve manual edits between previews.
export async function writeGenerated(folder: string, outputs: Map<string, string>) {
  const manifest = join(folder, 'generated.json')
  const previous = existsSync(manifest) ? JSON.parse(await readFile(manifest, 'utf8')) : {}
  const hashes = new Map<string, string>()
  const changes = new Map<string, string>()
  for (const [file, source] of outputs) {
    const key = relative(folder, file)
    hashes.set(key, hash(source))
    if (existsSync(file)) {
      const current = await readFile(file, 'utf8')
      if (current === source) continue
      if (previous[key] !== hash(current)) throw new Error('Review edits to generated file: ' + file)
    }
    changes.set(file, source)
  }
  if (!changes.size) return
  for (const [file, source] of changes) await replace(file, source)
  await replace(manifest, JSON.stringify(Object.fromEntries(hashes), null, 2) + '\n')
}
