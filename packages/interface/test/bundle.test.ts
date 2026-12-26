import { build } from 'vite'
import { expect, it } from 'vitest'

const modulesOf = async (entry: string) => {
  const modules = new Set<string>()
  const input = `${import.meta.dirname}/${entry}.ts`
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: input, formats: ['es'] },
    },
    plugins: [{
      name: 'collect-modules',
      moduleParsed({ id }) { modules.add(id) },
    }],
  })
  modules.delete(input)
  return [...modules]
}

it('loads no interface modules or styles when an app imports only hooks', async () => {
  const hooks = await modulesOf('hooks-only')
  expect(hooks.some((id) => id.includes('/packages/react/src/'))).toBe(true)
  expect(hooks.filter((id) => id.includes('/interface/') || id.endsWith('.css'))).toEqual([])
  const styled = await modulesOf('styled')
  expect(styled.some((id) => id.endsWith('/interface/src/styles.css'))).toBe(true)
  const serverOnly = /\/packages\/(cli|interop)\/|\/rpc\/src\/(mcp|http)\.ts/
  expect(styled.filter((id) => serverOnly.test(id))).toEqual([])
}, 30_000)
